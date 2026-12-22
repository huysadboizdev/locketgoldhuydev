"""Pro trial policy through real checkout routes, with no external purchases."""
import time
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest
from netflix_test_support import shop
from test_locket_pro import public, pro


@pytest.fixture
def trial(shop):
    from locket.public.routes import reset_renew_rate_limits
    reset_renew_rate_limits()
    public(shop)
    return pro(shop, price_vnd=5000, duration_days=1)


def draft(pid, method='coin', username='trial-buyer'):
    return dict(source='activation', method=method, plan_id=pid, platform='ios',
                username=username, contact_zalo='0912345678')


def review(shop, pid, method='coin', username='trial-buyer', client=None, headers=None):
    response = (client or shop.client).post('/api/checkout/review',
        headers=headers or shop.headers, json=draft(pid, method, username))
    return response


def buy(shop, pid, *, method='coin', username='trial-buyer', uid=None, key=None, auth=None):
    client, headers = auth or (shop.authenticated_client(uid) if uid else (shop.client, shop.headers))
    preview = review(shop, pid, method, username, client, headers)
    assert preview.status_code == 200, preview.get_json()
    payload = draft(pid, method, username)
    payload.update(review_token=preview.get_json()['review']['review_token'],
                   idempotency_key=key or 'trial-' + uuid4().hex)
    return client.post('/api/orders/coin' if method == 'coin' else '/api/payments/plan',
                       headers=headers, json=payload), payload


def exhaust(shop, pid):
    for uid, username in [(shop.other_id, 'other-free'), (shop.admin_id, 'admin-free')]:
        response, _ = buy(shop, pid, uid=uid, username=username)
        assert response.status_code == 200, response.get_json()


def test_preview_is_free_and_does_not_consume_quota(shop, trial):
    for _ in range(3):
        response = review(shop, trial)
        assert response.status_code == 200
        r = response.get_json()['review']
        assert (r['original_vnd'], r['total_vnd'], r['total_coin']) == (5000, 0, 0)
        assert r['trial']['free_remaining'] == 2
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM activation_orders').fetchone()[0] == 0


def test_free_claim_replay_and_lifetime_block(shop, trial):
    balance = shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    response, payload = buy(shop, trial)
    assert response.status_code == 200, response.get_json()
    assert response.get_json()['order']['price_vnd_snapshot'] == 0
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == balance
    replay = shop.client.post('/api/orders/coin', headers=shop.headers, json=payload)
    assert replay.status_code == 200
    assert replay.get_json()['activation_order_id'] == response.get_json()['activation_order_id']
    again = review(shop, trial, username='another-recipient')
    assert again.status_code == 409
    assert again.get_json()['error'] == 'TRIAL_ALREADY_USED'
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 0


def test_third_customer_pays_5000_once(shop, trial):
    exhaust(shop, trial)
    r = review(shop, trial).get_json()['review']
    assert r['total_vnd'] == 5000 and r['trial']['free_remaining'] == 0
    before = shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    response, _ = buy(shop, trial)
    assert response.status_code == 200, response.get_json()
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == before - 5
    assert review(shop, trial, username='new-name').get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_midnight_resets_slots_but_not_lifetime_use(shop, trial):
    other_auth = shop.authenticated_client(shop.other_id)
    admin_auth = shop.authenticated_client(shop.admin_id)
    before = datetime(2026, 12, 10, 16, 59, 59, tzinfo=timezone.utc).timestamp()
    with patch('time.time', return_value=before):
        # Sign CSRF cookies under the test clock; real-date cookies may be future-dated.
        for client, headers in [(shop.client, shop.headers), other_auth, admin_auth]:
            with client.session_transaction() as session:
                session['csrf_token'] = headers['X-CSRF-Token']
        response, _ = buy(shop, trial)
        assert response.status_code == 200
        exhaust_response, _ = buy(shop, trial, auth=other_auth, username='second')
        assert exhaust_response.status_code == 200
    with patch('time.time', return_value=before + 2):
        client, headers = admin_auth
        r = review(shop, trial, username='third', client=client, headers=headers).get_json()['review']
        assert r['trial']['free_remaining'] == 2
        assert r['total_vnd'] == 0
        assert review(shop, trial, username='different').get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_last_slot_race_requires_new_consent_without_debit(shop, trial):
    old = review(shop, trial).get_json()['review']['review_token']
    exhaust(shop, trial)
    before = shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    response = shop.client.post('/api/orders/coin', headers=shop.headers,
        json={**draft(trial), 'review_token': old, 'idempotency_key': 'stale-free'})
    assert response.status_code == 409
    assert response.get_json()['error'] == 'PURCHASE_REVIEW_CHANGED'
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == before


def test_trial_requires_consent_even_with_enforcement_off(shop, trial):
    response = shop.client.post('/api/orders/coin', headers=shop.headers,
        json={**draft(trial), 'idempotency_key': 'no-consent'})
    assert response.status_code == 400
    assert response.get_json()['error'] == 'PURCHASE_REVIEW_REQUIRED'


def test_paid_qr_reserves_only_until_expiry_and_consumes_on_payment(shop, trial):
    exhaust(shop, trial)
    response, _ = buy(shop, trial, method='qr')
    assert response.status_code == 200, response.get_json()
    payment = response.get_json()
    assert payment['amount_vnd'] == 5000
    assert review(shop, trial, username='different').get_json()['error'] == 'TRIAL_PAYMENT_PENDING'
    shop.expire(payment['payment_id'])
    assert review(shop, trial, username='different').status_code == 200
    second, _ = buy(shop, trial, method='qr', username='different')
    assert second.status_code == 200, second.get_json()
    status, _ = shop.payments.confirm_payment(second.get_json()['payment_id'], 'TRIAL-BANK', shop.app)
    assert status == 'ok'
    assert review(shop, trial, username='next').get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_same_recipient_cannot_claim_through_another_user(shop, trial):
    response, _ = buy(shop, trial)
    assert response.status_code == 200
    oid = response.get_json()['activation_order_id']
    shop.db.get_conn().execute("UPDATE activation_orders SET status='completed' WHERE id=?", (oid,))
    client, headers = shop.authenticated_client(shop.other_id)
    result = review(shop, trial, username='https://locket.cam/trial-buyer', client=client, headers=headers)
    assert result.status_code == 409
    assert result.get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_still_free_review_survives_first_other_claim(shop, trial):
    token = review(shop, trial).get_json()['review']['review_token']
    response, _ = buy(shop, trial, uid=shop.other_id, username='someone')
    assert response.status_code == 200
    response = shop.client.post('/api/orders/coin', headers=shop.headers,
        json={**draft(trial), 'review_token': token, 'idempotency_key': 'second-free'})
    assert response.status_code == 200, response.get_json()
    assert response.get_json()['order']['price_vnd_snapshot'] == 0


def test_free_requires_no_wallet_and_qr_is_not_created(shop, trial):
    shop.db.get_conn().execute('DELETE FROM wallets WHERE user_id=?', (shop.user_id,))
    response = review(shop, trial, method='qr')
    assert response.status_code == 409
    assert response.get_json()['error'] == 'TRIAL_FREE_AVAILABLE'
    response, _ = buy(shop, trial)
    assert response.status_code == 200, response.get_json()
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == 0


def test_history_backfill_counts_paid_trials_and_ignores_unpaid(shop, trial):
    from locket import pro_trial
    oid = shop.db.create_activation_order(shop.user_id, trial, locket_username='historical',
                                         initial_status='completed', fulfillment_mode='manual_contact')
    pending_id = shop.db.create_activation_order(shop.other_id, trial, payment_method='qr',
        locket_username='unpaid', initial_status='awaiting_payment', fulfillment_mode='manual_contact')
    pro_trial.migrate(shop.db.get_conn())
    pro_trial.migrate(shop.db.get_conn())
    assert pro_trial.status(shop.db.get_conn(),shop.user_id)['used'] is True
    assert pro_trial.status(shop.db.get_conn(),shop.other_id)['used'] is False
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM pro_trial_claims WHERE order_id=?',(oid,)).fetchone()[0] == 1
    assert shop.db.get_conn().execute('SELECT is_pro_trial FROM activation_orders WHERE id=?',(pending_id,)).fetchone()[0] == 1


@pytest.mark.parametrize('state', ['completed','failed','cancelled','refunded'])
def test_consumed_trial_is_not_restored_by_order_status(shop, trial, state):
    response, _ = buy(shop,trial)
    shop.db.get_conn().execute('UPDATE activation_orders SET status=? WHERE id=?',(state,response.get_json()['activation_order_id']))
    assert review(shop,trial,username='next').get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_trial_coupon_is_rejected(shop, trial):
    response = shop.client.post('/api/checkout/review',headers=shop.headers,
        json={**draft(trial),'coupon_code':'ANY'})
    assert response.status_code == 400
    assert response.get_json()['error'] == 'TRIAL_COUPON_NOT_ALLOWED'


def test_status_is_authenticated_uncached_and_does_not_consume_slot(shop, trial):
    assert shop.app.test_client().get('/api/pro-trial/status').status_code == 401
    response = shop.client.get('/api/pro-trial/status',headers=shop.headers)
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.get_json()['trial']['free_remaining'] == 2
    assert response.get_json()['trial']['available_plan_ids'] == [trial]
    client,headers = shop.authenticated_client(shop.admin_id)
    response = client.get('/api/admin/orders',headers=headers)
    assert response.status_code == 200
    assert response.get_json()['trial_today']['free_remaining'] == 2


def test_trial_promotion_only_lists_sellable_pro_trials(shop, trial):
    conn = shop.db.get_conn()
    shop.db.create_plan(name='Regular Pro',slug='regular-pro',activation_provider='manual_locket_pro',price_vnd=10000,duration_days=1)
    shop.db.create_plan(name='Hidden trial',slug='hidden-trial',activation_provider='manual_locket_pro',price_vnd=5000,duration_days=1,is_active=0)
    conn.execute("UPDATE plans SET inventory_status='out_of_stock' WHERE id=?",(trial,))
    response = shop.client.get('/api/pro-trial/status',headers=shop.headers)
    assert response.get_json()['trial']['available_plan_ids'] == []


def test_paid_qr_can_renew_without_using_the_entitlement(shop, trial):
    exhaust(shop,trial)
    response, _ = buy(shop,trial,method='qr')
    pid = response.get_json()['payment_id']
    shop.expire(pid)
    result, replacement = shop.db.renew_payment_order_tx(pid,shop.user_id)
    assert result == 'ok', replacement
    assert replacement['amount_vnd'] == 5000
    assert replacement['id'] != pid
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM pro_trial_claims WHERE user_id=?',(shop.user_id,)).fetchone()[0] == 0


def test_old_qr_cannot_be_renewed_or_fulfilled_after_another_trial(shop, trial):
    exhaust(shop,trial)
    response, _ = buy(shop,trial,method='qr')
    pid = response.get_json()['payment_id']
    shop.expire(pid)
    response, _ = buy(shop,trial,username='another')
    assert response.status_code == 200
    result, _ = shop.db.renew_payment_order_tx(pid,shop.user_id)
    assert result == 'TRIAL_ALREADY_USED'
    payment_code = shop.db.get_payment_order_by_id(pid)['payment_code']
    response = shop.client.post(f'/api/payments/{payment_code}/renew',headers=shop.headers)
    assert response.status_code == 409, response.get_json()
    assert response.get_json()['error'] == 'TRIAL_ALREADY_USED'
    result, _ = shop.db.confirm_payment_order_tx(pid,'LATE-TRIAL',recover_expired=True)
    assert result == 'review_needed'
    payment = shop.db.get_payment_order_by_id(pid)
    assert payment['status'] == 'review_needed'
    assert payment['bank_transaction_id'] == 'LATE-TRIAL'
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM pro_trial_claims WHERE user_id=?',(shop.user_id,)).fetchone()[0] == 1


def test_quota_is_shared_between_all_trial_plans(shop, trial):
    exhaust(shop,trial)
    another = pro(shop,price_vnd=5000,duration_days=2)
    assert review(shop,another).get_json()['review']['total_vnd'] == 5000
    response, _ = buy(shop,another)
    assert response.status_code == 200
    assert review(shop,trial,username='next').get_json()['error'] == 'TRIAL_ALREADY_USED'


def test_concurrent_free_claims_never_exceed_two(shop, trial):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    customers = []
    for index in range(5):
        uid = shop.db.create_user(f'race{index}@example.invalid',f'race{index}','Race','unused')
        client,headers = shop.authenticated_client(uid)
        payload = draft(trial,username=f'race{index}')
        payload.update(review_token=review(shop,trial,username=f'race{index}',client=client,headers=headers).get_json()['review']['review_token'],
                       idempotency_key=f'race-{index}')
        customers.append((client,headers,payload))
    barrier = Barrier(len(customers))
    def claim(customer):
        client,headers,payload = customer
        barrier.wait(timeout=10)
        try:
            return client.post('/api/orders/coin',headers=headers,json=payload)
        finally:
            shop.db.close_conn()
    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(claim,customers))
    assert sorted(r.status_code for r in results) == [200,200,409,409,409]
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM pro_trial_claims WHERE is_free=1').fetchone()[0] == 2


def test_waiting_for_write_lock_across_midnight_rechecks_the_day(shop, trial):
    before = datetime(2026,12,10,16,59,59,tzinfo=timezone.utc).timestamp()
    clock = [before]
    with patch('time.time',side_effect=lambda: clock[0]):
        # Keep Flask's signed CSRF cookie on the same clock as the midnight scenario.
        with shop.client.session_transaction() as session:
            session['csrf_token'] = shop.headers['X-CSRF-Token']
        token = review(shop,trial).get_json()['review']['review_token']
        connection = shop.db.get_conn()
        class DelayedConnection:
            def execute(self, sql, *args):
                result = connection.execute(sql,*args)
                if sql == 'BEGIN IMMEDIATE':
                    clock[0] = before + 2
                return result
            def __getattr__(self,name):
                return getattr(connection,name)
        with shop.app.app_context(), patch.object(shop.db,'get_conn',return_value=DelayedConnection()):
            result,payload = shop.db.purchase_plan_with_coin_atomic(shop.user_id,trial,'ios','manual_contact',
                locket_username='trial-buyer',contact_zalo='0912345678',idempotency_key='delayed',review_token=token)
        assert result == 'review_error', payload
        assert payload['error'] == 'PURCHASE_REVIEW_CHANGED'
    assert connection.execute('SELECT COUNT(*) FROM pro_trial_claims').fetchone()[0] == 0


@pytest.mark.parametrize('renew_method', ['db', 'http'])
@pytest.mark.parametrize('replacement_paid', [False, True])
@pytest.mark.parametrize('original_state', ['expired', 'cancelled'])
def test_obsolete_trial_qr_receipt_is_reconciled_without_fulfilling_replacement(shop, trial, renew_method, replacement_paid, original_state):
    exhaust(shop, trial)
    response, _ = buy(shop, trial, method='qr')
    original = shop.db.get_payment_order_by_id(response.get_json()['payment_id'])
    order_id = response.get_json()['activation_order_id']
    current = original
    if original_state == 'cancelled':
        assert shop.payments.reject_payment(original['id'])[0] == 'ok'
    # Follow more than one renewal: neither old QR remains linked to the order.
    for _ in range(2):
        shop.expire(current['id'])
        if renew_method == 'db':
            result, current = shop.db.renew_payment_order_tx(current['id'], shop.user_id)
            assert result == 'ok', current
        else:
            renewed = shop.client.post(f"/api/payments/{current['payment_code']}/renew", headers=shop.headers)
            assert renewed.status_code == 200, renewed.get_json()
            current = shop.db.get_payment_order_by_id(renewed.get_json()['payment']['id'])
    if replacement_paid:
        assert shop.payments.confirm_payment(current['id'], 'REPLACEMENT-PAID', shop.app)[0] == 'ok'
    conn = shop.db.get_conn()
    before_order = dict(conn.execute('SELECT * FROM activation_orders WHERE id=?', (order_id,)).fetchone())
    balance = shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    with patch.object(shop.payments, 'dispatch_paid_activation_order', side_effect=AssertionError('obsolete QR fulfillment')):
        for _ in range(2):
            result, _ = shop.payments.confirm_payment(original['id'], 'LATE-OLD-TRIAL', shop.app, recover_expired=True)
            assert result == 'review_needed'
    receipt = shop.db.get_payment_order_by_id(original['id'])
    assert receipt['status'] == 'review_needed'
    assert receipt['bank_transaction_id'] == 'LATE-OLD-TRIAL'
    assert receipt['paid_at'] is not None
    assert dict(conn.execute('SELECT * FROM activation_orders WHERE id=?', (order_id,)).fetchone()) == before_order
    assert shop.db.get_payment_order_by_id(current['id'])['status'] == ('paid' if replacement_paid else 'pending')
    assert conn.execute('SELECT COUNT(*) FROM pro_trial_claims WHERE user_id=?', (shop.user_id,)).fetchone()[0] == int(replacement_paid)
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == balance


@pytest.mark.parametrize('original_state', ['expired', 'cancelled'])
def test_duplicate_sepay_for_obsolete_trial_qr_is_acknowledged_and_keeps_receipt(shop, trial, original_state):
    import hashlib
    import hmac
    import json
    import os
    exhaust(shop, trial)
    response, _ = buy(shop, trial, method='qr')
    original = shop.db.get_payment_order_by_id(response.get_json()['payment_id'])
    if original_state == 'cancelled':
        assert shop.payments.reject_payment(original['id'])[0] == 'ok'
    shop.expire(original['id'])
    assert shop.db.renew_payment_order_tx(original['id'], shop.user_id)[0] == 'ok'
    payload = dict(id=7654321, gateway='TestBank', accountNumber='TESTACCOUNT',
        code=original['transfer_code'], content=original['transfer_code'], transferType='in', transferAmount=5000,
        transactionDate=datetime.fromtimestamp(original['created_at'], timezone.utc).isoformat())
    body = json.dumps(payload).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(os.environ['SEPAY_WEBHOOK_SECRET'].encode(), timestamp.encode() + b'.' + body, hashlib.sha256).hexdigest()
    headers = {'Content-Type': 'application/json', 'X-SePay-Timestamp': timestamp, 'X-SePay-Signature': 'sha256=' + signature}
    for _ in range(2):
        result = shop.client.post('/api/payment/webhook', headers=headers, data=body)
        assert result.status_code == 200, result.get_json()
        assert result.get_json() == {'success': True}
        receipt = shop.db.get_payment_order_by_id(original['id'])
        assert receipt['status'] == 'review_needed'
        assert receipt['bank_transaction_id'] == 'SEPAY_7654321'
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM pro_trial_claims WHERE user_id=?', (shop.user_id,)).fetchone()[0] == 0
