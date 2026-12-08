"""Spotify checkout, customer projection and legacy-data migration."""
import hashlib
import json
import re
import secrets
import time
from urllib.parse import urlparse, urlunparse

from .. import db, payment_service, coupon_service
from ..spotify_service import normalize_account

DEFAULT_DESCRIPTION = 'Nâng cấp Spotify Premium, không cần mật khẩu. Xử lý trong 30 phút–1 giờ.'


def duration_fields(value, unit):
    if type(value) is not int or value <= 0 or value > 36500 or unit not in ('day', 'month', 'year'):
        raise ValueError('Thời hạn Spotify phải là số nguyên dương theo ngày, tháng hoặc năm.')
    days = value * {'day': 1, 'month': 30, 'year': 365}[unit]
    if days > 36500:
        raise ValueError('Thời hạn Spotify quá lớn.')
    return value, unit, days


def migrate(conn):
    db._add_columns_if_missing(conn, 'activation_orders', {'spotify_uid': 'TEXT'})
    db._add_columns_if_missing(conn, 'plans', {'duration_value': 'INTEGER', 'duration_unit': 'TEXT'})
    db._add_columns_if_missing(conn, 'payment_orders', {'service_type': "TEXT NOT NULL DEFAULT 'locket'"})
    conn.execute("""WITH RECURSIVE spotify_payments(id) AS (
        SELECT payment_order_id FROM activation_orders WHERE service_type_snapshot='spotify' AND payment_order_id IS NOT NULL
        UNION SELECT p.renewed_from_payment_id FROM payment_orders p JOIN spotify_payments sp ON p.id=sp.id WHERE p.renewed_from_payment_id IS NOT NULL
        ) UPDATE payment_orders SET service_type='spotify' WHERE id IN (SELECT id FROM spotify_payments)""")
    conn.execute("""UPDATE activation_orders SET spotify_uid=locket_username, locket_username=''
        WHERE service_type_snapshot='spotify' AND (spotify_uid IS NULL OR spotify_uid='')
          AND locket_username IS NOT NULL AND locket_username!=''""")
    # Only map missing duration metadata once. Never change paid-order snapshots/prices.
    for row in conn.execute("SELECT * FROM plans WHERE service_type='spotify' AND duration_unit IS NULL").fetchall():
        match = re.search(r'(\d+)\s*(tháng|thang|months?|năm|nam|years?|ngày|ngay|days?)\b', row['name'], re.I)
        value, unit = row['duration_days'], 'day'
        if match:
            count = int(match[1])
            token = match[2].lower()
            selected = 'month' if token.startswith(('th', 'month')) else 'year' if token.startswith(('năm', 'nam', 'year')) else 'day'
            expected_days = count * {'day': 1, 'month': 30, 'year': 365}[selected]
            if row['duration_days'] in (30, expected_days):
                value, unit = count, selected
        conn.execute('UPDATE plans SET duration_value=?, duration_unit=?, duration_days=? WHERE id=?',
            (value, unit, value * {'day': 1, 'month': 30, 'year': 365}[unit], row['id']))
    conn.execute("""UPDATE plans SET short_description=? WHERE service_type='spotify'
        AND (TRIM(COALESCE(short_description,''))='' OR short_description=?)""",
        (DEFAULT_DESCRIPTION, 'Gói Locket Gold chính hãng kèm bảo hành.'))


def validate_payload(body):
    raw = body.get('spotify_uid')
    if not raw:
        raise ValueError('spotify_account_required')
    uid = normalize_account(raw)
    zalo = str(body.get('contact_zalo') or '').strip()
    zalo = re.sub(r'[\s.()\-]', '', zalo)
    if zalo and not re.fullmatch(r'\+?\d{9,15}', zalo):
        raise ValueError('invalid_contact_zalo')
    facebook = str(body.get('contact_facebook') or '').strip()
    if facebook:
        url = urlparse(facebook)
        if (url.scheme != 'https' or url.hostname not in ('facebook.com', 'www.facebook.com', 'm.facebook.com')
                or url.username or url.password or url.port or url.path in ('', '/')):
            raise ValueError('invalid_contact_facebook')
        facebook = urlunparse(('https', url.hostname, url.path, '', url.query, ''))
    key = body.get('idempotency_key') or secrets.token_hex(20)
    if not isinstance(key, str) or not key.strip() or len(key) > 200:
        raise ValueError('invalid_idempotency_key')
    coupon = coupon_service.normalize_code(str(body.get('coupon_code') or '')) if body.get('coupon_code') else ''
    return dict(spotify_uid=uid, contact_zalo=zalo, contact_facebook=facebook,
        idempotency_key=key.strip(), coupon_code=coupon)


def customer_order(order):
    if not order:
        return None
    # Explicit projection: never expose Locket/provider credentials or internal costs.
    fields = ('id', 'user_id', 'plan_id', 'plan_name_snapshot', 'duration_days_snapshot',
        'price_vnd_snapshot', 'price_coin_snapshot', 'payment_method', 'payment_order_id',
        'status', 'created_at', 'updated_at', 'spotify_uid', 'contact_zalo', 'contact_facebook',
        'paid_at', 'auto_complete_at', 'completion_source', 'admin_note', 'service_type_snapshot',
        'fulfillment_mode_snapshot', 'coupon_code_snapshot')
    result = {key: order.get(key) for key in fields}
    if result.get('contact_zalo'):
        result['contact_zalo'] = db.mask_zalo(result['contact_zalo'])
    return result


def fingerprint(plan_id, payload):
    return hashlib.sha256(json.dumps({'plan_id': plan_id, **{k: v for k, v in payload.items()
        if k != 'idempotency_key'}}, sort_keys=True).encode()).hexdigest()


def create_qr(user_id, plan_id, payload):
    """All monetary writes and coupon reservations occur in one transaction."""
    conn = db.get_conn()
    now = time.time()
    signature = fingerprint(plan_id, payload)
    key = payload['idempotency_key']
    try:
        conn.execute('BEGIN IMMEDIATE')
        existing = db.get_payment_order_by_idempotency(user_id, key)
        if existing:
            order = conn.execute('SELECT * FROM activation_orders WHERE payment_order_id=?', (existing['id'],)).fetchone()
            if not order or order['service_type_snapshot'] != 'spotify' or existing['idempotency_hash'] != signature:
                raise ValueError('idempotency_conflict')
            conn.execute('COMMIT')
            return existing, dict(order)
        plan = db.get_plan_by_id(plan_id, public=False)
        if not plan or plan.get('service_type') != 'spotify':
            raise ValueError('wrong_service')
        if db.is_retired_plan(plan):
            raise ValueError('module_retired')
        if not plan['is_active'] or plan['inventory_status'] == 'out_of_stock':
            raise ValueError('plan_unavailable')
        quote, coupon = None, None
        if payload['coupon_code']:
            valid, coupon, quote, code, _ = coupon_service.validate_and_quote_coupon(
                conn, payload['coupon_code'], plan_id, user_id, now=now)
            if not valid:
                raise ValueError(code)
        amount = quote['final_vnd'] if quote else plan['price_vnd']
        code = payment_service.generate_internal_payment_code('SPOTIFY')
        transfer = payment_service.allocate_transfer_code(conn, now)
        ttl = payment_service.get_payment_ttl_seconds()
        qr = payment_service.build_vietqr_url(amount, transfer)
        payment_id = db.create_payment_order(code, user_id, 'plan_purchase', amount,
            plan_id=plan_id, qr_payload=qr, transfer_code=transfer, idempotency_key=key,
            idempotency_hash=signature, expires_in=ttl)
        conn.execute("UPDATE payment_orders SET service_type='spotify' WHERE id=?", (payment_id,))
        order_id = db.create_activation_order(user_id, plan_id, payment_method='qr',
            platform='ios' if plan['supported_platforms'] != 'android' else 'android',
            payment_order_id=payment_id, spotify_uid=payload['spotify_uid'],
            contact_zalo=payload['contact_zalo'], contact_facebook=payload['contact_facebook'])
        if coupon:
            conn.execute('''UPDATE payment_orders SET original_price_vnd_snapshot=?,discount_vnd_snapshot=?,coupon_id=?,coupon_code_snapshot=? WHERE id=?''',
                (quote['original_vnd'], quote['discount_vnd'], coupon['id'], coupon['code'], payment_id))
            conn.execute('''UPDATE activation_orders SET price_vnd_snapshot=?,price_coin_snapshot=?, original_price_vnd_snapshot=?,original_price_coin_snapshot=?,discount_vnd_snapshot=?,discount_coin_snapshot=?,coupon_id=?,coupon_code_snapshot=? WHERE id=?''',
                (amount, quote['final_coin'], quote['original_vnd'], quote['original_coin'], quote['discount_vnd'], quote['discount_coin'], coupon['id'], coupon['code'], order_id))
            coupon_service.reserve_coupon_for_payment(conn=conn, coupon_id=coupon['id'], user_id=user_id,
                payment_order_id=payment_id, activation_order_id=order_id, original_vnd=quote['original_vnd'],
                discount_vnd=quote['discount_vnd'], final_vnd=amount, ttl_seconds=ttl,
                idempotency_key=f'qr_res_{payment_id}', now=now)
        payment = db.get_payment_order_by_id(payment_id)
        order = db.get_activation_order_by_id(order_id)
        conn.execute('COMMIT')
        return payment, order
    except Exception:
        if conn.in_transaction:
            conn.execute('ROLLBACK')
        raise


def qr_view(payment, order):
    return dict(success=True, payment_id=payment['id'], payment_code=payment['payment_code'],
        payment_ref=payment['payment_code'], transfer_code=payment.get('transfer_code'),
        activation_order_id=order['id'], amount_vnd=payment['amount_vnd'], coin_amount=payment['coin_amount'],
        qr_url=payment['qr_payload'], status=payment['status'], expires_at=payment['expires_at'],
        server_time=time.time(), bank_config=payment_service.get_bank_config(),
        purpose='plan_purchase', fulfillment_mode='manual_contact')


def coin_replay(user_id, plan_id, payload):
    """Replay committed purchases even if the shop subsequently hides the plan."""
    conn = db.get_conn()
    tx = conn.execute('SELECT * FROM wallet_transactions WHERE idempotency_key=?', (payload['idempotency_key'],)).fetchone()
    if not tx:
        return None
    order = db.get_activation_order_by_id(tx['reference_id']) if tx['reference_type'] == 'activation_order' else None
    if (not order or order['user_id'] != user_id or order['plan_id'] != plan_id
            or order['service_type_snapshot'] != 'spotify' or order['spotify_uid'] != payload['spotify_uid']
            or (order['contact_zalo'] or '') != payload['contact_zalo']
            or (order['contact_facebook'] or '') != payload['contact_facebook']
            or (order['coupon_code_snapshot'] or '') != payload['coupon_code']):
        raise ValueError('idempotency_conflict')
    return {'order': order, 'remaining_balance': tx['balance_after']}
