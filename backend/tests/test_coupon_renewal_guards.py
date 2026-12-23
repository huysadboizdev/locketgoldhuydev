"""Coupon renewal and delayed bank receipts use isolated, offline databases."""
import time
from unittest.mock import patch

import pytest

from netflix_test_support import shop
from test_locket_pro import public as register_public


def prepare(shop, **limits):
    register_public(shop)
    from locket.public.routes import reset_renew_rate_limits
    reset_renew_rate_limits()
    plan = shop.db.create_plan(name='Coupon Pro', slug='coupon-pro', duration_days=30,
        price_vnd=30000, activation_provider='manual_locket_pro')
    coupon = shop.db.create_coupon(code='RENEW_GUARD', name='Renewal guard',
        discount_type='fixed_vnd', discount_value=5000, **limits)
    return plan, coupon


def purchase(shop, plan, coupon, user_id, method, key):
    client, headers = shop.authenticated_client(user_id)
    shop.db.get_or_create_wallet(user_id)
    shop.db.get_conn().execute('UPDATE wallets SET balance_coin=1000 WHERE user_id=?', (user_id,))
    response = client.post('/api/payments/plan' if method == 'qr' else '/api/orders/coin',
        headers=headers, json={'plan_id': plan, 'platform': 'ios', 'username': 'coupon-' + key,
            'contact_zalo': '0912345678', 'coupon_code': coupon['code'], 'idempotency_key': key})
    assert response.status_code == 200, response.get_json()
    return response.get_json()


def expire(shop, payment_id):
    past = time.time() - 10
    conn = shop.db.get_conn()
    conn.execute('UPDATE payment_orders SET expires_at=? WHERE id=?', (past, payment_id))
    conn.execute('UPDATE coupon_redemptions SET expires_at=? WHERE payment_order_id=?', (past, payment_id))


@pytest.mark.parametrize('renew_method', ['http', 'db'])
@pytest.mark.parametrize('purchase_method', ['qr', 'coin'])
@pytest.mark.parametrize('limit', ['total', 'user'])
def test_expired_reserved_slot_cannot_be_reacquired_over_quota(shop, renew_method, purchase_method, limit):
    plan, coupon = prepare(shop, **({'usage_limit_total': 1} if limit == 'total' else {'usage_limit_per_user': 1}))
    original = purchase(shop, plan, coupon, shop.user_id, 'qr', 'original')
    expire(shop, original['payment_id'])
    other_user = shop.other_id if limit == 'total' else shop.user_id
    purchase(shop, plan, coupon, other_user, purchase_method, 'competing')
    expected = 'coupon_exhausted' if limit == 'total' else 'user_limit_reached'
    if renew_method == 'http':
        response = shop.client.post(f"/api/payments/{original['payment_code']}/renew", headers=shop.headers)
        assert response.status_code == 409, response.get_json()
        assert response.get_json()['error'] == expected
    else:
        status, _ = shop.db.renew_payment_order_tx(original['payment_id'], shop.user_id)
        assert status == expected
    conn = shop.db.get_conn()
    assert conn.execute('SELECT COUNT(*) FROM payment_orders WHERE renewed_from_payment_id=?',
        (original['payment_id'],)).fetchone()[0] == 0
    active = conn.execute("""SELECT COUNT(*) FROM coupon_redemptions WHERE coupon_id=?
        AND (status='redeemed' OR (status='reserved' AND expires_at>=?))""", (coupon['id'], time.time())).fetchone()[0]
    assert active == 1


@pytest.mark.parametrize('renew_method', ['http', 'db'])
@pytest.mark.parametrize('replacement_paid', [False, True])
def test_obsolete_coupon_qr_receipt_is_kept_for_reconciliation(shop, renew_method, replacement_paid):
    plan, coupon = prepare(shop, usage_limit_total=1)
    original = purchase(shop, plan, coupon, shop.user_id, 'qr', 'original')
    current_id = original['payment_id']
    # Follow two replacements to cover an ancestor rather than only its parent.
    for _ in range(2):
        expire(shop, current_id)
        if renew_method == 'http':
            current = shop.db.get_payment_order_by_id(current_id)
            response = shop.client.post(f"/api/payments/{current['payment_code']}/renew", headers=shop.headers)
            assert response.status_code == 200, response.get_json()
            current_id = response.get_json()['payment_id']
        else:
            status, current = shop.db.renew_payment_order_tx(current_id, shop.user_id)
            assert status == 'ok', current
            current_id = current['id']
    if replacement_paid:
        assert shop.payments.confirm_payment(current_id, 'CURRENT-COUPON-PAID', shop.app)[0] == 'ok'
    conn = shop.db.get_conn()
    before_order = dict(conn.execute('SELECT * FROM activation_orders WHERE id=?',
        (original['activation_order_id'],)).fetchone())
    before_coupon = dict(conn.execute('SELECT * FROM coupon_redemptions WHERE coupon_id=?', (coupon['id'],)).fetchone())
    with patch.object(shop.payments, 'dispatch_paid_activation_order', side_effect=AssertionError('obsolete QR fulfillment')):
        for _ in range(2):
            status, _ = shop.payments.confirm_payment(original['payment_id'], 'LATE-COUPON-RECEIPT',
                shop.app, recover_expired=True)
            assert status == 'review_needed'
    receipt = shop.db.get_payment_order_by_id(original['payment_id'])
    assert receipt['status'] == 'review_needed'
    assert receipt['bank_transaction_id'] == 'LATE-COUPON-RECEIPT' and receipt['paid_at'] is not None
    assert shop.db.get_payment_order_by_id(current_id)['status'] == ('paid' if replacement_paid else 'pending')
    assert dict(conn.execute('SELECT * FROM activation_orders WHERE id=?',
        (original['activation_order_id'],)).fetchone()) == before_order
    assert dict(conn.execute('SELECT * FROM coupon_redemptions WHERE coupon_id=?', (coupon['id'],)).fetchone()) == before_coupon
