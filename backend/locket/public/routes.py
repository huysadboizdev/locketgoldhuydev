import hashlib
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from urllib.parse import urlparse, urlunparse

from flask import (
    current_app, g, jsonify, make_response, redirect, render_template, request, send_file, session,
)

from .. import db, payment_service, site_settings
from ..token_auth import access_required
from ..user_auth import validate_csrf
from . import bp


@bp.route('/api/me/login-notice', methods=['GET'])
@access_required
def login_notice_for_user():
    from .. import login_notices
    response=jsonify(login_notices.resolve_notice(site_settings.get_login_notice(),dict(g.current_user)))
    response.headers['Cache-Control']='no-store'
    return response


# --- Gold check cache (in-memory, 5-minute TTL) ---
# Reduces load on RevenueCat API and prevents rate limiting / transient failures
# from blocking legitimate new-user purchases. This is a backend performance
# cache only; it does NOT override RevenueCat's authoritative subscription state.
_GOLD_CACHE = {}
_GOLD_CACHE_TTL = 300  # 5 minutes


def _get_cached_gold_check(raw_username):
    """Return cached gold check result if fresh, else None."""
    cache_key = raw_username.strip().lower()
    cached = _GOLD_CACHE.get(cache_key)
    if cached is None:
        return None
    ts, result = cached
    if (time.time() - ts) < _GOLD_CACHE_TTL:
        return result
    del _GOLD_CACHE[cache_key]
    return None


def _set_cached_gold_check(raw_username, result):
    """Store a gold check result in cache."""
    cache_key = raw_username.strip().lower()
    _GOLD_CACHE[cache_key] = (time.time(), result)


# --- End Gold cache ---


def _mobileconfig_path():
    env_path = os.getenv("MOBILECONFIG_PATH")
    if env_path:
        return env_path
    vps_path = "/var/lib/locket-gold/downloads/locket.mobileconfig"
    if os.path.exists(vps_path):
        return vps_path
    static_dir = os.path.join(current_app.root_path, "static")
    return os.path.join(static_dir, "locket.mobileconfig")


def _apk_path():
    env_path = os.getenv("ANDROID_APK_PATH")
    if env_path:
        return env_path
    vps_path = "/var/lib/locket-gold/downloads/Locket_v1.200.0-gocmod.com.apk"
    if os.path.exists(vps_path):
        return vps_path
    root_dir = os.path.abspath(os.path.join(current_app.root_path, "..", ".."))
    root_candidate = os.path.join(root_dir, "Locket_v1.200.0-gocmod.com.apk")
    if os.path.exists(root_candidate):
        return root_candidate
    backend_candidate = os.path.abspath(os.path.join(current_app.root_path, "..", "Locket_v1.200.0-gocmod.com.apk"))
    if os.path.exists(backend_candidate):
        return backend_candidate
    return os.path.join(current_app.root_path, "static", "Locket_v1.200.0-gocmod.com.apk")


def _external_apk_url():
    """Return a validated, operator-controlled external APK URL or None."""
    raw = (os.getenv("ANDROID_APK_DOWNLOAD_URL") or "").strip()
    if not raw:
        return None
    try:
        parsed = urlparse(raw)
        allowed = {
            item.strip().lower()
            for item in (os.getenv("ANDROID_APK_ALLOWED_HOSTS") or "mediafire.com,www.mediafire.com").split(",")
            if item.strip()
        }
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.hostname.lower() not in allowed
            or parsed.username
            or parsed.password
        ):
            return None
        return raw
    except (TypeError, ValueError):
        return None


def _normalize_zalo(value):
    raw = str(value or "").strip()
    compact = re.sub(r"[\s.()\-]", "", raw)
    if not re.fullmatch(r"\+?\d{9,15}", compact):
        return None
    return compact


def _normalize_facebook_url(value):
    raw = str(value or "").strip()
    if not raw or len(raw) > 500:
        return None
    try:
        parsed = urlparse(raw)
    except ValueError:
        return None
    allowed_hosts = {"facebook.com", "www.facebook.com", "m.facebook.com"}
    if (
        parsed.scheme != "https"
        or (parsed.hostname or "").lower() not in allowed_hosts
        or parsed.username
        or parsed.password
        or not parsed.path
        or parsed.path == "/"
    ):
        return None
    return urlunparse(("https", (parsed.hostname or "").lower(), parsed.path, "", parsed.query, ""))


def _validate_fulfillment_payload(plan, platform, body):
    try:
        mode = db.resolve_plan_fulfillment(plan, platform)
    except ValueError as exc:
        return None, None, None, None, (jsonify({
            "success": False,
            "error": str(exc),
            "msg": "Gói dịch vụ không hỗ trợ luồng xử lý đã chọn.",
        }), 400)

    username = str(body.get("username") or body.get("target_username") or "").strip()
    zalo = None
    facebook = None
    if plan.get("activation_provider") == "manual_locket_pro":
        from ..manual_locket_service import ManualLookupError, normalize_pro_recipient
        try:
            username = normalize_pro_recipient(body.get("username") or body.get("target_username"))
        except ManualLookupError as exc:
            return None, None, None, None, (jsonify(success=False,
                error=exc.code, msg=exc.message), exc.http_status)
    if plan.get("activation_provider") in ("manual_locket", "manual_locket_pro") and not username:
        return None, None, None, None, (jsonify({
            "success": False, "error": "username_required",
            "msg": "Vui lòng nhập tài khoản Locket.",
        }), 400)
    if mode == "auto_activation":
        if not username:
            return None, None, None, None, (jsonify({
                "success": False, "error": "username_required",
                "msg": "Vui lòng nhập tài khoản Locket.",
            }), 400)
    elif mode == "manual_contact" and plan.get("service_type") == "spotify":
        from ..spotify_service import normalize_account
        if not username:
            return None, None, None, None, (jsonify({"success": False,
                "error": "spotify_account_required", "msg": "Vui lòng nhập link hồ sơ hoặc UID Spotify."}), 400)
        try:
            username = normalize_account(username)
        except ValueError as exc:
            return None, None, None, None, (jsonify({"success": False,
                "error": "invalid_spotify_account", "msg": str(exc)}), 400)
        if body.get("contact_zalo"):
            zalo = _normalize_zalo(body.get("contact_zalo"))
            if not zalo:
                return None, None, None, None, (jsonify({"success": False,
                    "error": "invalid_contact_zalo", "msg": "Số điện thoại Zalo không hợp lệ."}), 400)
        if body.get("contact_facebook"):
            facebook = _normalize_facebook_url(body.get("contact_facebook"))
            if not facebook:
                return None, None, None, None, (jsonify({"success": False,
                    "error": "invalid_contact_facebook", "msg": "Link Facebook không hợp lệ."}), 400)
    elif mode == "manual_contact":
        either_contact = plan.get("activation_provider") in ("manual_locket", "manual_locket_pro")
        has_zalo = bool(str(body.get("contact_zalo") or "").strip())
        has_facebook = bool(str(body.get("contact_facebook") or "").strip())
        if either_contact and not (has_zalo or has_facebook):
            return None, None, None, None, (jsonify({
                "success": False, "error": "contact_required",
                "msg": "Vui lòng nhập số điện thoại Zalo hoặc link Facebook để Admin liên hệ.",
            }), 400)
        zalo = _normalize_zalo(body.get("contact_zalo"))
        if not zalo and (not either_contact or has_zalo):
            return None, None, None, None, (jsonify({
                "success": False, "error": "invalid_contact_zalo",
                "msg": "Vui lòng nhập số điện thoại Zalo hợp lệ.",
            }), 400)
        facebook = _normalize_facebook_url(body.get("contact_facebook"))
        if not facebook and (not either_contact or has_facebook):
            return None, None, None, None, (jsonify({
                "success": False, "error": "invalid_contact_facebook",
                "msg": "Vui lòng nhập liên kết Facebook HTTPS hợp lệ.",
            }), 400)
        # Keep username from body for gold check - don't clear it
    elif mode == "apk_download":
        # Keep username from body for gold check
        pass
    return mode, username, zalo, facebook, None


def _resolve_lunakey_purchase(plan, body, user_id, *, read_only=False):
    """Prepare provider recipient metadata using its server-side input policy.

    Returns ``(meta, error_response)``. Pro retains locally validated recipient
    info without a UID; other providers use a server-stored confirmation.
    """
    # Pro is fulfilled by an operator using customer-supplied recipient info.
    # Old optional lookup tokens must not replace the reviewed recipient or
    # turn lookup availability/subscription status into a purchase prerequisite.
    if plan.get("activation_provider") == "manual_locket_pro":
        from ..manual_locket_service import ManualLookupError, normalize_pro_recipient
        try:
            recipient = normalize_pro_recipient(body.get("username") or body.get("target_username"))
        except ManualLookupError as exc:
            return None, (jsonify(success=False, error=exc.code, msg=exc.message), exc.http_status)
        return {"provider": "manual_locket_pro", "category": None,
            "warranty_months": plan.get("warranty_months"),
            "warranty_policy": plan.get("warranty_policy"), "uid": None,
            "username": recipient, "profile_json": json.dumps({"recipient": recipient}, ensure_ascii=False)}, None

    from .. import lunakey_service
    from ..providers import lunakey as lunakey_client

    readiness_error = lunakey_service.purchase_readiness_error(plan)
    if readiness_error:
        code, status, message = readiness_error
        return None, (jsonify(success=False, error=code, msg=message), status)

    token = str(body.get("lookup_token") or "").strip()
    confirmation = (lunakey_service.read_confirmation if read_only else lunakey_service.consume_confirmation)(
        user_id, plan["id"], token)
    if not confirmation:
        return None, (jsonify({
            "success": False,
            "error": "lookup_confirmation_required",
            "msg": "Vui lòng xác minh lại tài khoản Locket trước khi thanh toán.",
        }), 409)

    profile = confirmation.get("profile") or {}
    uid = confirmation.get("uid")
    if not uid:
        return None, (jsonify({
            "success": False,
            "error": "lookup_confirmation_invalid",
            "msg": "Xác minh tài khoản không hợp lệ. Vui lòng tra cứu lại.",
        }), 409)

    has_gold = profile.get("has_gold")
    if plan.get("activation_provider") in ("manual_locket", "manual_locket_pro") and type(has_gold) is not bool:
        from ..manual_locket_service import GOLD_UNAVAILABLE_MESSAGE
        return None, (jsonify({"success": False, "error": "gold_check_unavailable",
                               "msg": GOLD_UNAVAILABLE_MESSAGE}), 409)
    allow_existing = bool(plan.get("allow_existing_gold"))
    if has_gold is not False and not allow_existing:
        # Policy for accounts that already hold Gold is not confirmed for this
        # plan, so it must not be sold. (has_gold None = unknown -> block.)
        return None, (jsonify({
            "success": False,
            "error": "existing_gold_not_supported",
            "msg": "Tài khoản này đang có Gold. Gói hiện chưa hỗ trợ gia hạn, vui lòng liên hệ hỗ trợ.",
        }), 409)

    return {
        "provider": plan.get("activation_provider") or "lunakey",
        # Only the confirmed provider category is ever sent/stored for a LunaKey
        # order; an unconfirmed plan value resolves to None and is rejected by
        # plan_readiness above before we get here.
        "category": lunakey_client.resolve_provider_category(plan.get("provider_category")),
        "warranty_months": plan.get("warranty_months"),
        "warranty_policy": plan.get("warranty_policy"),
        "uid": uid,
        "username": confirmation.get("username") or "",
        "profile_json": json.dumps(profile, ensure_ascii=False),
    }, None


def _request_fingerprint(plan_id, platform, provider, raw_username,
                         contact_zalo, contact_facebook, coupon_code):
    """Stable fingerprint of the *request as sent*, independent of provider
    lookup state. Used so an idempotent replay can be verified even after the
    lookup confirmation expired or the plan/provider state changed."""
    if provider == "lunakey":
        norm_user = db.normalize_locket_username(raw_username)
    else:
        norm_user = (raw_username or "").strip()
    payload = json.dumps({
        "plan_id": plan_id,
        "platform": platform,
        "provider": provider,
        "username": norm_user,
        "contact_zalo": (contact_zalo or "").strip(),
        "contact_facebook": (contact_facebook or "").strip(),
        "coupon": (coupon_code or "").strip().upper(),
    }, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _fingerprint_matches(order_row, fingerprint):
    try:
        stored = order_row["request_fingerprint"]
    except (KeyError, IndexError, TypeError):
        stored = None
    if stored:
        return stored == fingerprint
    # Rows created before the fingerprint column existed fall back to the
    # structural checks (owner/plan/platform) already performed by the caller.
    return True


def _lunakey_duplicate_error(meta):
    """Return a 409 response when this provider account already has an
    in-flight order. Called only for new (non-idempotent) purchases so an
    idempotent retry can still return the original order."""
    if not meta:
        return None
    duplicate_check = (db.has_in_flight_order_for_pro_recipient if meta.get("provider") == "manual_locket_pro"
                       else db.has_in_flight_order_for_locket_username)
    in_flight, _order = duplicate_check(meta.get("username"))
    if in_flight:
        return jsonify({
            "success": False,
            "error": "duplicate_in_progress",
            "msg": "Đơn của tài khoản này đang được xử lý. Vui lòng đợi hoàn tất.",
        }), 409
    return None


def _lunakey_snapshot_args(meta):
    """Return the activation_orders provider columns as a tuple/dict."""
    return {
        "activation_provider_snapshot": meta["provider"],
        "provider_category_snapshot": meta["category"],
        "warranty_months_snapshot": meta["warranty_months"],
        "warranty_policy_snapshot": meta["warranty_policy"],
        "provider_uid": meta["uid"],
        "provider_username": meta["username"],
        "provider_profile_json": meta["profile_json"],
    }


def _mask_username(name):
    if not name:
        return "—"
    s = str(name)
    return s[0] + "*" * min(4, max(0, len(s) - 1))


def _no_accounts_response():
    return jsonify({
        "success": False,
        "msg": "Chưa có tài khoản Locket nào. Admin hãy thêm qua /admin.",
    }), 503


def _is_request_admin():
    """Check whether the current request is from an authenticated admin via Bearer token or legacy session."""
    if session.get("admin"):
        return True
    user = getattr(g, "current_user", None)
    if user and user.get("role") == "admin":
        return True
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        try:
            from ..token_auth import decode_access_token
            payload = decode_access_token(token)
            if payload.get("type") == "access":
                user_id = int(payload.get("sub"))
                u = db.get_user_by_id(user_id)
                if u and u.get("role") == "admin" and u.get("is_active"):
                    return True
        except Exception:
            pass
    return False


def _maintenance_active():
    m = site_settings.get_maintenance()
    if not m.get("enabled"):
        return None
    if m.get("allow_admin", True) and _is_request_admin():
        return None
    return m


def _maintenance_json_response():
    m = _maintenance_active()
    if m is None:
        return None
    return jsonify({
        "success": False,
        "maintenance": True,
        "msg": m.get("message") or "Hệ thống đang bảo trì.",
        "end_at": m.get("end_at") or None,
    }), 503


GOLD_BLOCK_MSG = (
    "Tài khoản đã mua/dùng Gold — gói này chỉ cho người chưa từng đăng ký. "
    "Vui lòng đổi gói mới."
)
DUPLICATE_IN_PROGRESS_MSG = (
    "Đơn của tài khoản này đang được xử lý. Vui lòng đợi hoàn tất hoặc liên hệ admin."
)


def _resolve_locket_uid_for_check(raw):
    from ..user_resolver import resolve_locket_uid
    uid = resolve_locket_uid(raw)
    if uid:
        return uid
    try:
        info = current_app.queue_manager.call_round_robin("getUserByUsername", raw)
        uid = (info.get("result", {}).get("data") or {}).get("uid")
    except Exception:
        uid = None
    return uid


def _live_gold_status(uid):
    """Read-only live Gold check. Raises on failure (callers fail closed)."""
    from ..queue_manager import SUBSCRIPTION_IDS
    slot = current_app.rotator.list_ids()[0]
    api = current_app.rotator.get(slot)
    sub = api.getSubscriber(uid)
    ent = (sub.get("subscriber", {}).get("entitlements", {}).get("Gold") or {})
    pid = ent.get("product_identifier")
    expires = ent.get("expires_date")
    is_gold = False
    if pid in SUBSCRIPTION_IDS:
        is_gold = True
    elif expires:
        try:
            exp_dt = datetime.fromisoformat(str(expires).replace("Z", "+00:00"))
            is_gold = exp_dt > datetime.now(timezone.utc)
        except Exception:
            is_gold = True
    return is_gold, expires, pid


def _gold_check(raw_username):
    """Gold precheck with renewal support.
    
    Policy:
    - User WITH live Gold (is_gold=True) → BLOCK (already_gold_live)
    - User WITH in-flight order (paid/queued/processing) → BLOCK (duplicate_in_progress)
    - User WITH history (completed/failed/cancelled) + no live Gold → ALLOW (renewal)
    - User NEW + RevenueCat timeout → ALLOW (fail-open)
    - User NEW + no uid resolvable → ALLOW (fail-open)
    """
    norm = db.normalize_locket_username(raw_username)
    
    # 1. Check in-flight → BLOCK (prevents duplicate)
    in_flight, inflight_order = db.has_in_flight_order_for_locket_username(norm)
    if in_flight:
        return {
            "already_registered": False,
            "order_status": (inflight_order or {}).get("status"),
            "uid": None, "is_gold": False,
            "expires_date": None, "product_id": None,
            "blocked": True, "check": "in_flight",
            "error": None,
            "block_reason": "duplicate_in_progress",
            "is_renewal": False,
        }
    
    # 2. Check history (completed/past orders) — NOT a hard block
    has_history, history_order = db.has_gold_history_for_locket_username(norm)
    
    # 3. Check live RevenueCat Gold
    uid = _resolve_locket_uid_for_check(raw_username)
    is_gold, expires, pid = False, None, None
    check = "history"
    
    if uid:
        try:
            is_gold, expires, pid = _live_gold_status(uid)
            check = "live"
        except Exception:
            # RevenueCat lỗi + user có history → allow renewal (fail-open)
            # RevenueCat lỗi + user mới → allow purchase (fail-open)
            return {
                "already_registered": has_history,
                "order_status": (history_order or {}).get("status"),
                "uid": uid, "is_gold": False,
                "expires_date": None, "product_id": None,
                "blocked": False, "check": "timeout",
                "error": None,
                "block_reason": None,
                "is_renewal": has_history,  # có history → renewal
            }
    
    # 4. Live Gold check — BLOCK if is_gold
    if is_gold:
        return {
            "already_registered": has_history,
            "order_status": (history_order or {}).get("status"),
            "uid": uid, "is_gold": is_gold,
            "expires_date": expires, "product_id": pid,
            "blocked": True, "check": check,
            "error": None,
            "block_reason": "already_gold_live",
            "is_renewal": False,
        }
    
    # 5. Allow purchase (new user OR renewal)
    return {
        "already_registered": has_history,
        "order_status": (history_order or {}).get("status"),
        "uid": uid, "is_gold": is_gold,
        "expires_date": expires, "product_id": pid,
        "blocked": False, "check": check,
        "error": None,
        "block_reason": None,
        "is_renewal": has_history,
    }


def _gold_block_error(raw_username):
    """Return None if purchase may proceed, else (error_code, msg).
    
    Fail-closed for:
    - User WITH live Gold (already_gold_live)
    - User WITH in-flight order (duplicate_in_progress)
    Fail-open for:
    - User with history (completed/failed) but NO live Gold → allow renewal
    - User NEW + RevenueCat timeout → allow purchase
    """
    result = _gold_check(raw_username)
    if not result["blocked"]:
        return None
    
    reason = result.get("block_reason", None)
    if reason == "already_gold_live":
        return ("already_gold_live", GOLD_BLOCK_MSG)
    if reason == "duplicate_in_progress":
        return ("duplicate_in_progress", DUPLICATE_IN_PROGRESS_MSG)
    # Fallback for any unexpected block_reason
    return ("already_gold_live", GOLD_BLOCK_MSG)


@bp.route("/")
def index():
    m = _maintenance_active()
    if m is not None:
        return render_template("maintenance.html", settings=m), 503
    theme = site_settings.get_theme().get("name", "gold")
    layout = site_settings.get_layout().get("name", "stacked")
    return render_template("index.html", theme=theme, layout=layout)


@bp.route("/api/mobileconfig/download-ticket", methods=["POST"])
@access_required
def mobileconfig_create_ticket():
    """Generate a single-use download ticket valid for 60 seconds for downloading mobileconfig.
    Requires completed iOS queue request or activation order owned by user.
    """
    data = request.json if request.is_json and isinstance(request.json, dict) else {}
    client_id = (data.get("client_id") or "").strip()
    act_order_id = data.get("activation_order_id")

    if not client_id and not act_order_id:
        return jsonify({
            "success": False,
            "error": "client_id_required",
            "msg": "Cần cung cấp client_id hoặc activation_order_id của yêu cầu nâng cấp đã hoàn thành.",
        }), 400

    user_id = g.current_user["id"]
    conn = db.get_conn()

    if act_order_id:
        act_order = db.get_activation_order_by_id(act_order_id, user_id=user_id)
        if not act_order:
            return jsonify({
                "success": False,
                "error": "order_not_found",
                "msg": "Không tìm thấy yêu cầu nâng cấp phù hợp hoặc bạn không có quyền truy cập.",
            }), 403
        if act_order["status"] != "completed":
            return jsonify({
                "success": False,
                "error": "order_not_completed",
                "msg": "Yêu cầu nâng cấp chưa hoàn thành. Không thể cấp quyền tải cấu hình.",
            }), 403
        if act_order["platform"] != "ios":
            return jsonify({
                "success": False,
                "error": "platform_mismatch",
                "msg": "Cấu hình DNS chỉ áp dụng cho thiết bị iOS.",
            }), 403
        if act_order.get("activation_provider_snapshot") in ("manual_locket", "manual_locket_pro"):
            return jsonify({
                "success": False, "error": "manual_dns_delivery",
                "msg": "Admin sẽ gửi DNS trực tiếp qua thông tin liên hệ của bạn.",
            }), 403
        client_id = act_order.get("queue_client_id") or client_id
    else:
        order = conn.execute(
            "SELECT * FROM queue_requests WHERE client_id = ?", (client_id,)
        ).fetchone()

        if not order or order["user_id"] != user_id:
            return jsonify({
                "success": False,
                "error": "order_not_found",
                "msg": "Không tìm thấy yêu cầu nâng cấp phù hợp hoặc bạn không có quyền truy cập.",
            }), 403

        if order["status"] != "completed":
            return jsonify({
                "success": False,
                "error": "order_not_completed",
                "msg": "Yêu cầu nâng cấp chưa hoàn thành. Không thể cấp quyền tải cấu hình.",
            }), 403

        if order["platform"] != "ios":
            return jsonify({
                "success": False,
                "error": "platform_mismatch",
                "msg": "Cấu hình DNS chỉ áp dụng cho thiết bị iOS.",
            }), 403

        act_order_id = order["activation_order_id"] if "activation_order_id" in order.keys() else None

    raw_ticket = secrets.token_urlsafe(32)
    ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
    expires_at = time.time() + 60.0
    conn.execute(
        """INSERT INTO download_tickets
           (ticket_hash, user_id, client_id, artifact_type, created_at, expires_at, activation_order_id)
           VALUES (?, ?, ?, 'mobileconfig', ?, ?, ?)""",
        (ticket_hash, user_id, client_id, time.time(), expires_at, act_order_id),
    )
    download_url = f"/api/mobileconfig?ticket={raw_ticket}"
    return jsonify({
        "success": True,
        "ticket": raw_ticket,
        "download_url": download_url,
        "expires_in": 60,
    })


@bp.route("/api/mobileconfig", methods=["GET"])
def mobileconfig_download():
    """Serve the mobileconfig with the exact headers iOS needs to trigger the
    'Install Profile' system dialog (instead of saving as a regular download).
    Requires a valid single-use ticket or admin session.
    """
    raw_ticket = (request.args.get("ticket") or "").strip()
    is_admin = _is_request_admin()

    if not is_admin:
        if not raw_ticket:
            return jsonify({
                "success": False,
                "error": "missing_ticket",
                "msg": "Cần có download ticket để tải cấu hình. Vui lòng tạo ticket trước.",
            }), 403

        ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
        ticket_row = db.claim_download_ticket(ticket_hash, expected_artifact_type="mobileconfig")
        if not ticket_row:
            return jsonify({
                "success": False,
                "error": "invalid_ticket",
                "msg": "Download ticket không hợp lệ, đã hết hạn hoặc đã được sử dụng.",
            }), 403

    if os.getenv("ENABLE_ACCEL_REDIRECT") == "1":
        resp = make_response("")
        resp.headers["X-Accel-Redirect"] = "/protected_downloads/locket.mobileconfig"
        resp.headers["Content-Type"] = "application/x-apple-aspen-config"
        resp.headers["Content-Disposition"] = 'inline; filename="locket.mobileconfig"'
        resp.headers["Cache-Control"] = "no-store, max-age=0"
        return resp

    path = _mobileconfig_path()
    if not os.path.exists(path):
        return jsonify({"success": False, "msg": "Profile not configured"}), 404
    resp = send_file(
        path,
        mimetype="application/x-apple-aspen-config",
        as_attachment=False,
        download_name="locket.mobileconfig",
    )
    resp.headers["Content-Disposition"] = 'inline; filename="locket.mobileconfig"'
    resp.headers["Cache-Control"] = "no-store, max-age=0"
    return resp


@bp.route("/api/apk/download-ticket", methods=["POST"])
@access_required
def apk_create_ticket():
    """Generate a single-use download ticket valid for 300 seconds for downloading Android APK.
    Requires completed Android queue request or activation order owned by user.
    """
    data = request.json if request.is_json and isinstance(request.json, dict) else {}
    client_id = (data.get("client_id") or "").strip()
    act_order_id = data.get("activation_order_id")

    if not client_id and not act_order_id:
        return jsonify({
            "success": False,
            "error": "client_id_required",
            "msg": "Cần cung cấp client_id hoặc activation_order_id của yêu cầu nâng cấp đã hoàn thành.",
        }), 400

    user_id = g.current_user["id"]
    conn = db.get_conn()

    if act_order_id:
        act_order = db.get_activation_order_by_id(act_order_id, user_id=user_id)
        if not act_order:
            return jsonify({
                "success": False,
                "error": "order_not_found",
                "msg": "Không tìm thấy yêu cầu nâng cấp phù hợp hoặc bạn không có quyền truy cập.",
            }), 403
        if act_order["status"] != "completed":
            return jsonify({
                "success": False,
                "error": "order_not_completed",
                "msg": "Yêu cầu nâng cấp chưa hoàn thành. Không thể cấp quyền tải file APK.",
            }), 403
        if act_order["platform"] != "android":
            return jsonify({
                "success": False,
                "error": "platform_mismatch",
                "msg": "File cài đặt APK chỉ áp dụng cho thiết bị Android.",
            }), 403
        if act_order.get("fulfillment_mode_snapshot") != "apk_download":
            return jsonify({
                "success": False,
                "error": "fulfillment_mismatch",
                "msg": "Đơn này không thuộc luồng cấp file APK.",
            }), 403
        client_id = act_order.get("queue_client_id") or client_id
    else:
        order = conn.execute(
            "SELECT * FROM queue_requests WHERE client_id = ?", (client_id,)
        ).fetchone()

        if not order or order["user_id"] != user_id:
            return jsonify({
                "success": False,
                "error": "order_not_found",
                "msg": "Không tìm thấy yêu cầu nâng cấp phù hợp hoặc bạn không có quyền truy cập.",
            }), 403

        if order["status"] != "completed":
            return jsonify({
                "success": False,
                "error": "order_not_completed",
                "msg": "Yêu cầu nâng cấp chưa hoàn thành. Không thể cấp quyền tải file APK.",
            }), 403

        if order["platform"] != "android":
            return jsonify({
                "success": False,
                "error": "platform_mismatch",
                "msg": "File cài đặt APK chỉ áp dụng cho thiết bị Android.",
            }), 403

        act_order_id = order["activation_order_id"] if "activation_order_id" in order.keys() else None
        if not act_order_id:
            return jsonify({
                "success": False,
                "error": "paid_order_required",
                "msg": "Yêu cầu tải APK phải liên kết với một đơn gói Android đã thanh toán.",
            }), 403
        linked_order = db.get_activation_order_by_id(act_order_id, user_id=user_id)
        if not linked_order:
            return jsonify({
                "success": False,
                "error": "order_not_found",
                "msg": "Không tìm thấy đơn gói Android đã thanh toán thuộc tài khoản này.",
            }), 403
        if linked_order.get("status") != "completed":
            return jsonify({
                "success": False,
                "error": "order_not_completed",
                "msg": "Đơn gói Android chưa hoàn thành nên chưa thể tải APK.",
            }), 403
        if (
            linked_order.get("platform") != "android"
            or linked_order.get("fulfillment_mode_snapshot") != "apk_download"
        ):
            return jsonify({
                "success": False,
                "error": "fulfillment_mismatch",
                "msg": "Đơn này không thuộc luồng cấp file APK.",
            }), 403

    raw_ticket = secrets.token_urlsafe(32)
    ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
    expires_at = time.time() + 300.0
    conn.execute(
        """INSERT INTO download_tickets
           (ticket_hash, user_id, client_id, artifact_type, created_at, expires_at, activation_order_id)
           VALUES (?, ?, ?, 'apk', ?, ?, ?)""",
        (ticket_hash, user_id, client_id, time.time(), expires_at, act_order_id),
    )
    download_url = f"/api/apk?ticket={raw_ticket}"
    return jsonify({
        "success": True,
        "ticket": raw_ticket,
        "download_url": download_url,
        "expires_in": 300,
    })


@bp.route("/api/apk", methods=["GET"])
def apk_download():
    """Serve the Android APK securely with single-use ticket or admin session.
    Supports X-Accel-Redirect for production Nginx or send_file for local dev.
    """
    raw_ticket = (request.args.get("ticket") or "").strip()
    is_admin = _is_request_admin()
    ticket_row = None

    if not is_admin:
        if not raw_ticket:
            return jsonify({
                "success": False,
                "error": "missing_ticket",
                "msg": "Cần có download ticket để tải APK. Vui lòng tạo ticket trước.",
            }), 403

        ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
        ticket_row = db.claim_download_ticket(ticket_hash, expected_artifact_type="apk")
        if not ticket_row:
            return jsonify({
                "success": False,
                "error": "invalid_ticket",
                "msg": "Download ticket không hợp lệ, đã hết hạn hoặc đã được sử dụng.",
            }), 403

    if ticket_row and ticket_row.get("activation_order_id"):
        db.get_conn().execute(
            "UPDATE activation_orders SET download_accessed_at = ?, updated_at = ? WHERE id = ?",
            (time.time(), time.time(), ticket_row["activation_order_id"]),
        )

    external_url = None if current_app.config.get("TESTING") else _external_apk_url()
    if external_url:
        resp = redirect(external_url, code=302)
        resp.headers["Cache-Control"] = "private, no-store, max-age=0"
        resp.headers["Referrer-Policy"] = "no-referrer"
        return resp

    if os.getenv("ENABLE_ACCEL_REDIRECT") == "1":
        resp = make_response("")
        resp.headers["X-Accel-Redirect"] = "/protected_downloads/Locket_v1.200.0-gocmod.com.apk"
        resp.headers["Content-Type"] = "application/vnd.android.package-archive"
        resp.headers["Content-Disposition"] = 'attachment; filename="Locket_Gold_v1.200.0.apk"'
        resp.headers["Cache-Control"] = "no-store, max-age=0"
        return resp

    apk_path = _apk_path()
    if not os.path.exists(apk_path):
        return jsonify({"success": False, "msg": "File APK không tồn tại trên máy chủ."}), 404

    resp = send_file(
        apk_path,
        mimetype="application/vnd.android.package-archive",
        as_attachment=True,
        download_name="Locket_Gold_v1.200.0.apk",
    )
    resp.headers["Cache-Control"] = "no-store, max-age=0"
    return resp


@bp.route("/api/site-settings", methods=["GET"])
@bp.route("/api/site/settings", methods=["GET"])
def site_settings_public():
    payload = site_settings.public_view()
    # Whether the current visitor is actually under maintenance (after admin
    # bypass). FE uses this to decide whether to redirect to the maintenance
    # page — `maintenance.enabled` alone would loop admins.
    payload["maintenance_active"] = _maintenance_active() is not None
    return jsonify({"success": True, **payload})


@bp.route("/api/get-user-info", methods=["POST"])
@access_required
def get_user_info():
    blocked = _maintenance_json_response()
    if blocked is not None:
        return blocked
    rotator = current_app.rotator
    qm = current_app.queue_manager
    if rotator is None or rotator.size() == 0:
        return _no_accounts_response()

    data = request.json or {}
    username = data.get("username")
    if not username:
        return jsonify({"success": False, "msg": "Username is required"}), 400

    try:
        print(f"Looking up user: {username}")
        user_data = None
        try:
            account_info = qm.call_round_robin("getUserByUsername", username)
            if account_info and "result" in account_info:
                user_data = account_info.get("result", {}).get("data")
        except Exception as e:
            print(f"call_round_robin getUserByUsername failed: {e}")

        if not user_data:
            from ..user_resolver import resolve_locket_uid
            resolved_uid = resolve_locket_uid(username)
            if resolved_uid:
                clean_name = username.split("/")[-1].split("?")[0]
                user_data = {
                    "uid": resolved_uid,
                    "username": clean_name if len(clean_name) < 25 else "Locket User",
                    "first_name": "Locket",
                    "last_name": "User",
                    "profile_picture_url": "",
                }

        if not user_data:
            return jsonify({"success": False, "msg": "Không tìm thấy thông tin tài khoản Locket. Vui lòng kiểm tra lại."}), 404

        return jsonify({
            "success": True,
            "data": {
                "uid": user_data.get("uid"),
                "username": user_data.get("username"),
                "first_name": user_data.get("first_name", ""),
                "last_name": user_data.get("last_name", ""),
                "profile_picture_url": user_data.get("profile_picture_url", ""),
            },
        })

    except Exception as e:
        print(f"Error in get user info: {e}")
        return jsonify({"success": False, "msg": "Đã xảy ra lỗi khi tìm kiếm tài khoản Locket."}), 500


@bp.route("/api/check-gold", methods=["POST"])
@access_required
def check_gold():
    """New-user-only precheck: history DB + live RevenueCap Gold (read-only)."""
    blocked = _maintenance_json_response()
    if blocked is not None:
        return blocked
    rotator = current_app.rotator
    if rotator is None or rotator.size() == 0:
        return _no_accounts_response()

    data = request.get_json(silent=True) or {}
    raw = (data.get("username") or "").strip()
    if not raw:
        return jsonify({"success": False, "error": "username_required"}), 400

    # Try cache first to avoid hitting RevenueCat on every request
    # Skip cache in TESTING mode to avoid cross-test contamination
    cached_result = _get_cached_gold_check(raw) if not current_app.config.get("TESTING") else None
    if cached_result is not None:
        result = cached_result
    else:
        result = _gold_check(raw)
        # Cache only hard-block results (history or live Gold).
        # Do NOT cache timeout/fail-open results — let new users always proceed.
        if not current_app.config.get("TESTING") and result["blocked"]:
            _set_cached_gold_check(raw, result)

    return jsonify({
        "success": True,
        "uid": result["uid"],
        "is_gold": result["is_gold"],
        "expires_date": result["expires_date"],
        "product_id": result["product_id"],
        "already_registered": result["already_registered"],
        "order_status": result["order_status"],
        "blocked": result["blocked"],
        "check": result["check"],
        "is_renewal": result["is_renewal"],
        "block_reason": result.get("block_reason"),
    })


@bp.route("/api/restore", methods=["POST"])
@access_required
def restore_purchase():
    """Add a request to the queue bound to the logged-in user and platform. Returns client_id for polling."""
    blocked = _maintenance_json_response()
    if blocked is not None:
        return blocked

    rotator = current_app.rotator
    qm = current_app.queue_manager
    if rotator is None or rotator.size() == 0:
        return _no_accounts_response()

    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400

    data = request.json or {}
    platform = data.get("platform")
    if not platform or platform not in ("ios", "android"):
        return jsonify({
            "success": False,
            "error": "invalid_platform",
            "msg": "Vui lòng chọn nền tảng thiết bị hợp lệ (iOS hoặc Android).",
        }), 400

    username = (data.get("username") or "").strip()
    if not username:
        return jsonify({"success": False, "msg": "Username is required"}), 400

    gold_block = _gold_block_error(username)
    if gold_block is not None:
        code, msg = gold_block
        return jsonify({"success": False, "error": code, "msg": msg}), 409

    user_id = g.current_user["id"]

    try:
        client_id = qm.add_to_queue(username, user_id=user_id, platform=platform)
        if client_id is None:
            return jsonify({"success": False, "msg": "Queue is full, please try again later."}), 503

        status = qm.get_status(client_id, user_id=user_id)
        return jsonify({
            "success": True,
            "client_id": client_id,
            "platform": platform,
            "position": status["position"],
            "total_queue": status["total_queue"],
            "estimated_time": status["estimated_time"],
        })
    except Exception as e:
        print(f"Error adding to queue: {e}")
        return jsonify({"success": False, "msg": f"An error occurred: {str(e)}"}), 500


@bp.route("/api/recent-history", methods=["GET"])
def recent_history():
    """Public-safe recent history. Username is masked (a**** style); slot_id
    and error details are stripped. Returns up to 30 newest entries."""
    cutoff = __import__("time").time() - 24 * 3600
    rows = db.get_conn().execute(
        "SELECT username, status, duration, completed_at "
        "FROM recent_log WHERE completed_at >= ? "
        "ORDER BY id DESC LIMIT 30",
        (cutoff,),
    ).fetchall()
    items = []
    for r in rows:
        completed_at = None
        if r["completed_at"] is not None:
            completed_at = datetime.fromtimestamp(
                r["completed_at"], tz=timezone.utc
            ).isoformat()
        items.append({
            "username": _mask_username(r["username"]),
            "status": r["status"],
            "duration": r["duration"],
            "completed_at": completed_at,
        })
    return jsonify({"success": True, "items": items})


@bp.route("/api/mobileconfig/history", methods=["GET"])
def mobileconfig_history_public():
    """Public-safe profile update history. Filenames are stripped (admins only
    see those); we expose action + size + signed flag + timestamp so users
    know when the profile was last refreshed."""
    rows = db.get_conn().execute(
        "SELECT action, size, signed, created_at "
        "FROM mobileconfig_history ORDER BY id DESC LIMIT 10"
    ).fetchall()
    items = [
        {
            "action": r["action"],
            "size": r["size"],
            "signed": bool(r["signed"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]
    return jsonify({"success": True, "items": items})


@bp.route("/api/queue/global-status", methods=["GET"])
def global_queue_status():
    """Aggregate queue stats — no client_id required."""
    return jsonify({"success": True, **current_app.queue_manager.get_global_status()})


@bp.route("/api/queue/status", methods=["POST"])
@access_required
def queue_status():
    """Per-client polling endpoint. Requires access token.
    Validates that client_id belongs to the logged in user.
    """
    data = request.json or {}
    client_id = data.get("client_id")
    if not client_id:
        return jsonify({"success": False, "msg": "client_id is required"}), 400
    user_id = g.current_user["id"]
    conn = db.get_conn()
    row = conn.execute(
        "SELECT user_id FROM queue_requests WHERE client_id = ?", (client_id,)
    ).fetchone()
    if not row or row["user_id"] != user_id:
        return jsonify({
            "success": False,
            "status": "not_found",
            "error": "not_found",
            "msg": "Yêu cầu không tồn tại hoặc không thuộc quyền sở hữu của bạn.",
        }), 404
    return jsonify({"success": True, **current_app.queue_manager.get_status(client_id, user_id=user_id)})


@bp.route("/api/queue/my-active", methods=["GET"])
@access_required
def my_active_queue():
    """Return the current user's active in-flight request if any."""
    user_id = g.current_user["id"]
    conn = db.get_conn()
    row = conn.execute(
        "SELECT client_id, username, status, added_at, platform FROM queue_requests "
        "WHERE user_id = ? AND status IN ('waiting', 'processing') "
        "ORDER BY added_at DESC LIMIT 1",
        (user_id,),
    ).fetchone()
    if not row:
        return jsonify({"success": True, "active": None})
    status = current_app.queue_manager.get_status(row["client_id"], user_id=user_id)
    return jsonify({
        "success": True,
        "active": {
            "client_id": row["client_id"],
            "username": row["username"],
            **status,
            "platform": row["platform"],
        },
    })


# ---- Plans Endpoints ----

@bp.route("/api/plans", methods=["GET"])
def list_plans():
    """Return list of active plans."""
    plans = [p for p in db.list_active_plans() if p.get("service_type") != "spotify"]
    return jsonify({"success": True, "plans": plans})


@bp.get('/api/pro-trial/status')
@access_required
def pro_trial_status():
    from .. import pro_trial
    trial = pro_trial.status(db.get_conn(), g.current_user['id'])
    trial['available_plan_ids'] = [row['id'] for row in db.get_conn().execute('''SELECT id FROM plans
        WHERE activation_provider='manual_locket_pro' AND service_type='locket'
        AND price_vnd=5000 AND is_active=1 AND inventory_status='in_stock' ORDER BY sort_order,id''')]
    response = jsonify(success=True, trial=trial)
    response.headers['Cache-Control'] = 'no-store'
    return response


# ---- LunaKey Provider Lookup ----

@bp.route("/api/locket/lookup", methods=["POST"])
@bp.route("/api/lunakey/lookup", methods=["POST"])
@access_required
def lunakey_lookup():
    """Look up a Locket profile through the plan's provider and persist a
    server-side confirmation token. The client never supplies a UID."""
    from .. import lunakey_service

    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403

    from ..user_auth import is_rate_limited
    user_id = g.current_user["id"]
    ip = request.remote_addr or "127.0.0.1"
    if is_rate_limited(f"lk_lookup:{user_id}", max_requests=20, window_seconds=300) or \
       is_rate_limited(f"lk_lookup_ip:{ip}", max_requests=40, window_seconds=300):
        return jsonify({
            "success": False,
            "error": "rate_limited",
            "msg": "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
        }), 429

    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400
    body = request.json or {}
    plan_id = body.get("plan_id")
    username = str(body.get("username") or "").strip()
    if not plan_id:
        return jsonify({"success": False, "error": "plan_id_required", "msg": "Vui lòng chọn gói dịch vụ."}), 400

    plan = db.get_plan_by_id(plan_id, public=False)
    if not plan or not plan.get("is_active"):
        return jsonify({"success": False, "error": "plan_unavailable", "msg": "Gói dịch vụ không khả dụng."}), 400
    if (plan.get("activation_provider") or "legacy_locket") not in ("lunakey", "manual_locket", "manual_locket_pro"):
        return jsonify({"success": False, "error": "invalid_provider", "msg": "Gói này không dùng nguồn LunaKey."}), 400

    try:
        token, profile = lunakey_service.lookup_and_confirm(user_id, plan, username)
    except lunakey_service.ProviderError as exc:
        return jsonify({"success": False, "error": exc.code, "msg": exc.message}), exc.http_status

    return jsonify({
        "success": True,
        "lookup_token": token,
        "expires_in": lunakey_service.LOOKUP_TOKEN_TTL_SECONDS,
        "plan": {
            "id": plan["id"],
            "name": plan["name"],
            "provider": plan.get("activation_provider") or "lunakey",
            "provider_category": plan.get("provider_category"),
            "warranty_months": plan.get("warranty_months"),
            "warranty_policy": plan.get("warranty_policy"),
        },
        "profile": profile,
    })


# ---- Wallet Endpoints ----

@bp.route("/api/wallet", methods=["GET"])
@access_required
def get_wallet():
    """Get current user's coin balance."""
    user_id = g.current_user["id"]
    balance = db.get_wallet_balance(user_id)
    return jsonify({"success": True, "balance_coin": balance})


@bp.route("/api/wallet/transactions", methods=["GET"])
@access_required
def get_wallet_txs():
    """Get paginated ledger of wallet transactions."""
    user_id = g.current_user["id"]
    limit = request.args.get("limit", 20)
    offset = request.args.get("offset", 0)
    data = db.get_wallet_transactions(user_id, limit=limit, offset=offset)
    return jsonify({"success": True, **data})


# ---- Payment Orders Endpoints ----

_renew_rate_limits = {}

def reset_renew_rate_limits():
    _renew_rate_limits.clear()

def _check_renew_rate_limit(user_id: int) -> bool:
    now = time.time()
    win = int(now // 60)
    key = (user_id, win)
    count = _renew_rate_limits.get(key, 0)
    if count >= 5:
        return False
    _renew_rate_limits[key] = count + 1
    if len(_renew_rate_limits) > 500:
        cutoff = win - 2
        for k in list(_renew_rate_limits.keys()):
            if k[1] < cutoff:
                _renew_rate_limits.pop(k, None)
    return True


@bp.route("/api/payments/topup", methods=["POST"])
@access_required
def create_topup_payment():
    """Create a pending VietQR payment order for wallet top-up."""
    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403
    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400
    body = request.json or {}
    raw_amount = body.get("amount_vnd")
    if raw_amount is None and "amount_coin" in body:
        try:
            c = int(body["amount_coin"])
            raw_amount = c * 1000
        except (TypeError, ValueError):
            raw_amount = None
    try:
        amount_vnd = int(raw_amount)
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "invalid_amount", "msg": "Số tiền nạp phải là số nguyên VNĐ."}), 400

    if amount_vnd <= 0 or amount_vnd % 1000 != 0:
        return jsonify({"success": False, "error": "invalid_amount", "msg": "Số tiền nạp phải là bội số của 1.000 VNĐ."}), 400

    user_id = g.current_user["id"]
    idempotency_key = str(body.get("idempotency_key") or "").strip()
    if len(idempotency_key) > 200:
        return jsonify({
            "success": False,
            "error": "invalid_idempotency_key",
            "msg": "Khóa chống trùng giao dịch không hợp lệ.",
        }), 400

    # Idempotency check: same user and idempotency key
    if idempotency_key:
        existing = db.get_payment_order_by_idempotency(user_id, idempotency_key)
        if existing:
            if existing["purpose"] == "wallet_topup" and existing["amount_vnd"] == amount_vnd:
                now = time.time()
                transfer_code = existing.get("transfer_code") or existing["payment_code"]
                qr_url = existing.get("qr_payload") or payment_service.build_vietqr_url(existing["amount_vnd"], transfer_code)
                return jsonify({
                    "success": True,
                    "payment_id": existing["id"],
                    "payment_code": existing["payment_code"],
                    "payment_ref": existing["payment_code"],
                    "transfer_code": transfer_code,
                    "purpose": "wallet_topup",
                    "amount_vnd": existing["amount_vnd"],
                    "amount_coin": existing["coin_amount"],
                    "coin_amount": existing["coin_amount"],
                    "qr_url": qr_url,
                    "status": existing["status"],
                    "created_at": existing["created_at"],
                    "expires_at": existing["expires_at"],
                    "expires_in": max(0, int(existing["expires_at"] - now)),
                    "server_time": now,
                    "bank_config": payment_service.get_bank_config(),
                })
            else:
                return jsonify({
                    "success": False,
                    "error": "idempotency_conflict",
                    "msg": "Khóa xử lý trùng lặp nhưng nội dung yêu cầu khác nhau.",
                }), 409

    conn = db.get_conn()
    now = time.time()
    ttl = payment_service.get_payment_config()["ttl"]
    key_to_store = idempotency_key or f"topup_{user_id}_{secrets.token_hex(8)}"
    idempotency_hash = hashlib.sha256(f"topup:{amount_vnd}".encode()).hexdigest()

    try:
        conn.execute("BEGIN IMMEDIATE")
        payment_code = payment_service.generate_internal_payment_code("PAY")
        transfer_code = payment_service.allocate_transfer_code(conn, now)
        qr_url = payment_service.build_vietqr_url(amount_vnd, transfer_code)
        bank_cfg = payment_service.get_bank_config()

        cursor = conn.execute(
            """INSERT INTO payment_orders
               (payment_code, transfer_code, idempotency_hash, user_id, purpose, plan_id,
                amount_vnd, coin_amount, provider, status, qr_payload, idempotency_key,
                expires_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'wallet_topup', NULL, ?, ?, 'vietqr', 'pending', ?, ?, ?, ?, ?)""",
            (
                payment_code,
                transfer_code,
                idempotency_hash,
                user_id,
                amount_vnd,
                amount_vnd // 1000,
                qr_url,
                key_to_store,
                now + ttl,
                now,
                now,
            ),
        )
        pay_id = cursor.lastrowid
        conn.execute("COMMIT")
    except payment_service.PaymentCodePoolExhaustedError:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        return jsonify({
            "success": False,
            "error": "payment_code_pool_exhausted",
            "msg": "Hệ thống đang quá tải mã chuyển khoản. Vui lòng thử lại sau ít phút.",
        }), 503
    except sqlite3.IntegrityError:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        if idempotency_key:
            existing = db.get_payment_order_by_idempotency(user_id, idempotency_key)
            if existing and existing["purpose"] == "wallet_topup" and existing["amount_vnd"] == amount_vnd:
                now = time.time()
                transfer_code = existing.get("transfer_code") or existing["payment_code"]
                qr_url = existing.get("qr_payload") or payment_service.build_vietqr_url(existing["amount_vnd"], transfer_code)
                return jsonify({
                    "success": True,
                    "payment_id": existing["id"],
                    "payment_code": existing["payment_code"],
                    "payment_ref": existing["payment_code"],
                    "transfer_code": transfer_code,
                    "purpose": "wallet_topup",
                    "amount_vnd": existing["amount_vnd"],
                    "amount_coin": existing["coin_amount"],
                    "coin_amount": existing["coin_amount"],
                    "qr_url": qr_url,
                    "status": existing["status"],
                    "created_at": existing["created_at"],
                    "expires_at": existing["expires_at"],
                    "expires_in": max(0, int(existing["expires_at"] - now)),
                    "server_time": now,
                    "bank_config": payment_service.get_bank_config(),
                })
            return jsonify({
                "success": False,
                "error": "idempotency_conflict",
                "msg": "Khóa xử lý trùng lặp nhưng nội dung yêu cầu khác nhau.",
            }), 409
        raise

    coin_amount = amount_vnd // 1000
    return jsonify({
        "success": True,
        "payment_id": pay_id,
        "payment_code": payment_code,
        "payment_ref": payment_code,
        "transfer_code": transfer_code,
        "purpose": "wallet_topup",
        "amount_vnd": amount_vnd,
        "amount_coin": coin_amount,
        "coin_amount": coin_amount,
        "qr_url": qr_url,
        "status": "pending",
        "created_at": now,
        "expires_at": now + ttl,
        "expires_in": ttl,
        "server_time": now,
        "bank_config": bank_cfg,
    })


def _plan_payment_replay(user_id, plan_id, platform, coupon_code, idempotency_key, request_fingerprint, *, body=None):
    """Resolve QR replay both before validation and after acquiring the write lock."""
    if not idempotency_key:
        return None
    existing = db.get_payment_order_by_idempotency(user_id, idempotency_key)
    if not existing:
        return None
    act_row = db.get_conn().execute(
        "SELECT * FROM activation_orders WHERE payment_order_id=? ORDER BY id DESC LIMIT 1",
        (existing["id"],)).fetchone()
    if act_row is not None and body is not None:
        # Provider is a server policy field, not part of the client's payload.
        # Compare against the original provider when an operator edits a plan.
        request_fingerprint = _request_fingerprint(plan_id, platform,
            act_row["activation_provider_snapshot"] or "legacy_locket",
            str(body.get("username") or body.get("target_username") or "").strip(),
            str(body.get("contact_zalo") or ""), str(body.get("contact_facebook") or ""), coupon_code)
    if (existing["purpose"] != "plan_purchase" or existing["plan_id"] != plan_id
            or (existing.get("coupon_code_snapshot") or "") != coupon_code
            or act_row is None or act_row["user_id"] != user_id or act_row["platform"] != platform
            or not _fingerprint_matches(act_row, request_fingerprint)):
        return jsonify(success=False, error="idempotency_conflict",
                       msg="Khóa xử lý trùng lặp nhưng nội dung yêu cầu khác nhau."), 409
    now = time.time()
    transfer_code = existing.get("transfer_code") or existing["payment_code"]
    qr_url = existing.get("qr_payload") or payment_service.build_vietqr_url(existing["amount_vnd"], transfer_code)
    return jsonify(success=True, payment_id=existing["id"], payment_code=existing["payment_code"],
        payment_ref=existing["payment_code"], transfer_code=transfer_code, activation_order_id=act_row["id"],
        fulfillment_mode=act_row["fulfillment_mode_snapshot"], purpose="plan_purchase", amount_vnd=existing["amount_vnd"],
        coin_amount=existing["coin_amount"], qr_url=qr_url, status=existing["status"], created_at=existing["created_at"],
        expires_at=existing["expires_at"], expires_in=max(0, int(existing["expires_at"] - now)), server_time=now,
        bank_config=payment_service.get_bank_config())


@bp.route("/api/payments/plan", methods=["POST"])
@access_required
def create_plan_payment():
    """Create a pending VietQR payment order directly for a plan purchase."""
    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403
    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400
    body = request.json or {}
    plan_id = body.get("plan_id")
    platform = (body.get("platform") or "").strip().lower()

    if not plan_id:
        return jsonify({"success": False, "error": "plan_id_required", "msg": "Vui lòng chọn gói dịch vụ."}), 400
    if platform not in ("ios", "android"):
        return jsonify({"success": False, "error": "invalid_platform", "msg": "Vui lòng chọn nền tảng hợp lệ (ios hoặc android)."}), 400
    # Load the plan even when inactive: an idempotent replay must still work.
    plan = db.get_plan_by_id(plan_id, public=False)
    if not plan:
        return jsonify({"success": False, "error": "plan_not_found", "msg": "Không tìm thấy gói dịch vụ."}), 400

    user_id = g.current_user["id"]
    provider = plan.get("activation_provider") or "legacy_locket"
    raw_username = str(body.get("username") or body.get("target_username") or "").strip()

    idempotency_key = str(body.get("idempotency_key") or "").strip()
    if len(idempotency_key) > 200:
        return jsonify({
            "success": False,
            "error": "invalid_idempotency_key",
            "msg": "Khóa chống trùng giao dịch không hợp lệ.",
        }), 400

    raw_coupon_code = str(body.get("coupon_code") or "").strip()
    coupon_code = ""
    if raw_coupon_code:
        from .. import coupon_service
        try:
            coupon_code = coupon_service.normalize_code(raw_coupon_code)
        except ValueError as exc:
            return jsonify({
                "success": False,
                "error": "invalid_code_format",
                "msg": str(exc),
            }), 400

    request_fingerprint = _request_fingerprint(
        plan_id, platform, provider, raw_username,
        str(body.get("contact_zalo") or ""), str(body.get("contact_facebook") or ""), coupon_code,
    )

    # Idempotent replay is resolved BEFORE any new-order-only condition (plan
    # active, provider readiness/pause, lookup token). The stored order is
    # returned for the same owner + plan + coupon + request fingerprint.
    replay = _plan_payment_replay(user_id, plan_id, platform, coupon_code, idempotency_key, request_fingerprint, body=body)
    if replay is not None:
        return replay

    # New order only: enforce availability and provider state now.
    if plan.get("service_type") == "spotify":
        return jsonify(success=False, error="wrong_service", msg="Use the Spotify API for this plan."), 400
    if db.is_retired_plan(plan):
        return jsonify(success=False, error="module_retired", msg="Module has been retired from new sales."), 409
    if not plan["is_active"]:
        return jsonify({"success": False, "error": "plan_unavailable", "msg": "Gói dịch vụ không khả dụng hoặc đã bị ẩn."}), 400
    if plan.get("inventory_status") == "out_of_stock":
        return jsonify({"success": False, "error": "out_of_stock", "msg": "Gói dịch vụ tạm hết hàng."}), 400
    if plan["supported_platforms"] != "all" and plan["supported_platforms"] != platform:
        return jsonify({"success": False, "error": "platform_not_supported", "msg": f"Gói này chỉ hỗ trợ {plan['supported_platforms']}."}), 400

    provider_meta = None
    if provider == "lunakey":
        provider_meta, provider_error = _resolve_lunakey_purchase(plan, body, user_id)
        if provider_error:
            return provider_error
        mode = "auto_activation"
        username = provider_meta["username"]
        contact_zalo = None
        contact_facebook = None
    else:
        mode, username, contact_zalo, contact_facebook, validation_error = _validate_fulfillment_payload(
            plan, platform, body
        )
        if validation_error:
            return validation_error
        if provider in ("manual_locket", "manual_locket_pro"):
            provider_meta, provider_error = _resolve_lunakey_purchase(plan, body, user_id)
            if provider_error:
                return provider_error
            username = provider_meta["username"]

    # LunaKey eligibility was already enforced from the server-side lookup
    # confirmation; the legacy RevenueCat precheck must not run for it.
    if provider not in ("lunakey", "manual_locket", "manual_locket_pro") and plan.get("service_type") != "spotify":
        gold_block = _gold_block_error(username)
        if gold_block is not None:
            code, msg = gold_block
            return jsonify({"success": False, "error": code, "msg": msg}), 409
    elif provider in ("lunakey", "manual_locket", "manual_locket_pro"):
        dup_error = _lunakey_duplicate_error(provider_meta)
        if dup_error:
            return dup_error

    conn = db.get_conn()
    now = time.time()
    ttl = payment_service.get_payment_config()["ttl"]
    key_to_store = idempotency_key or f"planpay_{user_id}_{secrets.token_hex(8)}"
    idempotency_hash = hashlib.sha256(
        f"plan:{plan_id}:{platform}:{mode}:{username}:{contact_zalo or ''}:{contact_facebook or ''}:{coupon_code}".encode()
    ).hexdigest()

    from ..checkout_review import (PurchaseReviewError, activation_sale_block,
                                   activation_terms, read_review, review_enabled, verify_review)
    try:
        conn.execute("BEGIN IMMEDIATE")
        now = time.time()
        replay = _plan_payment_replay(user_id, plan_id, platform, coupon_code, idempotency_key, request_fingerprint, body=body)
        if replay is not None:
            conn.execute("COMMIT")
            return replay
        # Price and terms must come from this transaction's current plan.
        plan = db.get_plan_by_id(plan_id, public=False)
        if not plan:
            raise PurchaseReviewError("plan_unavailable")
        activation_sale_block(plan, g.current_user)
        read_review(body.get("review_token"), user_id)

        from .. import pro_trial
        trial_offer = pro_trial.offer(conn, plan, user_id, username, 'qr', coupon_code=coupon_code, now=now)
        pro_trial.verify_trial_review(body.get('review_token'), trial_offer)

        if provider == "manual_locket_pro":
            # Recheck after acquiring the write lock: a paid order may have
            # appeared after the route's precheck but before this transaction.
            duplicate_error = _lunakey_duplicate_error(provider_meta)
            if duplicate_error:
                conn.execute("ROLLBACK")
                return duplicate_error

        coupon_info = None
        quote = None
        if coupon_code:
            from .. import coupon_service
            is_valid, c_dict, q_dict, err_code, err_msg = coupon_service.validate_and_quote_coupon(
                conn, coupon_code, plan_id, user_id, now=now, read_only=True
            )
            if not is_valid:
                if body.get("review_token") is not None:
                    raise PurchaseReviewError("PURCHASE_REVIEW_CHANGED", 409)
                conn.execute("ROLLBACK")
                return jsonify({"success": False, "error": err_code, "msg": err_msg}), 400
            coupon_info = c_dict
            quote = q_dict

        amount_vnd = quote["final_vnd"] if quote else plan["price_vnd"]
        coin_amount = quote["final_coin"] if quote else plan["price_coin"]
        orig_vnd = quote["original_vnd"] if quote else plan["price_vnd"]
        orig_coin = quote["original_coin"] if quote else plan["price_coin"]
        disc_vnd = quote["discount_vnd"] if quote else 0
        disc_coin = quote["discount_coin"] if quote else 0
        coupon_id = coupon_info["id"] if coupon_info else None
        coupon_code_snapshot = coupon_info["code"] if coupon_info else None

        if review_enabled(body.get("review_token")):
            verify_review(body.get("review_token"), user_id, activation_terms(plan, "qr", platform,
                username, contact_zalo, contact_facebook, provider_uid=provider_meta["uid"] if provider_meta else None,
                quote=quote, coupon_code=coupon_code, trial=trial_offer))
        if ((plan.get("activation_provider") or "legacy_locket") != provider
                or db.resolve_plan_fulfillment(plan, platform) != mode):
            raise PurchaseReviewError("PURCHASE_REVIEW_CHANGED", 409)

        payment_code = payment_service.generate_internal_payment_code("PAY")
        transfer_code = payment_service.allocate_transfer_code(conn, now)
        qr_url = payment_service.build_vietqr_url(amount_vnd, transfer_code)
        bank_cfg = payment_service.get_bank_config()

        cursor = conn.execute(
            """INSERT INTO payment_orders
               (payment_code, transfer_code, idempotency_hash, user_id, purpose, plan_id,
                amount_vnd, coin_amount, provider, status, qr_payload, idempotency_key,
                expires_at, created_at, updated_at,
                original_price_vnd_snapshot, discount_vnd_snapshot, coupon_id, coupon_code_snapshot)
               VALUES (?, ?, ?, ?, 'plan_purchase', ?, ?, ?, 'vietqr', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                payment_code,
                transfer_code,
                idempotency_hash,
                user_id,
                plan_id,
                amount_vnd,
                coin_amount,
                qr_url,
                key_to_store,
                now + ttl,
                now,
                now,
                orig_vnd,
                disc_vnd,
                coupon_id,
                coupon_code_snapshot,
            ),
        )
        pay_id = cursor.lastrowid

        provider_snapshot = _lunakey_snapshot_args(provider_meta) if provider_meta else {
            "activation_provider_snapshot": provider,
            "provider_category_snapshot": None,
            "warranty_months_snapshot": None,
            "warranty_policy_snapshot": None,
            "provider_uid": None,
            "provider_username": None,
            "provider_profile_json": None,
        }
        act_cursor = conn.execute(
            """INSERT INTO activation_orders
               (user_id, plan_id, plan_name_snapshot, product_id_snapshot, duration_days_snapshot,
                price_vnd_snapshot, price_coin_snapshot, payment_method, payment_order_id,
                platform, locket_username, fulfillment_mode_snapshot, contact_zalo,
                contact_facebook, status, created_at, updated_at,
                original_price_vnd_snapshot, original_price_coin_snapshot,
                discount_vnd_snapshot, discount_coin_snapshot, coupon_id, coupon_code_snapshot,
                activation_provider_snapshot, provider_category_snapshot,
                warranty_months_snapshot, warranty_policy_snapshot, provider_uid,
                provider_username, provider_profile_json, request_fingerprint)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'qr', ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?, ?, ?, ?, ?, ?,
                       ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                user_id,
                plan_id,
                plan["name"],
                plan.get("product_id") or "",
                plan["duration_days"],
                amount_vnd,
                coin_amount,
                pay_id,
                platform,
                username,
                mode,
                contact_zalo,
                contact_facebook,
                now,
                now,
                orig_vnd,
                orig_coin,
                disc_vnd,
                disc_coin,
                coupon_id,
                coupon_code_snapshot,
                provider_snapshot["activation_provider_snapshot"],
                provider_snapshot["provider_category_snapshot"],
                provider_snapshot["warranty_months_snapshot"],
                provider_snapshot["warranty_policy_snapshot"],
                provider_snapshot["provider_uid"],
                provider_snapshot["provider_username"],
                provider_snapshot["provider_profile_json"],
                request_fingerprint,
            ),
        )
        act_id = act_cursor.lastrowid
        pro_trial.stamp(conn, act_id, trial_offer)
        from ..spotify_service import stamp_order
        stamp_order(conn, act_id, plan)

        if coupon_info:
            from .. import coupon_service
            coupon_service.reserve_coupon_for_payment(
                conn=conn,
                coupon_id=coupon_id,
                user_id=user_id,
                payment_order_id=pay_id,
                activation_order_id=act_id,
                original_vnd=orig_vnd,
                discount_vnd=disc_vnd,
                final_vnd=amount_vnd,
                ttl_seconds=ttl,
                idempotency_key=f"qr_res_{pay_id}",
                now=now,
            )

        conn.execute("COMMIT")
    except PurchaseReviewError as exc:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        return jsonify(success=False, error=exc.code, msg=exc.message), exc.status
    except payment_service.PaymentCodePoolExhaustedError:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        return jsonify({
            "success": False,
            "error": "payment_code_pool_exhausted",
            "msg": "Hệ thống đang quá tải mã chuyển khoản. Vui lòng thử lại sau ít phút.",
        }), 503
    except sqlite3.IntegrityError:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        if idempotency_key:
            existing = db.get_payment_order_by_idempotency(user_id, idempotency_key)
            if (existing and existing["purpose"] == "plan_purchase"
                    and existing["plan_id"] == plan_id
                    and (existing.get("coupon_code_snapshot") or "") == coupon_code):
                act_row = conn.execute("SELECT * FROM activation_orders WHERE payment_order_id = ?", (existing["id"],)).fetchone()
                if (act_row and act_row["platform"] == platform
                        and act_row["locket_username"] == username
                        and act_row["fulfillment_mode_snapshot"] == mode
                        and (act_row["contact_zalo"] or "") == (contact_zalo or "")
                        and (act_row["contact_facebook"] or "") == (contact_facebook or "")):
                    now = time.time()
                    transfer_code = existing.get("transfer_code") or existing["payment_code"]
                    qr_url = existing.get("qr_payload") or payment_service.build_vietqr_url(existing["amount_vnd"], transfer_code)
                    return jsonify({
                        "success": True,
                        "payment_id": existing["id"],
                        "payment_code": existing["payment_code"],
                        "payment_ref": existing["payment_code"],
                        "transfer_code": transfer_code,
                        "activation_order_id": act_row["id"],
                        "fulfillment_mode": mode,
                        "purpose": "plan_purchase",
                        "amount_vnd": existing["amount_vnd"],
                        "coin_amount": existing["coin_amount"],
                        "qr_url": qr_url,
                        "status": existing["status"],
                        "created_at": existing["created_at"],
                        "expires_at": existing["expires_at"],
                        "expires_in": max(0, int(existing["expires_at"] - now)),
                        "server_time": now,
                        "bank_config": payment_service.get_bank_config(),
                    })
            return jsonify({
                "success": False,
                "error": "idempotency_conflict",
                "msg": "Khóa xử lý trùng lặp nhưng nội dung yêu cầu khác nhau.",
            }), 409
        raise

    return jsonify({
        "success": True,
        "payment_id": pay_id,
        "payment_code": payment_code,
        "payment_ref": payment_code,
        "transfer_code": transfer_code,
        "activation_order_id": act_id,
        "fulfillment_mode": mode,
        "purpose": "plan_purchase",
        "amount_vnd": amount_vnd,
        "coin_amount": coin_amount,
        "qr_url": qr_url,
        "status": "pending",
        "created_at": now,
        "expires_at": now + ttl,
        "expires_in": ttl,
        "server_time": now,
        "bank_config": bank_cfg,
    })


@bp.route("/api/payments/<payment_code>", methods=["GET"])
@access_required
def get_payment_status(payment_code):
    """Check status of a payment order."""
    pay = db.get_payment_order_by_code(payment_code)
    if pay and pay.get("service_type") in ("spotify", "netflix"):
        return jsonify(success=False, error="wrong_service"), 400
    if not pay:
        return jsonify({"success": False, "error": "not_found", "msg": "Không tìm thấy giao dịch."}), 404
    if pay["user_id"] != g.current_user["id"] and not _is_request_admin():
        return jsonify({"success": False, "error": "forbidden", "msg": "Bạn không có quyền xem giao dịch này."}), 403

    now = time.time()
    if pay["status"] == "pending" and pay["expires_at"] < now:
        expire_result, expire_error = db.reject_payment_order_tx(pay["id"], status="expired")
        refreshed_pay = db.get_payment_order_by_id(pay["id"])
        if refreshed_pay:
            pay = refreshed_pay
        if expire_result != "ok" and pay["status"] == "pending":
            current_app.logger.warning(
                "Unable to expire payment %s during status lookup: %s",
                pay["id"],
                expire_error,
            )
            return jsonify({
                "success": False,
                "error": "payment_status_update_failed",
                "msg": "Chưa thể cập nhật trạng thái giao dịch. Vui lòng thử lại.",
            }), 503

    act_info = None
    if pay["purpose"] == "plan_purchase":
        conn = db.get_conn()
        act_row = conn.execute("SELECT * FROM activation_orders WHERE payment_order_id = ?", (pay["id"],)).fetchone()
        if act_row:
            act_info = dict(act_row)

    transfer_code = pay.get("transfer_code") or pay["payment_code"]
    qr_url = pay.get("qr_payload") or payment_service.build_vietqr_url(pay["amount_vnd"], transfer_code)
    bank_cfg = payment_service.get_bank_config()

    pay_data = {
        **pay,
        "payment_ref": pay["payment_code"],
        "transfer_code": transfer_code,
        "qr_url": qr_url,
        "server_time": now,
        "expires_in": max(0, int(pay["expires_at"] - now)),
        "bank_config": bank_cfg,
    }

    return jsonify({
        "success": True,
        "payment": pay_data,
        "activation_order": act_info,
        "server_time": now,
    })


@bp.route("/api/payments/<payment_code>/cancel", methods=["POST"])
@access_required
def cancel_payment(payment_code):
    """Cancel the current user's unpaid QR and release coupon quota atomically."""
    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403

    pay = db.get_payment_order_by_code(payment_code)
    if pay and pay.get("service_type") in ("spotify", "netflix"):
        return jsonify(success=False, error="wrong_service"), 400
    if not pay:
        return jsonify({"success": False, "error": "not_found", "msg": "Không tìm thấy giao dịch."}), 404
    if pay["user_id"] != g.current_user["id"]:
        return jsonify({"success": False, "error": "forbidden", "msg": "Bạn không có quyền hủy giao dịch này."}), 403

    if pay["status"] in ("cancelled", "expired"):
        return jsonify({"success": True, "payment": pay, "msg": "Giao dịch đã được đóng trước đó."})
    if pay["status"] == "paid":
        return jsonify({"success": False, "error": "already_paid", "msg": "Giao dịch đã được thanh toán, không thể hủy."}), 409
    if pay["status"] != "pending":
        return jsonify({"success": False, "error": "invalid_status", "msg": "Giao dịch đang được đối soát và không thể tự hủy."}), 409

    status, result = db.reject_payment_order_tx(pay["id"], status="cancelled")
    if status != "ok":
        return jsonify({"success": False, "error": "cancel_failed", "msg": str(result)}), 409
    return jsonify({"success": True, "payment": result, "msg": "Đã hủy mã QR và hoàn lại lượt mã giảm giá."})


@bp.route("/api/payments/<payment_code>/renew", methods=["POST"])
@access_required
def renew_payment(payment_code):
    """Renew an expired or cancelled payment order by issuing fresh transfer code and QR."""
    from ..checkout_review import PurchaseReviewError
    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403

    user_id = g.current_user["id"]
    if not _check_renew_rate_limit(user_id):
        return jsonify({"success": False, "error": "rate_limited", "msg": "Bạn đang thao tác quá nhanh. Vui lòng thử lại sau 1 phút."}), 429

    pay = db.get_payment_order_by_code(payment_code)
    if pay and pay.get("service_type") in ("spotify", "netflix"):
        return jsonify(success=False, error="wrong_service"), 400
    if not pay:
        return jsonify({"success": False, "error": "not_found", "msg": "Không tìm thấy giao dịch."}), 404
    if pay["user_id"] != user_id and not _is_request_admin():
        return jsonify({"success": False, "error": "forbidden", "msg": "Bạn không có quyền thao tác trên đơn này."}), 403

    def _renew_success_response(payment, message="Đã tạo mã thanh toán mới thành công."):
        response_now = time.time()
        transfer = payment.get("transfer_code") or payment["payment_code"]
        qr_url = payment.get("qr_payload") or payment_service.build_vietqr_url(
            payment["amount_vnd"], transfer
        )
        activation = db.get_activation_order_by_payment_code(payment["payment_code"])
        enriched = {
            **payment,
            "payment_ref": payment["payment_code"],
            "transfer_code": transfer,
            "qr_url": qr_url,
            "server_time": response_now,
            "expires_in": max(0, int(payment["expires_at"] - response_now)),
            "bank_config": payment_service.get_bank_config(),
        }
        return jsonify({
            "success": True,
            "payment": enriched,
            "payment_id": payment["id"],
            "payment_code": payment["payment_code"],
            "payment_ref": payment["payment_code"],
            "transfer_code": transfer,
            "amount_vnd": payment["amount_vnd"],
            "amount_coin": payment["coin_amount"],
            "coin_amount": payment["coin_amount"],
            "qr_url": qr_url,
            "status": payment["status"],
            "created_at": payment["created_at"],
            "expires_at": payment["expires_at"],
            "expires_in": enriched["expires_in"],
            "server_time": response_now,
            "bank_config": enriched["bank_config"],
            "activation_order": activation,
            "msg": message,
        })

    existing_renewal_row = db.get_conn().execute(
        "SELECT id FROM payment_orders WHERE renewed_from_payment_id = ?",
        (pay["id"],),
    ).fetchone()
    if existing_renewal_row:
        existing_renewal = db.get_payment_order_by_id(existing_renewal_row["id"])
        return _renew_success_response(
            existing_renewal,
            "Mã thanh toán này đã được tạo lại trước đó.",
        )

    now = time.time()
    if pay["status"] == "paid":
        return jsonify({"success": False, "error": "cannot_renew_paid", "msg": "Giao dịch đã thanh toán thành công, không thể tạo lại mã."}), 400
    if pay["status"] in ("underpaid", "review_needed"):
        return jsonify({"success": False, "error": "invalid_status_for_renew", "msg": f"Giao dịch ở trạng thái '{pay['status']}' không thể tự động tạo lại mã."}), 400

    # A still-active payment is returned as-is. An overdue pending payment is
    # transitioned and renewed later in the same write transaction so its
    # coupon reservation is never temporarily released to another customer.
    if pay["status"] == "pending":
        if pay["expires_at"] >= now:
            return _renew_success_response(pay, "Mã thanh toán hiện tại vẫn còn hiệu lực.")

    if pay["status"] not in ("pending", "expired", "cancelled"):
        return jsonify({"success": False, "error": "invalid_status_for_renew", "msg": f"Không thể tạo lại mã cho giao dịch ở trạng thái '{pay['status']}'."}), 400

    conn = db.get_conn()
    ttl = payment_service.get_payment_config()["ttl"]
    try:
        conn.execute("BEGIN IMMEDIATE")
        fresh = conn.execute(
            "SELECT * FROM payment_orders WHERE id = ?", (pay["id"],)
        ).fetchone()
        if not fresh or (fresh["user_id"] != user_id and not _is_request_admin()):
            conn.execute("ROLLBACK")
            return jsonify({"success": False, "error": "not_found", "msg": "Không tìm thấy giao dịch."}), 404
        owner_user_id = fresh["user_id"]

        already_renewed = conn.execute(
            "SELECT id FROM payment_orders WHERE renewed_from_payment_id = ?",
            (pay["id"],),
        ).fetchone()
        if already_renewed:
            conn.execute("ROLLBACK")
            replacement = db.get_payment_order_by_id(already_renewed["id"])
            return _renew_success_response(
                replacement,
                "Mã thanh toán này đã được tạo lại trước đó.",
            )

        if fresh["status"] == "paid":
            conn.execute("ROLLBACK")
            return jsonify({"success": False, "error": "cannot_renew_paid", "msg": "Giao dịch vừa được xác nhận thành công, không thể tạo lại mã."}), 409
        if fresh["status"] == "pending" and fresh["expires_at"] >= now:
            conn.execute("ROLLBACK")
            current_payment = db.get_payment_order_by_id(fresh["id"])
            return _renew_success_response(current_payment, "Mã thanh toán hiện tại vẫn còn hiệu lực.")
        if fresh["status"] not in ("pending", "expired", "cancelled"):
            conn.execute("ROLLBACK")
            return jsonify({"success": False, "error": "invalid_status_for_renew", "msg": f"Không thể tạo lại mã cho giao dịch ở trạng thái '{fresh['status']}'."}), 400

        if db.payment_module_retired(conn, dict(fresh)):
            conn.execute("ROLLBACK")
            return jsonify(success=False, error="module_retired", msg="Module has been retired from new sales."), 409

        trial_order = conn.execute('SELECT * FROM activation_orders WHERE payment_order_id=?', (fresh['id'],)).fetchone()
        if trial_order and trial_order['is_pro_trial']:
            from .. import pro_trial
            pro_trial.ensure_eligible(conn, owner_user_id, trial_order['locket_username'], now=now, exclude_order=trial_order['id'])

        # Replays above retain their historical response. Issuing a NEW QR for
        # a retired provider would accept money that its disabled worker cannot
        # fulfill. Check the snapshot and current sale switch under this lock.
        old_activation = conn.execute("""SELECT o.activation_provider_snapshot,p.is_active
            FROM activation_orders o LEFT JOIN plans p ON p.id=o.plan_id
            WHERE o.payment_order_id=? ORDER BY o.id DESC LIMIT 1""", (fresh["id"],)).fetchone()
        if old_activation and old_activation["activation_provider_snapshot"] == "lunakey":
            from .. import lunakey_service
            from ..providers import lunakey
            if (not old_activation["is_active"] or not lunakey.is_enabled()
                    or lunakey_service.is_provider_paused()):
                conn.execute("ROLLBACK")
                return jsonify({"success": False, "error": "provider_disabled",
                    "msg": "Gói kích hoạt cũ đã ngừng bán. Vui lòng chọn gói Locket mới."}), 503

        if fresh["status"] == "pending":
            conn.execute(
                "UPDATE payment_orders SET status = 'expired', updated_at = ? WHERE id = ?",
                (now, fresh["id"]),
            )

        redemption = conn.execute(
            "SELECT * FROM coupon_redemptions WHERE payment_order_id = ? ORDER BY id DESC LIMIT 1",
            (fresh["id"],),
        ).fetchone()
        if fresh["coupon_id"] is not None:
            if not redemption or redemption["status"] == "redeemed":
                conn.execute("ROLLBACK")
                return jsonify({
                    "success": False,
                    "error": "coupon_reservation_unavailable",
                    "msg": "Lượt giữ chỗ của mã giảm giá không còn hợp lệ.",
                }), 409
            # An expired reservation can still say reserved after another
            # checkout reused its slot. Recheck quota for every renewal.
            if redemption["status"] in ("reserved", "released"):
                from .. import coupon_service
                coupon_service.sweep_expired_reservations(conn, now)
                coupon = conn.execute(
                    "SELECT usage_limit_total, usage_limit_per_user FROM coupons WHERE id = ?",
                    (fresh["coupon_id"],),
                ).fetchone()
                if not coupon:
                    conn.execute("ROLLBACK")
                    return jsonify({"success": False, "error": "coupon_not_found", "msg": "Mã giảm giá không còn tồn tại."}), 409
                total_in_use = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM coupon_redemptions "
                    "WHERE coupon_id = ? AND id != ? AND status IN ('reserved', 'redeemed')",
                    (fresh["coupon_id"], redemption["id"]),
                ).fetchone()["cnt"]
                user_in_use = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM coupon_redemptions "
                    "WHERE coupon_id = ? AND user_id = ? AND id != ? "
                    "AND status IN ('reserved', 'redeemed')",
                    (fresh["coupon_id"], owner_user_id, redemption["id"]),
                ).fetchone()["cnt"]
                if (coupon["usage_limit_total"] is not None
                        and total_in_use >= coupon["usage_limit_total"]):
                    conn.execute("ROLLBACK")
                    return jsonify({"success": False, "error": "coupon_exhausted", "msg": "Mã giảm giá đã hết lượt sử dụng; không thể tạo lại QR với giá cũ."}), 409
                if (coupon["usage_limit_per_user"] is not None
                        and user_in_use >= coupon["usage_limit_per_user"]):
                    conn.execute("ROLLBACK")
                    return jsonify({"success": False, "error": "user_limit_reached", "msg": "Bạn đã dùng hết lượt của mã giảm giá; không thể tạo lại QR."}), 409

        new_payment_code = payment_service.generate_internal_payment_code("PAY")
        old_transfer_code = fresh["transfer_code"] or fresh["payment_code"]
        new_transfer_code = payment_service.allocate_transfer_code(conn, now, exclude_code=old_transfer_code)
        new_qr_url = payment_service.build_vietqr_url(fresh["amount_vnd"], new_transfer_code)
        bank_cfg = payment_service.get_bank_config()

        cursor = conn.execute(
            """INSERT INTO payment_orders
               (payment_code, transfer_code, idempotency_hash, user_id, purpose, plan_id,
                amount_vnd, coin_amount, provider, status, qr_payload, idempotency_key,
                expires_at, created_at, updated_at,
                original_price_vnd_snapshot, discount_vnd_snapshot, coupon_id, coupon_code_snapshot,
                renewed_from_payment_id)
               VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'vietqr', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                new_payment_code,
                new_transfer_code,
                owner_user_id,
                fresh["purpose"],
                fresh["plan_id"],
                fresh["amount_vnd"],
                fresh["coin_amount"],
                new_qr_url,
                f"renew_{fresh['id']}_{secrets.token_hex(6)}",
                now + ttl,
                now,
                now,
                fresh["original_price_vnd_snapshot"] or fresh["amount_vnd"],
                fresh["discount_vnd_snapshot"] or 0,
                fresh["coupon_id"],
                fresh["coupon_code_snapshot"],
                fresh["id"],
            ),
        )
        new_pay_id = cursor.lastrowid

        # Transfer existing coupon redemption to new payment order
        if redemption:
            conn.execute(
                """UPDATE coupon_redemptions
                   SET payment_order_id = ?, status = 'reserved', expires_at = ?, released_at = NULL
                   WHERE id = ?""",
                (new_pay_id, now + ttl, redemption["id"]),
            )

        act_info = None
        if fresh["purpose"] == "plan_purchase":
            act = conn.execute(
                "SELECT * FROM activation_orders WHERE payment_order_id = ? ORDER BY id DESC LIMIT 1",
                (fresh["id"],),
            ).fetchone()
            if not act:
                conn.execute("ROLLBACK")
                return jsonify({"success": False, "error": "activation_order_missing", "msg": "Đơn kích hoạt liên kết không còn tồn tại."}), 409
            conn.execute(
                "UPDATE activation_orders SET payment_order_id = ?, status = 'awaiting_payment', updated_at = ? WHERE id = ?",
                (new_pay_id, now, act["id"]),
            )
            act_row = conn.execute("SELECT * FROM activation_orders WHERE id = ?", (act["id"],)).fetchone()
            act_info = dict(act_row) if act_row else None

        conn.execute("COMMIT")
        new_pay = db.get_payment_order_by_id(new_pay_id)
        new_pay["payment_ref"] = new_payment_code
        new_pay["transfer_code"] = new_transfer_code
        new_pay["qr_url"] = new_qr_url
        new_pay["server_time"] = now
        new_pay["expires_in"] = ttl
        new_pay["bank_config"] = bank_cfg

        return _renew_success_response(new_pay)
    except PurchaseReviewError as exc:
        if conn.in_transaction:
            conn.execute('ROLLBACK')
        return jsonify(success=False, error=exc.code, msg=exc.message), exc.status
    except payment_service.PaymentCodePoolExhaustedError:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        return jsonify({
            "success": False,
            "error": "payment_code_pool_exhausted",
            "msg": "Hệ thống đang quá tải mã chuyển khoản. Vui lòng thử lại sau ít phút.",
        }), 503
    except Exception as e:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        return jsonify({"success": False, "error": "renew_failed", "msg": f"Không thể tạo lại mã: {e}"}), 500


# ---- Direct Coin Purchase Endpoints ----

@bp.after_request
def coupon_validation_no_store(response):
    if request.endpoint == bp.name + '.coupon_validate':
        response.headers['Cache-Control'] = 'no-store'
    return response


@bp.route("/api/coupons/validate", methods=["POST"])
@access_required
def coupon_validate():
    """Read-only coupon quotation for one activation plan or key product."""
    if not validate_csrf():
        return jsonify({
            "success": False,
            "error": "invalid_csrf_token",
            "msg": "Phiên làm việc đã hết hạn hoặc CSRF token không hợp lệ. Vui lòng tải lại trang.",
        }), 403

    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400

    body = request.json or {}
    raw_code = str(body.get("code") or "").strip()
    plan_id = body.get("plan_id")
    product_code = body.get("product_code")

    if not raw_code:
        return jsonify({"success": False, "valid": False, "error": "code_required", "msg": "Vui lòng nhập mã giảm giá."}), 400
    if 'product_code' in body:
        from ..netflix.catalog import valid_plan_code
        if 'plan_id' in body or not valid_plan_code(product_code):
            return jsonify(success=False, valid=False, error='invalid_target', msg='Vui lòng chọn một sản phẩm hợp lệ.'), 400
        from ..netflix import service, storage
        block = service.creation_block(dict(g.current_user))
        if block:
            return jsonify(success=False, valid=False, error=block[0], msg='Sản phẩm tạm thời không thể mua.'), 503
        if not any(p['plan_code'] == product_code for p in storage.list_products(sellable_only=True)):
            return jsonify(success=False, valid=False, error='plan_unavailable', msg='Sản phẩm hiện không khả dụng.'), 400
    elif not plan_id:
        return jsonify({"success": False, "valid": False, "error": "plan_id_required", "msg": "Vui lòng chọn gói dịch vụ."}), 400

    user_id = g.current_user["id"]
    from .. import coupon_service
    conn = db.get_conn()
    is_valid, coupon, quote, err_code, err_msg = coupon_service.validate_and_quote_coupon(
        conn, raw_code, plan_id, user_id, read_only=True, product_code=product_code
    )

    if not is_valid:
        return jsonify({
            "success": False,
            "valid": False,
            "error": err_code,
            "msg": err_msg,
        }), 400

    return jsonify({
        "success": True,
        "valid": True,
        "coupon_id": coupon['id'],
        "ends_at": coupon['ends_at'],
        "show_on_catalog": bool(coupon['show_on_catalog']),
        "code": coupon["code"],
        "normalized_code": coupon["normalized_code"],
        "coupon_name": coupon["name"],
        "discount_type": coupon["discount_type"],
        "discount_value": coupon["discount_value"],
        "original_vnd": quote["original_vnd"],
        "original_coin": quote["original_coin"],
        "discount_vnd": quote["discount_vnd"],
        "discount_coin": quote["discount_coin"],
        "final_vnd": quote["final_vnd"],
        "final_coin": quote["final_coin"],
        "quote": quote,
        "message": "Áp dụng mã giảm giá thành công.",
    })


@bp.route("/api/orders/coin", methods=["POST"])
@access_required
def purchase_plan_coin():
    """Purchase and activate a plan using existing coin balance."""
    if not request.is_json or not isinstance(request.json, dict):
        return jsonify({"success": False, "error": "invalid_payload", "msg": "Dữ liệu yêu cầu không hợp lệ."}), 400
    body = request.json or {}
    plan_id = body.get("plan_id")
    platform = (body.get("platform") or "").strip().lower()
    username = (body.get("username") or body.get("target_username") or "").strip()

    if not plan_id:
        return jsonify({"success": False, "error": "plan_id_required", "msg": "Vui lòng chọn gói dịch vụ."}), 400

    # Load the plan even when it is inactive: an idempotent replay of an order
    # that was already created must still be answered.
    plan = db.get_plan_by_id(plan_id, public=False)
    if not plan:
        return jsonify({"success": False, "error": "plan_not_found", "msg": "Không tìm thấy gói dịch vụ."}), 400

    if platform == "all":
        platform = "ios" if plan["supported_platforms"] in ("all", "ios") else "android"

    user_id = g.current_user["id"]
    provider = plan.get("activation_provider") or "legacy_locket"

    client_idem = str(body.get("idempotency_key") or "").strip()
    if len(client_idem) > 200:
        return jsonify({
            "success": False,
            "error": "invalid_idempotency_key",
            "msg": "Khóa chống trùng giao dịch không hợp lệ.",
        }), 400
    coupon_code = str(body.get("coupon_code") or "").strip()
    request_fingerprint = _request_fingerprint(
        plan_id, platform, provider, username,
        str(body.get("contact_zalo") or ""), str(body.get("contact_facebook") or ""), coupon_code,
    )

    # Idempotent replay is resolved BEFORE any new-order-only condition (plan
    # active, provider readiness/pause, lookup token, gold precheck). The stored
    # order is returned for the same owner + plan + platform + coupon + request
    # fingerprint; anything else is a conflict.
    tx_status = None
    tx_res = None
    if client_idem:
        from .. import coupon_service
        normalized_request_coupon = None
        coupon_format_ok = True
        if coupon_code:
            try:
                normalized_request_coupon = coupon_service.normalize_code(coupon_code)
            except ValueError:
                coupon_format_ok = False
        if coupon_format_ok:
            conn = db.get_conn()
            existing_tx = conn.execute(
                "SELECT * FROM wallet_transactions WHERE idempotency_key = ?",
                (client_idem,),
            ).fetchone()
            if existing_tx is not None:
                existing_order = None
                if existing_tx["reference_type"] == "activation_order" and existing_tx["reference_id"]:
                    existing_order = conn.execute(
                        "SELECT * FROM activation_orders WHERE id = ?",
                        (existing_tx["reference_id"],),
                    ).fetchone()
                if (existing_order is not None
                        and existing_order["user_id"] == user_id
                        and existing_order["plan_id"] == plan_id
                        and existing_order["platform"] == platform
                        and (existing_order["coupon_code_snapshot"] or "") == (normalized_request_coupon or "")
                        and _fingerprint_matches(existing_order, _request_fingerprint(
                            plan_id, platform, existing_order["activation_provider_snapshot"] or "legacy_locket", username,
                            str(body.get("contact_zalo") or ""), str(body.get("contact_facebook") or ""), coupon_code))):
                    tx_status, tx_res = "idempotent", {
                        "order": dict(existing_order),
                        "remaining_balance": existing_tx["balance_after"],
                    }
                else:
                    return jsonify({
                        "success": False,
                        "error": "idempotency_conflict",
                        "msg": "Khóa giao dịch đã được dùng cho một yêu cầu khác.",
                    }), 409

    mode = None
    contact_zalo = None
    contact_facebook = None
    provider_meta = None
    if tx_status is None:
        # New order only: enforce availability and provider state now.
        if plan.get("service_type") == "spotify":
            return jsonify(success=False, error="wrong_service", msg="Use the Spotify API for this plan."), 400
        if db.is_retired_plan(plan):
            return jsonify(success=False, error="module_retired", msg="Module has been retired from new sales."), 409
        if not plan["is_active"]:
            return jsonify({"success": False, "error": "Gói dịch vụ không khả dụng", "msg": "Gói dịch vụ không khả dụng hoặc đã bị ẩn."}), 400
        if plan.get("inventory_status") == "out_of_stock":
            return jsonify({"success": False, "error": "out_of_stock", "msg": "Gói dịch vụ tạm hết hàng."}), 400
        if plan["supported_platforms"] != "all" and plan["supported_platforms"] != platform:
            return jsonify({"success": False, "error": "Gói dịch vụ không hỗ trợ nền tảng", "msg": f"Gói này chỉ hỗ trợ {plan['supported_platforms']}."}), 400
        if platform not in ("ios", "android"):
            return jsonify({"success": False, "error": "invalid_platform", "msg": "Vui lòng chọn nền tảng hợp lệ (ios hoặc android)."}), 400

        if provider == "lunakey":
            provider_meta, provider_error = _resolve_lunakey_purchase(plan, body, user_id)
            if provider_error:
                return provider_error
            mode = "auto_activation"
            username = provider_meta["username"]
        else:
            mode, username, contact_zalo, contact_facebook, fulfillment_error = (
                _validate_fulfillment_payload(plan, platform, body)
            )
            if fulfillment_error:
                return fulfillment_error
            if provider in ("manual_locket", "manual_locket_pro"):
                provider_meta, provider_error = _resolve_lunakey_purchase(plan, body, user_id)
                if provider_error:
                    return provider_error
                username = provider_meta["username"]

    if tx_status is None:
        if provider not in ("lunakey", "manual_locket", "manual_locket_pro") and plan.get("service_type") != "spotify":
            gold_block = _gold_block_error(username)
            if gold_block is not None:
                code, msg = gold_block
                return jsonify({"success": False, "error": code, "msg": msg}), 409
        elif provider in ("lunakey", "manual_locket", "manual_locket_pro"):
            dup_error = _lunakey_duplicate_error(provider_meta)
            if dup_error:
                return dup_error

        idempotency_key = client_idem or f"coin_order_{user_id}_{plan_id}_{secrets.token_hex(12)}"
        snapshot = _lunakey_snapshot_args(provider_meta) if provider_meta else {}
        tx_status, tx_res = db.purchase_plan_with_coin_atomic(
        user_id=user_id,
        plan_id=plan_id,
        platform=platform,
        fulfillment_mode=mode,
        locket_username=username,
        contact_zalo=contact_zalo,
        contact_facebook=contact_facebook,
        idempotency_key=idempotency_key,
        coupon_code=coupon_code if coupon_code else None,
        provider=provider,
        provider_category=snapshot.get("provider_category_snapshot"),
        warranty_months=snapshot.get("warranty_months_snapshot"),
        warranty_policy=snapshot.get("warranty_policy_snapshot"),
        provider_uid=snapshot.get("provider_uid"),
        provider_username=snapshot.get("provider_username"),
        provider_profile_json=snapshot.get("provider_profile_json"),
        request_fingerprint=request_fingerprint,
        validated_service_type=plan.get('service_type', 'locket'),
        review_token=body.get("review_token"),
    )

    if tx_status == "review_error":
        return jsonify(success=False, error=tx_res["error"], msg=tx_res["msg"]), tx_res["status"]

    if tx_status == "coupon_error":
        return jsonify({
            "success": False,
            "error": tx_res["error"],
            "msg": tx_res["msg"],
        }), 400

    if tx_status == "insufficient_balance":
        return jsonify({
            "success": False,
            "error": "insufficient_coins",
            **tx_res,
            "msg": "Số dư Coin không đủ.",
        }), 400
    if tx_status == "gold_blocked":
        return jsonify({
            "success": False,
            "error": tx_res.get("error", "already_registered"),
            "msg": tx_res.get("msg", "Tài khoản đã có Gold."),
            "blocked": True,
        }), 409
    if tx_status == "idempotency_conflict":
        return jsonify({
            "success": False,
            "error": "idempotency_conflict",
            "msg": "Khóa giao dịch đã được dùng cho một yêu cầu khác.",
        }), 409
    if tx_status == "error":
        return jsonify({
            "success": False,
            "error": "transaction_error",
            "msg": f"Lỗi giao dịch ví: {tx_res}",
        }), 500

    order = tx_res["order"]
    act_id = order["id"]
    if not mode:
        mode = order.get("fulfillment_mode_snapshot") or "auto_activation"
    disp_status, disp_res = payment_service.dispatch_paid_activation_order(
        act_id, app=current_app._get_current_object()
    )
    dispatched = disp_res.get("order", {}) if disp_status == "queue_error" else disp_res
    if isinstance(dispatched, dict):
        order.update(dispatched)
    client_id = order.get("queue_client_id")
    status = order.get("status")

    # Only the transaction that created and charged the order may announce it.
    # Idempotent client retries reuse the response without sending duplicates.
    if tx_status == "ok":
        try:
            from ..notifications import notify_paid_order

            notify_paid_order(act_id)
        except Exception as exc:
            current_app.logger.warning(
                "Unable to schedule Telegram order notification (%s)",
                type(exc).__name__,
            )

    messages = {
        "auto_activation": (
            "Thanh toán thành công! Đơn đã được đưa vào hàng đợi kích hoạt."
            if client_id else
            "Thanh toán thành công! Hàng đợi đang bận; đơn sẽ được xử lý khi có lượt."
        ),
        "manual_contact": "Thanh toán thành công! Thông tin liên hệ đã được gửi tới Admin.",
        "apk_download": "Thanh toán thành công! Bạn có thể tải file APK ngay bây giờ.",
    }
    return jsonify({
        "success": True,
        "activation_order_id": act_id,
        "order": order,
        "client_id": client_id,
        "status": status,
        "fulfillment_mode": mode,
        "idempotent": tx_status == "idempotent",
        "msg": messages.get(mode, "Giao dịch đã được ghi nhận."),
        "remaining_balance": tx_res["remaining_balance"],
    })


# ---- User Activation Orders Endpoints ----

@bp.route("/api/orders/history", methods=["GET"])
@access_required
def list_user_order_history():
    """One owned customer history with global ordering and pagination."""
    from .. import order_history
    service = request.args.get("service", "all")
    try:
        limit = int(request.args.get("limit", 20))
        offset = int(request.args.get("offset", 0))
        if limit <= 0 or offset < 0:
            raise ValueError("INVALID_PAGINATION")
        data = order_history.list_owned_history(g.current_user["id"], service=service,
                                               limit=min(limit, 100), offset=offset)
    except ValueError:
        return jsonify(success=False, error_code="INVALID_HISTORY_QUERY"), 400
    return jsonify(success=True, **data)


@bp.route("/api/orders", methods=["GET"])
@access_required
def list_user_orders():
    """List current user's activation orders."""
    user_id = g.current_user["id"]
    limit = request.args.get("limit", 20)
    offset = request.args.get("offset", 0)
    data = db.list_activation_orders_by_user(user_id, limit=limit, offset=offset)
    from .. import lunakey_service
    safe_items = []
    for item in data.get("items", []):
        if item.get("contact_zalo"):
            item["contact_zalo"] = db.mask_zalo(item["contact_zalo"])
        if not item.get("locket_username"):
            item["locket_username"] = ""
        job = None
        if (item.get("activation_provider_snapshot") or "legacy_locket") == "lunakey":
            job = db.get_provider_job_by_order(item["id"])
        safe_items.append(lunakey_service.redact_order_for_customer(item, job))
    data["items"] = safe_items
    return jsonify({"success": True, **data})


@bp.route("/api/orders/<int:order_id>", methods=["GET"])
@access_required
def get_user_order(order_id):
    """Get details of an activation order."""
    user_id = g.current_user["id"]
    order = db.get_activation_order_by_id(order_id, user_id=user_id)
    if not order or order.get("service_type_snapshot") == "spotify":
        return jsonify({"success": False, "error": "not_found", "msg": "Không tìm thấy đơn kích hoạt."}), 404
    if order.get("contact_zalo"):
        order["contact_zalo"] = db.mask_zalo(order["contact_zalo"])
    if not order.get("locket_username"):
        order["locket_username"] = ""
    provider = order.get("activation_provider_snapshot") or "legacy_locket"
    from .. import lunakey_service
    job = db.get_provider_job_by_order(order_id) if provider == "lunakey" else None
    safe_order = lunakey_service.redact_order_for_customer(order, job)
    queue_info = None
    if provider != "lunakey" and order.get("queue_client_id"):
        qm = current_app.queue_manager
        queue_info = qm.get_status(order["queue_client_id"], user_id=user_id)
    return jsonify({"success": True, "order": safe_order, "queue": queue_info})


# ---- Platform & DNS Configuration Endpoint ----

@bp.route("/api/platform-config", methods=["GET"])
def platform_config():
    """Public-safe platform, DNS, and file availability configuration."""
    dns_info = site_settings.get_public_dns_config()
    ext_url = _external_apk_url()
    local_apk = os.path.exists(_apk_path())
    apk_exists = bool(ext_url) or local_apk
    apk_delivery = "external" if ext_url else ("local" if local_apk else "unavailable")
    mobileconfig_exists = os.path.exists(_mobileconfig_path())
    bank_cfg = payment_service.get_bank_config()
    payload = {
        "success": True,
        "dns": dns_info,
        "supported_platforms": ["ios", "android"],
        "apk_available": apk_exists,
        "apk_delivery": apk_delivery,
        "mobileconfig_available": mobileconfig_exists,
        "bank_configured": bank_cfg["is_configured"],
    }
    apk_version = os.getenv("ANDROID_APK_VERSION")
    if apk_version:
        payload["apk_version"] = apk_version.strip()
    apk_sha256 = os.getenv("ANDROID_APK_SHA256")
    if apk_sha256:
        payload["apk_sha256"] = apk_sha256.strip()
    return jsonify(payload)


@bp.get('/api/coupons/offers')
@access_required
def coupon_offers():
    from ..catalog_coupons import offers
    response = jsonify(success=True, offers=offers(db.get_conn(), g.current_user))
    response.headers['Cache-Control'] = 'no-store'
    return response
