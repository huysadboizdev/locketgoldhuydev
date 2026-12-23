"""Netflix shop business rules and customer-safe projections."""

import os
import re

from . import client, storage
from .catalog import valid_plan_code

_IDEMPOTENCY = re.compile(r"^[A-Za-z0-9_-]{8,100}$")


class ShopError(Exception):
    def __init__(self, code, status=400, data=None):
        super().__init__(code)
        self.code, self.status, self.data = code, status, data


def flag(name, default="0"):
    return (os.getenv(name, default) or "").strip().lower() in ("1", "true", "yes", "on")


def fernet():
    key = (os.getenv("NETFLIX_KEY_ENCRYPTION_KEY") or "").strip()
    if not key:
        raise ShopError("encryption_not_configured", 503)
    try:
        from cryptography.fernet import Fernet
        return Fernet(key.encode("ascii"))
    except (ImportError, ValueError, UnicodeEncodeError) as exc:
        raise ShopError("encryption_not_configured", 503) from exc


def is_ready(*, require_worker=True):
    if not flag("NETFLIX_ENABLED") or not client.credentials_configured():
        return False
    try:
        fernet()
    except ShopError:
        return False
    state = storage.provider_state()
    if state.get("paused"):
        return False
    return not require_worker or flag("NETFLIX_WORKER_ENABLED")


def creation_block(user):
    """Return a new-sale restriction; called after replay under the write lock."""
    from .. import site_settings

    settings = site_settings.get_maintenance()
    bypass = settings.get("allow_admin", True) and user.get("role") == "admin"
    if settings.get("enabled") and not bypass:
        return "maintenance", {
            "message": settings.get("message") or "Hệ thống đang bảo trì.",
            "end_at": settings.get("end_at") or None,
        }
    if not is_ready():
        return "service_disabled", None
    return None


def public_products():
    products = storage.list_products(sellable_only=True) if is_ready() else []
    return [{"plan": p["plan_code"], "product": p["product_type"],
             "name": p["display_name"], "months": p["months"], "duration_days": p["duration_days"], "price": p["retail_price_vnd"],
             "stock": p["provider_stock"], "available": bool(p["provider_available"] and p["provider_stock"] > 0)}
            for p in products]


def validate_checkout(body):
    if not isinstance(body, dict):
        raise ShopError("invalid_payload")
    plan = body.get("plan")
    if not valid_plan_code(plan) or (plan not in storage.PLANS and not storage.get_product(plan)):
        raise ShopError("invalid_plan")
    key = body.get("idempotency_key") or body.get("request_id")
    if not isinstance(key, str) or not _IDEMPOTENCY.fullmatch(key):
        raise ShopError("invalid_idempotency_key")
    return plan, key


def order_for_customer(order, *, include_key=False):
    result = {key: order.get(key) for key in (
        "id", "order_code", "plan_code", "plan_name_snapshot", "months_snapshot", "unit_price_vnd",
        "amount_vnd", "coin_amount", "payment_method", "payment_order_id", "status", "provider_trans_id",
        "error_code", "error_message", "created_at", "updated_at", "completed_at",
        "product_type", "duration_days_snapshot", "funding_source", "referral_redemption_id",
        "original_price_vnd_snapshot", "discount_vnd_snapshot", "coupon_id", "coupon_code_snapshot")}
    result["product_type"] = order.get("product_type") or "netflix"
    result["activation_url"] = "https://dichvuchat.com/?tab=" + result["product_type"]
    if order.get("payment_method") == "qr" and order.get("payment_order_id"):
        from .. import db
        payment = db.get_payment_order_by_id(order.get("settled_payment_order_id") or order["payment_order_id"])
        if payment:
            result["payment"] = {"payment_id": payment["id"], "payment_code": payment["payment_code"],
                "transfer_code": payment["transfer_code"], "amount_vnd": payment["amount_vnd"],
                "qr_url": payment["qr_payload"], "status": payment["status"], "expires_at": payment["expires_at"]}
    if include_key and result["status"] == "completed":
        ciphertext = storage.get_ciphertext(order["id"])
        if ciphertext:
            try:
                from cryptography.fernet import InvalidToken
            except ImportError as exc:
                raise ShopError("key_decryption_failed", 503) from exc
            try:
                result["key"] = fernet().decrypt(ciphertext.encode("ascii")).decode("utf-8")
            except (InvalidToken, UnicodeDecodeError) as exc:
                raise ShopError("key_decryption_failed", 503) from exc
    return result


def order_for_admin(order):
    job = storage.get_job_for_order(order['id'])
    safe = {key: order.get(key) for key in ('id','order_code','user_id','username','email','plan_code',
        'plan_name_snapshot','amount_vnd','coin_amount','payment_method','payment_order_id','settled_payment_order_id','status',
        'provider_request_id','provider_trans_id','error_code','error_message','created_at','updated_at','completed_at',
        'product_type','duration_days_snapshot','funding_source','referral_redemption_id')}
    safe['provider_job'] = {key: job.get(key) for key in ('status','attempt_count','next_attempt_at','last_error_code','last_error_message')} if job else None
    safe['payment_review'] = storage.payment_review(order)
    return safe


def encrypt_key(value):
    if not isinstance(value, str) or not value.strip():
        raise ShopError("invalid_provider_key", 502)
    return fernet().encrypt(value.strip().encode("utf-8")).decode("ascii")


def admin_status():
    state = storage.provider_state()
    try:
        fernet()
        encryption_ready = True
    except ShopError:
        encryption_ready = False
    return {"enabled": flag("NETFLIX_ENABLED"), "worker_enabled": flag("NETFLIX_WORKER_ENABLED"),
            "configured": client.credentials_configured(), "encryption_configured": encryption_ready,
            "paused": bool(state.get("paused")), "pause_reason": state.get("pause_reason")}
