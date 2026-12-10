"""Read-only historical order notifications and revisioned admin settings.

Only explicitly selected snapshots become public DTOs. The bounded cache stores
those DTOs, never order details, provider responses, keys or contact information.
"""
from collections import OrderedDict
import hashlib
import hmac
import json
import math
import os
from random import SystemRandom
import threading
import time
import unicodedata

from flask import current_app

from . import db, site_settings


SETTINGS_KEY = "order_activity"
DEFAULT_CONFIG = {
    "enabled": False,
    "revision": 1,
    "audience": "all",
    "show_auth_pages": False,
    "first_delay_min_seconds": 8,
    "first_delay_max_seconds": 15,
    "display_seconds": 6,
    "delay_min_seconds": 20,
    "delay_max_seconds": 45,
    "repeat_window_seconds": 600,
    "history_days": None,
    "service_types": ["locket", "pro", "netflix"],
}
_BOUNDS = {
    "first_delay_min_seconds": (0, 120),
    "first_delay_max_seconds": (0, 120),
    "display_seconds": (3, 15),
    "delay_min_seconds": (2, 600),
    "delay_max_seconds": (2, 600),
    "repeat_window_seconds": (60, 3600),
}
_DESTINATIONS = {
    "locket": "/dashboard?tab=locket",
    "pro": "/dashboard?tab=wizard&service=pro",
    "netflix": "/dashboard?tab=netflix",
}
_MAX_TIMESTAMP = 253402300800  # Exclusive upper bound: year 10000 UTC.
_CACHE_TTL_SECONDS = 30
_CACHE_MAX_ENTRIES = 64
_pool_cache = OrderedDict()
_cache_lock = threading.Lock()
_random = SystemRandom()


class RevisionConflict(ValueError):
    """An administrator saved a draft based on an outdated revision."""


def default_config():
    return {**DEFAULT_CONFIG, "service_types": list(DEFAULT_CONFIG["service_types"])}


def validate_config(payload):
    """Validate a full JSON config without coercing booleans, numbers or fields."""
    if not isinstance(payload, dict) or set(payload) != set(DEFAULT_CONFIG):
        raise ValueError("A complete order activity configuration with only allowed fields is required.")
    for field in ("enabled", "show_auth_pages"):
        if type(payload[field]) is not bool:
            raise ValueError(f"'{field}' must be a boolean.")
    if type(payload["revision"]) is not int or payload["revision"] < 1:
        raise ValueError("'revision' must be an integer of at least 1.")
    for field, (minimum, maximum) in _BOUNDS.items():
        value = payload[field]
        if type(value) is not int or not minimum <= value <= maximum:
            raise ValueError(f"'{field}' must be an integer between {minimum} and {maximum}.")
    for minimum, maximum in (("first_delay_min_seconds", "first_delay_max_seconds"),
                             ("delay_min_seconds", "delay_max_seconds")):
        if payload[minimum] > payload[maximum]:
            raise ValueError(f"'{minimum}' cannot exceed '{maximum}'.")
    if payload["audience"] not in ("all", "guests", "logged_in"):
        raise ValueError("'audience' must be all, guests or logged_in.")
    history = payload["history_days"]
    if history is not None and (type(history) is not int or history not in (7, 30, 90)):
        raise ValueError("'history_days' must be null, 7, 30 or 90.")
    services = payload["service_types"]
    if (not isinstance(services, list) or not services
            or any(not isinstance(service, str) or service not in _DESTINATIONS for service in services)
            or len(set(services)) != len(services)):
        raise ValueError("'service_types' must be a nonempty unique subset of locket, pro and netflix.")
    return {**payload, "service_types": list(services)}


def get_config():
    """Read settings on each request; missing or malformed settings fail closed."""
    row = db.get_conn().execute("SELECT value FROM site_settings WHERE key=?", (SETTINGS_KEY,)).fetchone()
    if row is not None:
        try:
            return validate_config(json.loads(row["value"]))
        except (ValueError, TypeError):
            pass
    return default_config()


def _database_path():
    return os.path.normcase(os.path.realpath(db.get_db_path()))


def _invalidate_cache(database_path):
    with _cache_lock:
        for key in list(_pool_cache):
            if key[0] == database_path:
                del _pool_cache[key]


def save_config(payload, *, admin_user_id, ip_address=None, user_agent=None):
    """Compare revisions, save and audit within the same SQLite write transaction."""
    saved = validate_config(payload)
    conn = db.get_conn()
    database_path = _database_path()
    conn.execute("BEGIN IMMEDIATE")
    try:
        previous = get_config()
        if saved["revision"] != previous["revision"]:
            raise RevisionConflict("Order activity settings changed. Reload the current configuration before saving.")
        saved["revision"] = previous["revision"] + 1
        conn.execute(
            "INSERT INTO site_settings(key,value,updated_at) VALUES(?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
            (SETTINGS_KEY, json.dumps(saved, allow_nan=False), time.time()),
        )
        db.record_admin_audit_log(
            admin_user_id=admin_user_id,
            action="order_activity_update",
            entity_type="setting",
            entity_id=SETTINGS_KEY,
            before_data=previous,
            after_data=saved,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    # Never acquire the cache lock while SQLite holds a write transaction.
    _invalidate_cache(database_path)
    return saved


def _safe_text(value):
    if not isinstance(value, str):
        return ""
    return "".join(char for char in value if not unicodedata.category(char).startswith("C")).strip()[:160]


def _timestamp(value):
    if type(value) not in (int, float):
        return None
    try:
        if math.isfinite(value) and 0 <= value < _MAX_TIMESTAMP:
            return value
    except (OverflowError, ValueError):
        pass
    return None


def _duration_label(days, months):
    if type(days) is int and 0 < days <= 1000000:
        return f"{days} ngày"
    if type(months) is int and 0 < months <= 1000000:
        return f"{months} tháng"
    return None


def _identity(secret, namespace, value):
    return hmac.new(secret, f"order-activity:{namespace}:v1:{value}".encode("utf-8"), hashlib.sha256).hexdigest()


def _load_safe_pool(config, secret):
    """Select the latest 500 eligible snapshots across both sources before sampling."""
    cutoff = time.time() - config["history_days"] * 86400 if config["history_days"] is not None else 0
    services = config["service_types"]
    placeholders = ",".join("?" for _ in services)
    rows = db.get_conn().execute(f"""WITH history AS (
        SELECT 'activation' AS order_source,o.id,o.user_id,u.username,
            CASE WHEN o.activation_provider_snapshot='manual_locket_pro' THEN 'pro' ELSE 'locket' END AS service,
            o.plan_name_snapshot AS product_name,o.duration_days_snapshot AS duration_days,
            NULL AS months,o.is_free_trial,o.created_at,
            CASE WHEN o.fulfillment_mode_snapshot='manual_contact' THEN o.handled_at
                 WHEN o.activation_provider_snapshot IN ('manual_locket','manual_locket_pro') THEN o.handled_at
                 WHEN o.activation_provider_snapshot='legacy_locket' THEN NULL
                 ELSE o.provider_completed_at END AS completed_at
        FROM activation_orders o JOIN users u ON u.id=o.user_id
        WHERE o.status='completed' AND o.service_type_snapshot='locket'
          AND u.is_active=1 AND u.role='user'
          AND typeof(o.created_at) IN ('integer','real') AND o.created_at>=? AND o.created_at<?
        UNION ALL
        SELECT 'key' AS order_source,o.id,o.user_id,u.username,o.product_type AS service,
            o.plan_name_snapshot AS product_name,o.duration_days_snapshot AS duration_days,
            o.months_snapshot AS months,0 AS is_free_trial,o.created_at,o.completed_at
        FROM netflix_orders o JOIN users u ON u.id=o.user_id
        WHERE o.status='completed' AND o.product_type IN ('locket','netflix')
          AND u.is_active=1 AND u.role='user'
          AND typeof(o.created_at) IN ('integer','real') AND o.created_at>=? AND o.created_at<?
    ) SELECT order_source,id,user_id,username,service,product_name,duration_days,months,is_free_trial,created_at,completed_at
      FROM history WHERE service IN ({placeholders})
      ORDER BY created_at DESC,order_source DESC,id DESC LIMIT 500""",
        (cutoff, _MAX_TIMESTAMP, cutoff, _MAX_TIMESTAMP, *services),
    ).fetchall()
    events = []
    for row in rows:
        created = _timestamp(row["created_at"])
        if created is None:
            continue
        username = _safe_text(row["username"])
        action = "key_delivered" if row["order_source"] == "key" else "service_completed"
        if row["is_free_trial"] == 1:
            action = "free_trial_completed"
        events.append({
            "event_key": _identity(secret, "event", f"{row['order_source']}:{row['id']}"),
            "actor_key": _identity(secret, "actor", row["user_id"]),
            "actor_label": username[:2] + "***" if len(username) > 2 else "***",
            "source": "historical_order",
            "service": row["service"],
            "product_name": _safe_text(row["product_name"]),
            "duration_label": _duration_label(row["duration_days"], row["months"]),
            "action": action,
            "order_created_at": created,
            "completed_at": _timestamp(row["completed_at"]),
            "destination": _DESTINATIONS[row["service"]],
        })
    return tuple(events)


def _safe_pool(config):
    secret = current_app.config.get("SECRET_KEY")
    if isinstance(secret, str):
        secret = secret.encode("utf-8")
    if not isinstance(secret, bytes) or not secret:
        raise RuntimeError("A Flask SECRET_KEY is required for order activity identities.")
    key = (_database_path(), config["revision"], config["history_days"],
           tuple(sorted(config["service_types"])), hashlib.sha256(secret).digest())
    now = time.monotonic()
    with _cache_lock:
        cached = _pool_cache.get(key)
        if cached is not None and now < cached[0]:
            _pool_cache.move_to_end(key)
            return cached[1]
    pool = _load_safe_pool(config, secret)
    with _cache_lock:
        for expired_key in list(_pool_cache):
            if _pool_cache[expired_key][0] <= now:
                del _pool_cache[expired_key]
        _pool_cache[key] = (now + _CACHE_TTL_SECONDS, pool)
        _pool_cache.move_to_end(key)
        while len(_pool_cache) > _CACHE_MAX_ENTRIES:
            _pool_cache.popitem(last=False)
    return pool


def get_feed(*, config=None, preview=False):
    """Return a fresh sample; preview can read a disabled draft without saving it."""
    effective = get_config() if config is None else validate_config(config)
    if not preview and site_settings.get_maintenance().get("enabled"):
        effective["enabled"] = False
    items = []
    if preview or effective["enabled"]:
        pool = _safe_pool(effective)
        items = [dict(event) for event in _random.sample(pool, min(24, len(pool)))]
    return {"success": True, "config": effective, "items": items, "refresh_after_seconds": 60}
