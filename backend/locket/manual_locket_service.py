"""Local Pro recipient validation and optional manual Locket verification.

Uses the shop's Locket account pool or official public profile resolver, never
an activation supplier or purchase operation. Optional lookup tokens require
identity + Gold; Pro purchases need only locally valid recipient information.
"""

import hashlib
import json
import os
import re
import secrets
import time
from datetime import datetime, timezone
from urllib.parse import urlparse

from flask import current_app, has_app_context

from . import db

LOOKUP_TOKEN_TTL_SECONDS = 15 * 60
UNAVAILABLE_MESSAGE = (
    "Tra cứu Locket đang tạm ngưng. Vui lòng liên hệ hỗ trợ hoặc thử lại sau."
)
GOLD_UNAVAILABLE_MESSAGE = (
    "Chưa xác minh được trạng thái Gold. Vui lòng tra cứu lại trước khi thanh toán."
)


class ManualLookupError(Exception):
    def __init__(self, code, message, *, http_status=400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


def normalize_pro_recipient(value):
    """Validate recipient information locally, without claiming verified identity.

    Profile URLs stay URLs and share tokens stay opaque. Neither establishes a
    UID or a subscription status, and neither needs an upstream resolver.
    """
    def invalid():
        raise ManualLookupError("invalid_pro_recipient",
            "Vui lòng nhập username hoặc link hồ sơ Locket hợp lệ.")

    if not isinstance(value, str) or re.search(r"[\x00-\x1f\x7f]", value):
        invalid()
    raw = value.strip()
    if not raw or len(raw) > 500:
        invalid()
    handle = raw.removeprefix("@")
    if re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", handle) and handle not in (".", ".."):
        return handle
    candidate = raw if "://" in raw else "https://" + raw
    try:
        parsed = urlparse(candidate)
    except ValueError:
        invalid()
    host = parsed.netloc.lower()
    if (parsed.scheme != "https" or parsed.username or parsed.password
            or host not in ("locket.cam", "www.locket.cam", "locket.camera", "www.locket.camera")
            or "?" in raw or "#" in raw):
        invalid()
    host = host.removeprefix("www.")
    pattern = (r"/([A-Za-z0-9_.-]{1,64})/?" if host == "locket.cam"
               else r"/links/([A-Za-z0-9_-]{1,256})/?")
    match = re.fullmatch(pattern, parsed.path)
    if not match or match.group(1) in (".", "..") or parsed.params:
        invalid()
    path = "/" + match.group(1) if host == "locket.cam" else "/links/" + match.group(1)
    return "https://" + host + path


def _runtime_app(app=None):
    return app if app is not None else (current_app if has_app_context() else None)


def _pool_available(app):
    try:
        return bool(app is not None and app.queue_manager is not None and app.rotator.list_ids())
    except (AttributeError, TypeError):
        return False


def _public_lookup_configured():
    return bool((os.getenv("REVENUECAT_PUBLIC_KEY") or "").strip())


def readiness(app=None):
    """Local readiness only; successful upstream reads still gate confirmation.

    A configured public RevenueCat key enables the official public-username
    fallback even without a pool. This does not assert upstream availability.
    """
    if _pool_available(_runtime_app(app)) or _public_lookup_configured():
        return []
    return ["manual_lookup_unavailable"]


def _gold_status(payload):
    """Parse an authoritative subscriber response; missing data is unknown."""
    from .queue_manager import SUBSCRIPTION_IDS

    try:
        subscriber = payload["subscriber"]
        entitlements = subscriber["entitlements"]
        if not isinstance(entitlements, dict):
            raise ValueError("missing entitlements")
        if "Gold" not in entitlements:
            return False, None, 0
        gold = entitlements["Gold"]
        if not isinstance(gold, dict) or not gold:
            raise ValueError("missing Gold details")
        expiry = gold.get("expires_date")
        product = gold.get("product_identifier")
        expires_at = None
        if expiry:
            expires_at = datetime.fromisoformat(str(expiry).replace("Z", "+00:00"))
            if expires_at.tzinfo is None:
                raise ValueError("ambiguous Gold expiry")
        if product not in SUBSCRIPTION_IDS and expires_at is None:
            raise ValueError("unknown Gold entitlement")
        now = datetime.now(timezone.utc)
        # Preserve the existing conservative eligibility policy: a recognized
        # Gold product blocks even when its returned expiry is in the past.
        has_gold = product in SUBSCRIPTION_IDS or expires_at > now
        days = max(0, int((expires_at - now).total_seconds() / 86400)) if expires_at else None
        return has_gold, expiry, days
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ManualLookupError("gold_check_unavailable", GOLD_UNAVAILABLE_MESSAGE,
                                http_status=502) from None


def _public_profile(username):
    """Resolve only a handle that the existing resolver must fetch remotely.

    Its raw UID/invite shortcuts establish no account identity, so those are
    deliberately excluded here. Public pages supply no reliable display data.
    """
    from .user_resolver import resolve_locket_uid

    handle = str(username or "").strip()
    if handle.startswith(("https://", "http://")):
        try:
            parsed = urlparse(handle)
        except ValueError:
            parsed = urlparse("")
        parts = parsed.path.strip("/").split("/")
        if (parsed.scheme != "https" or parsed.username or parsed.password
                or parsed.netloc not in ("locket.cam", "locket.camera")):
            handle = ""
        elif parsed.netloc == "locket.cam" and len(parts) == 1:
            handle = parts[0]
        elif parsed.netloc == "locket.camera" and len(parts) == 2 and parts[0] == "links":
            handle = parts[1]
        else:
            handle = ""
    handle = handle.removeprefix("@")
    if (not re.fullmatch(r"[A-Za-z0-9_.]{1,64}", handle)
            or re.fullmatch(r"[A-Za-z0-9]{28}", handle)):
        raise ManualLookupError("manual_username_required",
            "Vui lòng nhập @username hoặc link hồ sơ Locket; không dùng UID hay link mời.")
    uid = resolve_locket_uid(handle)
    if not isinstance(uid, str) or not re.fullmatch(r"[A-Za-z0-9]{28}", uid):
        raise ManualLookupError("lookup_not_found", "Không tìm thấy tài khoản Locket. Vui lòng kiểm tra lại.",
                                http_status=404)
    return {"uid": uid, "username": handle, "name": None, "avatar": None}


def _direct_subscriber(uid):
    from .locket_api import LocketAPI
    # getSubscriber uses only the configured public RevenueCat key. The empty
    # Locket token cannot authorize an activation or an account-pool operation.
    return LocketAPI(token="").getSubscriber(uid)


def lookup_profile(username, app=None):
    """Read account identity and Gold, with a verified public-handle fallback."""
    if readiness(app):
        raise ManualLookupError("manual_lookup_unavailable", UNAVAILABLE_MESSAGE,
                                http_status=503)
    app = _runtime_app(app)
    raw = db.normalize_locket_username(username, lower=False)
    if not raw:
        raise ManualLookupError("username_required", "Vui lòng nhập tài khoản hoặc link Locket.")
    profile = None
    pool = _pool_available(app)
    if pool:
        try:
            response = app.queue_manager.call_round_robin("getUserByUsername", raw)
        except Exception:
            if not _public_lookup_configured():
                raise ManualLookupError("lookup_failed", "Chưa tra cứu được tài khoản Locket. Vui lòng thử lại.",
                                        http_status=502) from None
            response = None
        try:
            profile = response["result"]["data"]
            uid = profile["uid"]
            if not isinstance(uid, str) or not uid.strip():
                raise ValueError("missing uid")
        except (KeyError, TypeError, ValueError):
            profile = None
            if not _public_lookup_configured():
                raise ManualLookupError("lookup_not_found", "Không tìm thấy tài khoản Locket. Vui lòng kiểm tra lại.",
                                        http_status=404) from None
    public = profile is None
    if public:
        profile = _public_profile(username)
        uid = profile["uid"]
    try:
        subscriber = (_direct_subscriber(uid) if public else
                      app.queue_manager.call_round_robin("getSubscriber", uid))
    except Exception:
        raise ManualLookupError("gold_check_unavailable", GOLD_UNAVAILABLE_MESSAGE,
                                http_status=502) from None
    has_gold, expiry, days = _gold_status(subscriber)
    return {
        "uid": uid,
        "username": profile.get("username") or raw,
        "name": None if public else " ".join(str(profile.get(field) or "").strip()
                         for field in ("first_name", "last_name")).strip(),
        "avatar": None if public else profile.get("profile_picture_url") or None,
        "has_gold": has_gold,
        "gold_expiry": expiry,
        "gold_days_left": days,
    }


def lookup_and_confirm(user_id, plan, username, app=None):
    profile = lookup_profile(username, app=app)
    token = secrets.token_urlsafe(32)
    db.create_provider_lookup(
        token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
        provider=plan["activation_provider"], user_id=user_id, plan_id=plan["id"],
        username=profile["username"], uid=profile["uid"],
        profile_json=json.dumps(profile, ensure_ascii=False),
        expires_at=time.time() + LOOKUP_TOKEN_TTL_SECONDS,
    )
    return token, profile
