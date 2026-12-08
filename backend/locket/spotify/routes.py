"""Service-fenced Spotify routes; no Locket API handlers are called here."""
import time
from flask import Blueprint, current_app, g, jsonify, request
from .. import db, payment_service
from ..token_auth import access_required
from ..user_auth import validate_csrf
from . import service

bp = Blueprint('spotify', __name__, url_prefix='/api/spotify')


def error(code, status=400):
    return jsonify(success=False, error=code, msg={
        'spotify_account_required': 'Vui lòng nhập link hồ sơ hoặc UID Spotify.',
        'wrong_service': 'Gói dịch vụ không thuộc Spotify.',
        'invalid_contact_zalo': 'Số điện thoại Zalo không hợp lệ.',
        'invalid_contact_facebook': 'Link Facebook không hợp lệ.',
    }.get(code, str(code))), status


@bp.before_request
def protect_mutations():
    if request.method == 'POST' and not validate_csrf():
        return error('invalid_csrf_token', 403)


@bp.get('/plans')
def plans():
    return jsonify(success=True, plans=[p for p in db.list_active_plans() if p.get('service_type') == 'spotify'])


def purchase_input():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise ValueError('invalid_payload')
    if type(body.get('plan_id')) is not int or body['plan_id'] <= 0:
        raise ValueError('invalid_plan_id')
    plan = db.get_plan_by_id(body.get('plan_id'), public=False)
    if not plan or plan.get('service_type') != 'spotify':
        raise ValueError('wrong_service')
    return plan, service.validate_payload(body)


@bp.post('/orders/coin')
@access_required
def coin():
    try:
        plan, payload = purchase_input()
        replay = service.coin_replay(g.current_user['id'], plan['id'], payload)
    except ValueError as exc:
        return error(str(exc), 409 if str(exc) == 'idempotency_conflict' else 400)
    if replay:
        status, result = 'idempotent', replay
    else:
        if db.is_retired_plan(plan):
            return error('module_retired', 409)
        status, result = db.purchase_plan_with_coin_atomic(user_id=g.current_user['id'], plan_id=plan['id'],
        platform='ios' if plan['supported_platforms'] != 'android' else 'android',
        fulfillment_mode='manual_contact', spotify_uid=payload['spotify_uid'],
        contact_zalo=payload['contact_zalo'], contact_facebook=payload['contact_facebook'],
        idempotency_key=payload['idempotency_key'], coupon_code=payload['coupon_code'] or None,
        validated_service_type='spotify')
    if status not in ('ok', 'idempotent'):
        code = result.get('error', status) if isinstance(result, dict) else str(result)
        return error(code, 409 if status == 'idempotency_conflict' else 400)
    order = result['order']
    if status == 'ok':
        try:
            from ..notifications import notify_paid_order
            notify_paid_order(order['id'])
        except Exception:
            current_app.logger.warning('Unable to schedule Spotify paid-order notification')
    return jsonify(success=True, activation_order_id=order['id'], order=service.customer_order(order),
        status=order['status'], fulfillment_mode='manual_contact', client_id=None,
        remaining_balance=result['remaining_balance'], idempotent=status == 'idempotent')


@bp.post('/payments')
@access_required
def payments():
    try:
        plan, payload = purchase_input()
        payment, order = service.create_qr(g.current_user['id'], plan['id'], payload)
        return jsonify(service.qr_view(payment, order))
    except ValueError as exc:
        return error(str(exc), 409 if str(exc) == 'idempotency_conflict' else 400)
    except payment_service.PaymentCodePoolExhaustedError:
        return error('payment_code_pool_exhausted', 503)


@bp.get('/orders')
@access_required
def orders():
    data = db.list_activation_orders_by_user(g.current_user['id'], request.args.get('limit', 20),
        request.args.get('offset', 0), service_type='spotify')
    data['items'] = [service.customer_order(o) for o in data['items']]
    return jsonify(success=True, **data)


@bp.get('/orders/<int:order_id>')
@access_required
def order_detail(order_id):
    order = db.get_activation_order_by_id(order_id, user_id=g.current_user['id'])
    if not order or order['service_type_snapshot'] != 'spotify':
        return error('not_found', 404)
    return jsonify(success=True, order=service.customer_order(order))


def owned_payment(ref):
    payment = db.get_payment_order_by_code(ref)
    if not payment or payment['user_id'] != g.current_user['id'] or payment.get('service_type') != 'spotify':
        raise ValueError('not_found')
    order = db.get_conn().execute('''WITH RECURSIVE lineage(id) AS (
        SELECT ? UNION SELECT p.id FROM payment_orders p JOIN lineage l ON p.renewed_from_payment_id=l.id
        WHERE p.user_id=? AND p.service_type='spotify')
        SELECT o.* FROM activation_orders o JOIN lineage l ON o.payment_order_id=l.id''',
        (payment['id'], g.current_user['id'])).fetchone()
    if not order or order['service_type_snapshot'] != 'spotify':
        raise ValueError('not_found')
    return payment, dict(order)


@bp.get('/payments/<ref>')
@access_required
def payment_status(ref):
    try:
        payment, order = owned_payment(ref)
    except ValueError:
        return error('not_found', 404)
    if payment['status'] == 'pending' and payment['expires_at'] < time.time():
        db.reject_payment_order_tx(payment['id'], status='expired')
        payment, order = owned_payment(ref)
    # Explicit payment projection avoids exposing account-owner details.
    safe = {k: payment.get(k) for k in ('id', 'payment_code', 'transfer_code', 'status', 'amount_vnd',
        'coin_amount', 'expires_at', 'paid_at', 'created_at', 'purpose')}
    return jsonify(success=True, payment=safe, activation_order=service.customer_order(order))


@bp.post('/payments/<ref>/cancel')
@access_required
def cancel(ref):
    try:
        payment, _ = owned_payment(ref)
    except ValueError:
        return error('not_found', 404)
    if payment['status'] in ('cancelled', 'expired'):
        return jsonify(success=True)
    status, result = payment_service.reject_payment(payment['id'])
    return jsonify(success=True) if status == 'ok' else error(str(result), 409)


@bp.post('/payments/<ref>/renew')
@access_required
def renew(ref):
    try:
        payment, order = owned_payment(ref)
    except ValueError:
        return error('not_found', 404)
    try:
        status, result = db.renew_payment_order_tx(payment['id'], g.current_user['id'],
            expires_in=payment_service.get_payment_ttl_seconds())
    except payment_service.PaymentCodePoolExhaustedError:
        return error('payment_code_pool_exhausted', 503)
    if status != 'ok':
        return error(str(result), 409)
    return jsonify(service.qr_view(result, order))
