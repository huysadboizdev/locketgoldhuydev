"""Read-only purchase previews and purpose-scoped, stateless checkout consent.

Terms builders perform no I/O. Creation calls verify_review under its existing
write transaction, after replay/pricing and before any commercial mutation.
"""
import hashlib
import hmac
import json
import os
import time

from flask import Blueprint, current_app, g, jsonify, request
from itsdangerous import BadData, SignatureExpired, URLSafeTimedSerializer

from . import coupon_service, db, site_settings
from .token_auth import access_required
from .user_auth import validate_csrf


bp = Blueprint("checkout_review", __name__)
REVIEW_SALT = "purchase-review-v1"
REVIEW_TTL = 180


class PurchaseReviewError(Exception):
    def __init__(self, code, status=400, message=None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.message = message or {
            "PURCHASE_REVIEW_REQUIRED": "Vui lòng xem lại thông tin đơn trước khi thanh toán.",
            "PURCHASE_REVIEW_INVALID": "Thông tin xác nhận không hợp lệ. Vui lòng xem lại đơn.",
            "PURCHASE_REVIEW_EXPIRED": "Xác nhận đã hết hạn. Vui lòng xem lại đơn.",
            "PURCHASE_REVIEW_CHANGED": "Thông tin đơn đã thay đổi. Vui lòng kiểm tra và xác nhận lại.",
        }.get(code, code)


def review_required():
    return (os.getenv("PURCHASE_REVIEW_REQUIRED", "0") or "").strip().lower() in ("1", "true", "yes", "on")


def review_enabled(token):
    return token is not None or review_required()


def _serializer():
    return URLSafeTimedSerializer(current_app.secret_key, salt=REVIEW_SALT)


def _digest(terms):
    # Availability is informational; another free claim must not invalidate a
    # still-free offer. Price, day and free/paid classification stay signed.
    if terms.get('review', {}).get('trial'):
        trial = {k:v for k,v in terms['review']['trial'].items() if k != 'free_remaining'}
        terms = {**terms, 'review': {**terms['review'], 'trial': trial}}
    return hashlib.sha256(json.dumps(terms, sort_keys=True, ensure_ascii=False,
        separators=(",", ":")).encode("utf-8")).hexdigest()


def read_review(token, user_id):
    """Validate ownership and expiry after replay, without trusting any terms."""
    if token is None:
        if review_required():
            raise PurchaseReviewError("PURCHASE_REVIEW_REQUIRED")
        return
    if not isinstance(token, str) or not token or len(token) > 4096:
        raise PurchaseReviewError("PURCHASE_REVIEW_INVALID")
    try:
        payload = _serializer().loads(token, max_age=REVIEW_TTL)
    except SignatureExpired:
        raise PurchaseReviewError("PURCHASE_REVIEW_EXPIRED", 409) from None
    except BadData:
        raise PurchaseReviewError("PURCHASE_REVIEW_INVALID") from None
    if (not isinstance(payload, dict) or payload.get("purpose") != REVIEW_SALT
            or payload.get("user_id") != user_id or not isinstance(payload.get("digest"), str)):
        raise PurchaseReviewError("PURCHASE_REVIEW_INVALID")
    return payload


def verify_review(token, user_id, terms):
    """Verify even when staged enforcement is off, if a token was supplied."""
    payload = read_review(token, user_id)
    if payload is None:
        return
    if not hmac.compare_digest(payload["digest"], _digest(terms)):
        raise PurchaseReviewError("PURCHASE_REVIEW_CHANGED", 409)


def _price_fields(price, quote, coupon_code):
    return {"original_vnd": quote["original_vnd"] if quote else price,
        "discount_vnd": quote["discount_vnd"] if quote else 0,
        "total_vnd": quote["final_vnd"] if quote else price,
        "total_coin": quote["final_coin"] if quote else price // 1000,
        "coupon_code": coupon_service.normalize_code(coupon_code) if coupon_code else None}


def activation_terms(plan, method, platform, username, contact_zalo=None,
                     contact_facebook=None, *, provider_uid=None, quote=None, coupon_code=None, trial=None):
    """Canonical commercial snapshot, with private identity/policy in the digest."""
    mode = db.resolve_plan_fulfillment(plan, platform)
    notices = []
    if mode == "manual_contact":
        notices.append("Sau khi thanh toán, Admin liên hệ qua Zalo hoặc Facebook để xử lý đơn.")
    elif mode == "auto_activation":
        notices.append("Sau khi thanh toán, đơn được đưa vào hàng đợi kích hoạt.")
    else:
        notices.append("Sau khi thanh toán, bạn tải APK và cài đặt theo hướng dẫn của gói.")
    if plan.get("warranty_policy"):
        months = plan.get("warranty_months")
        policy = plan["warranty_policy"]
        if policy == "shop_calendar_months":
            notices.append(f"Bảo hành {months} tháng theo lịch, tính từ lúc kích hoạt thành công." if months
                           else "Gói chưa cấu hình thời hạn bảo hành.")
        else:
            notices.append((f"Bảo hành {months} tháng: " if months else "Chính sách bảo hành: ") + policy)
    else:
        notices.append("Gói chưa công bố chính sách bảo hành.")
    if plan.get("requires_dns_profile"):
        notices.append("Bạn cần cài cấu hình DNS theo hướng dẫn để sử dụng gói.")
    if plan.get("activation_provider") != "manual_locket_pro" and not plan.get("allow_existing_gold"):
        notices.append("Gói chỉ áp dụng cho tài khoản đủ điều kiện, chưa có Gold.")
    features = plan.get("features") or []
    review = {"source": "activation", "method": method, "product": "locket", "name": plan["name"],
        "duration": {"value": plan["duration_days"], "unit": "days"}, "fulfillment": mode,
        "recipient": {"label": "Tài khoản Locket", "value": username}, "platform": platform,
        "contact": {"zalo": contact_zalo or None, "facebook": contact_facebook or None},
        "features": [f for f in features if isinstance(f, str)], "notices": notices,
        **_price_fields(plan["price_vnd"], quote, coupon_code)}
    if trial is not None:
        from .pro_trial import RULE
        review['trial'] = {k:trial[k] for k in ('is_free','day','free_remaining')}
        notices[0] = ('Sau khi xác nhận nhận miễn phí, Admin liên hệ qua Zalo hoặc Facebook để xử lý đơn.'
                      if trial['is_free'] else notices[0])
        notices.extend([RULE, 'Mỗi ngày có 2 suất miễn phí, làm mới lúc 00:00 giờ Việt Nam.'])
        if trial['is_free']:
            review.update(total_vnd=0,total_coin=0,discount_vnd=5000)
        else:
            notices.append('Hôm nay đã đủ 2 suất miễn phí. Lượt dùng thử này có giá 5.000đ.')
    return {"review": review, "policy": {"plan_id": plan["id"], "product_id": plan.get("product_id"),
        "provider": plan.get("activation_provider") or "legacy_locket", "provider_category": plan.get("provider_category"),
        "recipient_uid": str(provider_uid).strip() if provider_uid else None,
        "description": plan.get("short_description") or "", "allow_existing_gold": bool(plan.get("allow_existing_gold")),
        "warranty_months": plan.get("warranty_months"), "warranty_policy": plan.get("warranty_policy")}}


def key_terms(product, user, method, *, quote=None, coupon_code=None):
    product = dict(product)
    kind = product["product_type"]
    days = product.get("duration_days")
    review = {"source": "keyshop", "method": method, "product": kind, "name": product["display_name"],
        "duration": {"value": days if days is not None else product["months"],
                     "unit": "days" if days is not None else "months"},
        "fulfillment": "key_delivery", "recipient": {"label": "Tài khoản website", "value": user["username"]},
        "platform": None, "contact": {"zalo": None, "facebook": None}, "features": [],
        "notices": ["Key được giao trong chi tiết đơn hàng sau khi thanh toán và xử lý thành công.",
            "Bạn tự nhập key tại https://dichvuchat.com/?tab=" + kind + ".",
            "Gói chưa công bố chính sách bảo hành."],
        **_price_fields(int(product["retail_price_vnd"]), quote, coupon_code)}
    return {"review": review, "policy": {"plan": product["plan_code"], "provider": "netflix_keyshop"}}


def activation_sale_block(plan, user):
    """Local sale policy only; safe to run while holding the checkout write lock."""
    if db.is_retired_plan(plan):
        raise PurchaseReviewError("module_retired", 409)
    settings = site_settings.get_maintenance()
    if settings.get("enabled") and not (settings.get("allow_admin", True) and user.get("role") == "admin"):
        raise PurchaseReviewError("MAINTENANCE", 503, settings.get("message"))
    if not plan.get("is_active"):
        raise PurchaseReviewError("plan_unavailable")
    if plan.get("inventory_status") == "out_of_stock":
        raise PurchaseReviewError("out_of_stock")
    from . import lunakey_service
    error = lunakey_service.purchase_readiness_error(plan)
    if error:
        code, status, message = error
        raise PurchaseReviewError(code, status, message)


def _activation_preview(conn, body, user):
    # Lazy import keeps the shared transaction helpers independent of route imports.
    from .public.routes import _resolve_lunakey_purchase, _validate_fulfillment_payload, _lunakey_duplicate_error
    pid, platform = body.get("plan_id"), body.get("platform")
    if type(pid) is not int or pid < 1:
        raise PurchaseReviewError("invalid_plan_id")
    if platform not in ("ios", "android"):
        raise PurchaseReviewError("invalid_platform")
    plan = db.get_plan_by_id(pid, public=False)
    if not plan:
        raise PurchaseReviewError("plan_not_found")
    activation_sale_block(plan, user)
    mode, username, zalo, facebook, error = _validate_fulfillment_payload(plan, platform, body)
    if error:
        return None, error
    provider = plan.get("activation_provider")
    meta = None
    trial = None
    if provider in ("lunakey", "manual_locket", "manual_locket_pro"):
        meta, error = _resolve_lunakey_purchase(plan, body, user["id"], read_only=True)
        if error:
            return None, error
        username = meta["username"]
        from . import pro_trial
        trial = pro_trial.offer(conn, plan, user['id'], username, body['method'], coupon_code=body.get('coupon_code'))
        error = _lunakey_duplicate_error(meta)
        if error:
            return None, error
    else:
        # Legacy eligibility is local here: preview must never invoke a live Gold
        # lookup. Creation retains its live precheck before entering a transaction.
        in_flight, _ = db.has_in_flight_order_for_locket_username(username)
        if in_flight:
            raise PurchaseReviewError("duplicate_in_progress", 409)
    quote = None
    code = body.get("coupon_code")
    if code:
        valid, _, quote, err, msg = coupon_service.validate_and_quote_coupon(conn, code, pid, user["id"], read_only=True)
        if not valid:
            raise PurchaseReviewError(err, message=msg)
    return activation_terms(plan, body["method"], platform, username, zalo, facebook,
        provider_uid=meta["uid"] if meta else None, quote=quote, coupon_code=code, trial=trial), None


@bp.after_request
def no_store(response):
    response.headers["Cache-Control"] = "no-store"
    return response


@bp.post("/api/checkout/review")
@access_required
def create_review():
    if not validate_csrf():
        return jsonify(success=False, error="invalid_csrf_token"), 403
    body = request.get_json(silent=True)
    if (not isinstance(body, dict) or body.get("source") not in ("activation", "keyshop")
            or body.get("method") not in ("coin", "qr")):
        return jsonify(success=False, error="invalid_payload"), 400
    conn, user = db.get_conn(), g.current_user
    try:
        if body["source"] == "activation":
            terms, error = _activation_preview(conn, body, user)
            if error:
                return error
        else:
            from .netflix import service, storage
            from .netflix.catalog import valid_plan_code
            block = service.creation_block(user)
            if block:
                raise PurchaseReviewError(block[0].upper(), 503)
            if not valid_plan_code(body.get("plan")):
                raise PurchaseReviewError("invalid_plan")
            product = storage.get_product(body["plan"])
            if (not product or not product["is_enabled"] or not product["provider_available"]
                    or product["provider_stock"] < 1 or product["retail_price_vnd"] < 1000):
                raise PurchaseReviewError("OUT_OF_STOCK", 409)
            quote = None
            code = body.get('coupon_code')
            if code:
                valid, _, quote, error, msg = coupon_service.validate_and_quote_coupon(conn,code,None,user['id'],read_only=True,product_code=body['plan'])
                if not valid:
                    raise PurchaseReviewError(error,message=msg)
            terms = key_terms(product, user, body["method"],quote=quote,coupon_code=code)
        now = int(time.time())
        token = _serializer().dumps({"purpose": REVIEW_SALT, "user_id": user["id"], "digest": _digest(terms)})
        wallet = conn.execute("SELECT balance_coin FROM wallets WHERE user_id=?", (user["id"],)).fetchone()
        balance = wallet["balance_coin"] if wallet else 0
        review = terms["review"]
        return jsonify(success=True, review={**review, "review_token": token, "expires_at": now + REVIEW_TTL,
            "server_time": now, "balance_coin": balance,
            "balance_after_coin": balance - review["total_coin"] if body["method"] == "coin" else None})
    except PurchaseReviewError as exc:
        return jsonify(success=False, error=exc.code, msg=exc.message), exc.status
    except (TypeError, ValueError):
        return jsonify(success=False, error="invalid_payload"), 400
