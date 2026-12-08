"""Vietnam seasonal calendar, independent of the base appearance theme.

Lunisolar arithmetic follows Hồ Ngọc Đức's published astronomical method
(Meeus new moons / solar longitude), evaluated at UTC+7 throughout:
https://www.informatik.uni-leipzig.de/~duc/amlich/calrules.html
Accessible author-page mirror: https://www.xemamlich.uhm.vn/calrules.html
No Chinese-calendar tables, host timezone, network or tzdata dependency.
Windows include both configured boundary dates; their ISO end is exclusive.
"""
from copy import deepcopy
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
import math

VN = timezone(timedelta(hours=7))
EVENT_IDS = ("national_day", "mid_autumn", "vietnam_women", "women_day", "christmas", "halloween", "tet")
_SOLAR_ANCHORS = {"national_day": (9, 2), "vietnam_women": (10, 20),
                  "women_day": (3, 8), "christmas": (12, 25), "halloween": (10, 31)}
_EVENT_DEFAULTS = (
    ("national_day", 7, 1, 80, "Tự hào Việt Nam — Mừng Quốc khánh 2/9"),
    ("mid_autumn", 10, 1, 70, "Trung thu đoàn viên, trọn vẹn yêu thương"),
    ("vietnam_women", 6, 1, 90, "Tôn vinh vẻ đẹp phụ nữ Việt Nam"),
    ("women_day", 7, 1, 90, "Chúc mừng ngày Quốc tế Phụ nữ 8/3"),
    ("christmas", 24, 1, 60, "Giáng sinh an lành, sẻ chia niềm vui"),
    ("halloween", 11, 1, 50, "Halloween vui vẻ, ngập tràn bất ngờ"),
    ("tet", 14, 6, 100, "Chúc mừng năm mới — An khang thịnh vượng"),
)
_TOP_FIELDS = {"mode", "manual_theme", "override_until", "effects", "events"}
_EVENT_FIELDS = {"id", "enabled", "days_before", "days_after", "priority", "greeting"}


def default_config():
    return {"mode": "auto", "manual_theme": "christmas", "override_until": None,
            "effects": "subtle", "events": [
                {"id": key, "enabled": True, "days_before": before, "days_after": after,
                 "priority": priority, "greeting": greeting}
                for key, before, after, priority, greeting in _EVENT_DEFAULTS]}


def _parse_datetime(value):
    if not isinstance(value, str) or len(value) > 64:
        raise ValueError("override_until must be a timezone-aware ISO datetime or null.")
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if stamp.tzinfo is None or stamp.utcoffset() is None:
            raise ValueError
        return stamp.astimezone(VN)
    except (ValueError, OverflowError):
        raise ValueError("override_until must be a timezone-aware ISO datetime or null.") from None


def validate_config(payload, current=None):
    """Validate a partial write, merge event patches by id, return storage fields only."""
    if not isinstance(payload, dict) or set(payload) - _TOP_FIELDS:
        raise ValueError("Seasonal settings must be an object with known configuration fields.")
    config = deepcopy(current) if current is not None else default_config()
    for field in ("mode", "manual_theme", "effects"):
        if field in payload:
            allowed = {"mode": ("auto", "manual", "off"), "manual_theme": EVENT_IDS,
                       "effects": ("subtle", "off")}[field]
            if payload[field] not in allowed:
                raise ValueError(f"Invalid seasonal {field}.")
            config[field] = payload[field]
    if "override_until" in payload:
        value = payload["override_until"]
        config["override_until"] = _parse_datetime(value).isoformat() if value is not None else None
    if "events" in payload:
        patches = payload["events"]
        if not isinstance(patches, list) or len(patches) > len(EVENT_IDS):
            raise ValueError("events must be an array of at most seven events.")
        seen = set()
        by_id = {event["id"]: event for event in config["events"]}
        for event in patches:
            if not isinstance(event, dict) or set(event) - _EVENT_FIELDS:
                raise ValueError("Unknown seasonal event fields; anchor dates are immutable.")
            key = event.get("id")
            if not isinstance(key, str) or key not in EVENT_IDS or key in seen:
                raise ValueError("Event ids must be known and unique.")
            seen.add(key)
            if "enabled" in event and type(event["enabled"]) is not bool:
                raise ValueError("Event enabled must be a JSON boolean.")
            for field, limit in (("days_before", 60), ("days_after", 60), ("priority", 1000)):
                if field in event and (type(event[field]) is not int or not 0 <= event[field] <= limit):
                    raise ValueError(f"Event {field} must be an integer from 0 to {limit}.")
            if "greeting" in event:
                text = event["greeting"]
                if not isinstance(text, str) or len(text) > 160 or any(ord(c) < 32 for c in text):
                    raise ValueError("Event greeting must be text up to 160 characters without control characters.")
            by_id[key].update(event)
    return config


def _julian(day):
    return day.toordinal() + 1721425


@lru_cache(maxsize=4096)
def _new_moon_day(k):
    """Meeus' truncated new-moon series; round the UT instant to Vietnam civil day."""
    t = k / 1236.85
    t2, t3 = t * t, t * t * t
    rad = math.pi / 180
    mean = 2415020.75933 + 29.53058868 * k + .0001178 * t2 - .000000155 * t3
    mean += .00033 * math.sin((166.56 + 132.87 * t - .009173 * t2) * rad)
    sun = (359.2242 + 29.10535608 * k - .0000333 * t2 - .00000347 * t3) * rad
    moon = (306.0253 + 385.81691806 * k + .0107306 * t2 + .00001236 * t3) * rad
    lat = (21.2964 + 390.67050646 * k - .0016528 * t2 - .00000239 * t3) * rad
    correction = ((.1734 - .000393 * t) * math.sin(sun) + .0021 * math.sin(2 * sun)
                  - .4068 * math.sin(moon) + .0161 * math.sin(2 * moon) - .0004 * math.sin(3 * moon)
                  + .0104 * math.sin(2 * lat) - .0051 * math.sin(sun + moon)
                  - .0074 * math.sin(sun - moon) + .0004 * math.sin(2 * lat + sun)
                  - .0004 * math.sin(2 * lat - sun) - .0006 * math.sin(2 * lat + moon)
                  + .0010 * math.sin(2 * lat - moon) + .0005 * math.sin(2 * moon + sun))
    delta = (-.000278 + .000265 * t + .000262 * t2) if t >= -11 else (
        .001 + .000839 * t + .0002261 * t2 - .00000845 * t3 - .000000081 * t * t3)
    return math.floor(mean + correction - delta + .5 + 7 / 24)


def _sun_sector(julian):
    t = (julian - 2451545.5 - 7 / 24) / 36525
    rad = math.pi / 180
    anomaly = (357.52910 + 35999.05030 * t - .0001559 * t * t - .00000048 * t ** 3) * rad
    longitude = (280.46645 + 36000.76983 * t + .0003032 * t * t
                 + (1.914600 - .004817 * t - .000014 * t * t) * math.sin(anomaly)
                 + (.019993 - .000101 * t) * math.sin(2 * anomaly) + .000290 * math.sin(3 * anomaly))
    return math.floor((longitude % 360) / 30)


@lru_cache(maxsize=256)
def _month_eleven(year):
    k = math.floor((_julian(date(year, 12, 31)) - 2415021) / 29.530588853)
    start = _new_moon_day(k)
    return _new_moon_day(k - 1) if _sun_sector(start) >= 9 else start


@lru_cache(maxsize=256)
def lunar_to_solar(day, month, year):
    """Regular (non-intercalary) Vietnam lunar date; calendar supported 1900..2099."""
    if not 1900 <= year <= 2099 or not 1 <= month <= 12 or not 1 <= day <= 30:
        raise ValueError("Unsupported lunar date.")
    first, last = ((_month_eleven(year - 1), _month_eleven(year)) if month < 11
                   else (_month_eleven(year), _month_eleven(year + 1)))
    k = math.floor(.5 + (first - 2415021.076998695) / 29.530588853)
    offset = (month - 11) % 12
    if last - first > 365:
        # The first repeated principal-term sector marks the intercalary month.
        previous = _sun_sector(_new_moon_day(k + 1))
        leap_offset = 1
        for step in range(2, 15):
            sector = _sun_sector(_new_moon_day(k + step))
            if sector == previous:
                leap_offset = step - 1
                break
            previous = sector
        if offset >= leap_offset:
            offset += 1
    start = _new_moon_day(k + offset)
    if day > _new_moon_day(k + offset + 1) - start:
        raise ValueError("Day does not exist in this lunar month.")
    return date.fromordinal(start + day - 1 - 1721425)


def _window(event, year):
    key = event["id"]
    anchor = (lunar_to_solar(1, 1, year) if key == "tet" else
              lunar_to_solar(15, 8, year) if key == "mid_autumn" else date(year, *_SOLAR_ANCHORS[key]))
    midnight = datetime.combine(anchor, time(), VN)
    return {"id": key, "priority": event["priority"], "anchor_at": midnight,
            "start_at": midnight - timedelta(days=event["days_before"]),
            "end_at": midnight + timedelta(days=event["days_after"] + 1)}


def resolve(config, now=None):
    """Return saved preferences plus resolved Vietnam calendar state at an instant."""
    if now is not None and (now.tzinfo is None or now.utcoffset() is None):
        raise ValueError("Seasonal resolution requires a timezone-aware clock.")
    now = datetime.now(VN) if now is None else now.astimezone(VN)
    # Adjacent lunar years cover windows crossing January or December.
    windows = [_window(event, year) for event in config["events"]
               for year in range(max(1900, now.year - 1), min(2099, now.year + 2) + 1)]
    enabled = {event["id"] for event in config["events"] if event["enabled"]}
    candidates = [window for window in windows if window["id"] in enabled]

    def winner(at):
        active = [w for w in candidates if w["start_at"] <= at < w["end_at"]]
        return min(active, key=lambda w: (-w["priority"], EVENT_IDS.index(w["id"]))) if active else None

    active = winner(now)
    active_theme = active["id"] if active else None
    transition = None
    for boundary in sorted({w[field] for w in candidates for field in ("start_at", "end_at") if w[field] > now}):
        future = winner(boundary)
        if (future["id"] if future else None) != active_theme:
            transition = boundary
            break
    active_until = transition if active else None
    if config["mode"] == "off":
        active_theme, active_until, transition = None, None, None
    elif config["mode"] == "manual":
        expiry = _parse_datetime(config["override_until"]) if config["override_until"] else None
        if expiry is None or expiry > now:
            active_theme, active_until, transition = config["manual_theme"], expiry, expiry
    upcoming = min((w for w in candidates if w["start_at"] > now),
                   key=lambda w: (w["start_at"], -w["priority"], EVENT_IDS.index(w["id"])), default=None)
    iso = lambda value: value.isoformat() if value is not None else None
    output = deepcopy(config)
    for event in output["events"]:
        occurrences = [w for w in windows if w["id"] == event["id"]]
        event["occurrences"] = [
            {field: iso(window[field]) for field in ("anchor_at", "start_at", "end_at")}
            for window in occurrences
        ]
        relevant = [w for w in occurrences if w["end_at"] > now]
        nearest = min(relevant, key=lambda w: w["start_at"], default=None)
        event.update({field: iso(nearest[field]) if nearest else None for field in ("anchor_at", "start_at", "end_at")})
    output.update({"active_theme": active_theme, "active_until": iso(active_until),
                   "next_transition_at": iso(transition), "server_now": iso(now),
                   "timezone": "Asia/Ho_Chi_Minh", "upcoming": {
                       "id": upcoming["id"], "start_at": iso(upcoming["start_at"]),
                       "end_at": iso(upcoming["end_at"])} if upcoming else None})
    return output
