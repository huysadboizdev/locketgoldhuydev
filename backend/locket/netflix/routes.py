"""Customer-facing Netflix catalog, checkout and order routes."""

from flask import g, jsonify, request

from .. import db, payment_service
from ..token_auth import access_required
from ..user_auth import validate_csrf
from ..checkout_review import PurchaseReviewError
from . import bp
from . import service, storage


def fail(code, status=400, data=None):
    result = {"success": False, "error_code": code, "message": code.replace("_", " ")}
    if data is not None:
        result["data"] = data
    return jsonify(result), status


@bp.before_request
def protect_mutations():
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and not validate_csrf():
        return fail("INVALID_CSRF_TOKEN", 403)


@bp.get("/products")
def products():
    storage.recover_paid_payments()
    storage.expire_pending_payments()
    return jsonify(success=True, data={"products": service.public_products(), "currency": "VND",
                                       "enabled": service.is_ready()})


def checkout(method):
    try:
        body = request.get_json(silent=True)
        plan, idem = service.validate_checkout(body)
        status, payload = storage.checkout(
            g.current_user["id"], plan, method, idem,
            before_create=lambda: service.creation_block(g.current_user),
            review_token=body.get("review_token"), coupon_code=body.get("coupon_code"),
        )
        if status in ("maintenance", "service_disabled"):
            return fail(status.upper(), 503, payload)
        if status == "insufficient_balance":
            return fail("INSUFFICIENT_COIN_BALANCE", 402, payload)
        if status == "product_unavailable":
            return fail("OUT_OF_STOCK", 409)
        if status == "idempotency_conflict":
            return fail("IDEMPOTENCY_CONFLICT", 409)
        if status != "ok" and status != "idempotent":
            return fail(status.upper(), 400)
        order = payload["order"]
        body = {"success": True, "order": service.order_for_customer(order),
                "idempotent": status == "idempotent", "remaining_balance": payload.get("balance_coin")}
        if payload.get("payment"):
            payment = payload["payment"]
            body["payment"] = {"payment_id": payment["id"], "payment_code": payment["payment_code"],
                "transfer_code": payment["transfer_code"], "amount_vnd": payment["amount_vnd"],
                "qr_url": payment["qr_payload"], "status": payment["status"], "expires_at": payment["expires_at"]}
        return jsonify(body), 200 if status == "idempotent" else 201
    except PurchaseReviewError as exc:
        return fail(exc.code, exc.status)
    except service.ShopError as exc:
        return fail(exc.code, exc.status, exc.data)
    except payment_service.PaymentCodePoolExhaustedError:
        return fail("PAYMENT_CODE_POOL_EXHAUSTED", 503)
    except (TypeError, KeyError, ValueError):
        return fail("INVALID_CHECKOUT", 400)


@bp.post("/orders/coin")
@access_required
def buy_with_coin():
    return checkout("coin")


@bp.post("/payments")
@access_required
def create_payment():
    return checkout("qr")


@bp.get("/orders")
@access_required
def orders():
    product_type = request.args.get("product_type")
    if product_type is not None and product_type not in ("netflix", "locket"):
        return fail("INVALID_PRODUCT_TYPE", 400)
    try:
        limit = min(100, max(1, int(request.args.get("limit", 20))))
        offset = max(0, int(request.args.get("offset", 0)))
    except ValueError:
        limit, offset = 20, 0
    data = storage.list_orders(user_id=g.current_user["id"], product_type=product_type, limit=limit, offset=offset)
    return jsonify(success=True, items=[service.order_for_customer(o) for o in data["items"]],
                   total=data["total"], limit=limit, offset=offset)


@bp.get("/orders/<int:order_id>")
@access_required
def order_detail(order_id):
    order = storage.get_order(order_id, user_id=g.current_user["id"])
    if not order:
        return fail("NOT_FOUND", 404)
    try:
        return jsonify(success=True, order=service.order_for_customer(order, include_key=True))
    except service.ShopError as exc:
        return fail(exc.code, exc.status)


@bp.get("/payments/<ref>")
@access_required
def payment_status(ref):
    payment = db.get_payment_order_by_code(ref)
    if not payment or payment.get("service_type") != "netflix" or payment["user_id"] != g.current_user["id"]:
        return fail("NOT_FOUND", 404)
    storage.recover_paid_payments()
    storage.expire_pending_payments()
    payment = db.get_payment_order_by_id(payment["id"])
    order = storage.get_order_by_payment_lineage(payment["id"], g.current_user["id"])
    if not order:
        return fail("NOT_FOUND", 404)
    return jsonify(success=True, payment={k: payment.get(k) for k in ("id","payment_code","transfer_code","status","amount_vnd","expires_at","paid_at")},
                   order=service.order_for_customer(order))


@bp.post("/payments/<ref>/cancel")
@access_required
def cancel_payment(ref):
    payment = db.get_payment_order_by_code(ref)
    if not payment or payment.get("service_type") != "netflix" or payment["user_id"] != g.current_user["id"]:
        return fail("NOT_FOUND", 404)
    if payment["status"] == "pending":
        status, _ = payment_service.reject_payment(payment["id"])
        if status != "ok":
            return fail("PAYMENT_ALREADY_CHANGED", 409)
    elif payment["status"] not in ("expired", "cancelled"):
        return fail("PAYMENT_ALREADY_CHANGED", 409)
    storage.cancel_payment(payment["id"])
    return jsonify(success=True)


@bp.post("/payments/<ref>/renew")
@access_required
def renew_payment(ref):
    payment = db.get_payment_order_by_code(ref)
    if not payment or payment.get("service_type") != "netflix" or payment["user_id"] != g.current_user["id"]:
        return fail("NOT_FOUND", 404)
    order = storage.get_order_by_payment_lineage(payment["id"], g.current_user["id"])
    if not order:
        return fail("NOT_FOUND", 404)
    try:
        status, renewed = db.renew_payment_order_tx(
            payment["id"], g.current_user["id"],
            expires_in=payment_service.get_payment_ttl_seconds(),
            before_create=lambda: service.creation_block(g.current_user),
        )
    except payment_service.PaymentCodePoolExhaustedError:
        return fail("PAYMENT_CODE_POOL_EXHAUSTED", 503)
    if status in ("maintenance", "service_disabled"):
        return fail(status.upper(), 503, renewed)
    if status != "ok":
        return fail(str(status).upper(), 409)
    safe = {"payment_id": renewed["id"], "payment_code": renewed["payment_code"],
        "transfer_code": renewed["transfer_code"], "amount_vnd": renewed["amount_vnd"],
        "qr_url": renewed["qr_payload"], "status": renewed["status"], "expires_at": renewed["expires_at"]}
    order = storage.get_order_by_payment_lineage(renewed["id"], g.current_user["id"])
    return jsonify(success=True, payment=safe, order=service.order_for_customer(order))
