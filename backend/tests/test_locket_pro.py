"""Empty Pro module and retirement guards; fixtures simulate historical rows."""
import hashlib
import json
import time
from unittest.mock import Mock, patch

import pytest
from netflix_test_support import shop


def pro(shop, **kwargs):
    return shop.db.create_plan(name='Admin supplied name', slug='pro-' + str(time.time_ns()),
        activation_provider='manual_locket_pro', duration_days=kwargs.pop('duration_days', 47),
        price_vnd=kwargs.pop('price_vnd', 73000), **kwargs)


def historical(shop, service='locket'):
    pid = shop.db.create_plan(name='Historical label', slug='old-' + str(time.time_ns()))
    shop.db.get_conn().execute("UPDATE plans SET activation_provider=?,service_type=?,ios_fulfillment_mode='manual_contact',android_fulfillment_mode='manual_contact' WHERE id=?",
        ('manual_locket' if service == 'locket' else 'legacy_locket', service, pid))
    return pid


def public(shop):
    from locket.public import bp
    shop.app.register_blueprint(bp)
    shop.app.rotator = Mock()
    shop.app.rotator.list_ids.return_value = ['fixture']
    shop.app.queue_manager = Mock()
    shop.app.queue_manager.call_round_robin.side_effect = lambda method, value: (
        {'result': {'data': {'uid': 'verified-' + value, 'username': value}}}
        if method == 'getUserByUsername' else {'subscriber': {'entitlements': {}}})


def test_pro_requires_admin_price_duration_and_has_no_commercial_defaults(shop):
    assert not [p for p in shop.db.list_all_plans_admin() if p['activation_provider'] == 'manual_locket_pro']
    for fields in ({}, {'duration_days': 47}, {'price_vnd': 73000}):
        with pytest.raises(ValueError):
            shop.db.create_plan(name='Missing fields', slug='missing', activation_provider='manual_locket_pro', **fields)
    pid = pro(shop, ios_fulfillment_mode='auto_activation', android_fulfillment_mode='apk_download')
    plan = shop.db.get_plan_by_id(pid)
    assert (plan['price_vnd'], plan['duration_days']) == (73000, 47)
    assert plan['features'] == [] and plan['short_description'] == ''
    for platform in ('ios', 'android'):
        assert shop.db.resolve_plan_fulfillment(plan, platform) == 'manual_contact'
    with pytest.raises(ValueError):
        pro(shop, service_type='spotify')


@pytest.mark.parametrize('service,provider', [('locket', 'manual_locket'), ('spotify', 'legacy_locket')])
def test_retired_create_activate_and_catalog_are_blocked_but_archive_edits_work(shop, service, provider):
    with pytest.raises(ValueError, match='retired'):
        shop.db.create_plan(name='No new sales', slug='no-new', service_type=service, activation_provider=provider)
    pid = historical(shop, service)
    assert pid not in [p['id'] for p in shop.db.list_active_plans()]
    shop.db.update_plan(pid, short_description='Historical correction')
    shop.db.update_plan(pid, is_active=0)
    with pytest.raises(ValueError, match='retired'):
        shop.db.update_plan(pid, is_active=1)


@pytest.mark.parametrize('endpoint', ['/api/orders/coin', '/api/payments/plan'])
def test_retired_manual_rejects_new_checkout_before_lookup_or_payment(shop, endpoint):
    public(shop)
    pid = historical(shop)
    before = shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    response = shop.client.post(endpoint, headers=shop.headers, json={'plan_id': pid, 'platform': 'ios', 'username': 'old'})
    assert response.status_code == 409 and response.get_json()['error'] == 'module_retired'
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin'] == before
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 0


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('platform', ['ios', 'android'])
def test_pro_recipient_manual_checkout_never_activates_or_auto_completes(shop, method, platform):
    public(shop)
    from locket.spotify_service import complete_due_orders
    pid = pro(shop)
    endpoint = '/api/orders/coin' if method == 'coin' else '/api/payments/plan'
    payload = {'plan_id': pid, 'platform': platform, 'username': 'buyer-' + method + platform,
               'idempotency_key': 'pro-' + method + platform}
    missing = shop.client.post(endpoint, headers=shop.headers, json=payload)
    assert missing.get_json()['error'] == 'contact_required'
    payload['contact_zalo'] = '0912345678'
    payload.update(uid='forged')
    with patch('locket.lunakey_service.ensure_provider_job_for_order', side_effect=AssertionError('provider purchase')):
        response = shop.client.post(endpoint, headers=shop.headers, json=payload)
    assert response.status_code == 200, response.get_json()
    oid = response.get_json()['activation_order_id']
    if method == 'qr':
        status, _ = shop.payments.confirm_payment(response.get_json()['payment_id'], 'PRO-BANK-' + platform, shop.app)
        assert status == 'ok'
    order = shop.db.get_activation_order_by_id(oid)
    assert order['provider_uid'] is None
    assert order['provider_username'] == payload['username']
    assert order['activation_provider_snapshot'] == 'manual_locket_pro'
    assert order['service_type_snapshot'] == 'locket'
    assert order['status'] == 'paid' and order['auto_complete_at'] is None
    assert complete_due_orders(time.time() + 7200) == 0
    assert shop.db.get_activation_order_by_id(oid)['status'] == 'paid'
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM provider_jobs').fetchone()[0] == 0


@pytest.mark.parametrize('service', ['locket', 'spotify'])
def test_retired_renewal_rejects_new_qr_but_replays_existing_replacement(shop, service):
    pid = historical(shop, service)
    payid = shop.db.create_payment_order('OLD-QR', shop.user_id, 'plan_purchase', 10000, plan_id=pid)
    shop.db.get_conn().execute("UPDATE payment_orders SET status='expired', service_type=? WHERE id=?", (service, payid))
    shop.db.create_activation_order(shop.user_id, pid, payment_method='qr', payment_order_id=payid)
    status, _ = shop.db.renew_payment_order_tx(payid, shop.user_id)
    assert status == 'module_retired'
    replacement = shop.db.create_payment_order('OLD-REPLACEMENT', shop.user_id, 'plan_purchase', 10000, plan_id=pid)
    shop.db.get_conn().execute('UPDATE payment_orders SET renewed_from_payment_id=? WHERE id=?', (payid, replacement))
    status, payment = shop.db.renew_payment_order_tx(payid, shop.user_id)
    assert status == 'ok' and payment['id'] == replacement


def test_admin_pro_normalizes_provider_before_requiring_explicit_duration(shop):
    client, headers = shop.authenticated_client(shop.admin_id)
    response = client.post('/api/admin/plans', headers=headers, json={
        'name': 'Operator name', 'slug': 'operator-plan', 'price_vnd': 73000,
        'activation_provider': ' MANUAL_LOCKET_PRO '})
    assert response.status_code == 400, response.get_json()


@pytest.mark.parametrize('service', ['locket', 'spotify'])
@pytest.mark.parametrize('method', ['coin', 'qr'])
def test_retired_http_replay_preserves_historical_order_and_rejects_fresh_sale(shop, service, method):
    public(shop)
    if service == 'spotify':
        from locket.spotify import bp
        shop.app.register_blueprint(bp)
    pid = historical(shop, service)
    endpoint = ('/api/spotify/orders/coin' if method == 'coin' else '/api/spotify/payments') if service == 'spotify' else (
        '/api/orders/coin' if method == 'coin' else '/api/payments/plan')
    payload = {'plan_id': pid, 'platform': 'ios', 'username': 'old-verified',
        'spotify_uid': 'listener', 'contact_zalo': '0912345678', 'idempotency_key': 'old-request'}
    # Simulate a previously committed purchase, then exercise real retirement gates.
    with patch.object(shop.db, 'is_retired_plan', return_value=False):
        if service == 'locket':
            lookup = shop.client.post('/api/locket/lookup', headers=shop.headers,
                json={'plan_id': pid, 'username': payload['username']})
            payload['lookup_token'] = lookup.get_json()['lookup_token']
        first = shop.client.post(endpoint, headers=shop.headers, json=payload)
    assert first.status_code == 200, first.get_json()
    order = shop.db.get_activation_order_by_id(first.get_json()['activation_order_id'])
    shop.db.update_plan(pid, is_active=0)
    replay = shop.client.post(endpoint, headers=shop.headers, json=payload)
    assert replay.status_code == 200, replay.get_json()
    assert replay.get_json()['activation_order_id'] == order['id']
    assert shop.db.get_activation_order_by_id(order['id'])['plan_name_snapshot'] == 'Historical label'
    fresh = shop.client.post(endpoint, headers=shop.headers, json={**payload, 'idempotency_key': 'fresh-request'})
    assert fresh.status_code in (400, 409), fresh.get_json()
    assert fresh.get_json()['error'] == 'module_retired'


@pytest.mark.parametrize('service', ['locket', 'spotify'])
def test_retired_http_renewal_uses_snapshot_even_if_plan_was_changed_to_pro(shop, service):
    public(shop)
    if service == 'spotify':
        from locket.spotify import bp
        shop.app.register_blueprint(bp)
    pid = historical(shop, service)
    payid = shop.db.create_payment_order('SNAPSHOT-QR', shop.user_id, 'plan_purchase', 10000, plan_id=pid)
    shop.db.get_conn().execute("UPDATE payment_orders SET status='expired',service_type=? WHERE id=?", (service, payid))
    shop.db.create_activation_order(shop.user_id, pid, payment_method='qr', payment_order_id=payid)
    shop.db.update_plan(pid, activation_provider='manual_locket_pro', service_type='locket')
    endpoint = '/api/spotify/payments/SNAPSHOT-QR/renew' if service == 'spotify' else '/api/payments/SNAPSHOT-QR/renew'
    response = shop.client.post(endpoint, headers=shop.headers)
    assert response.status_code == 409, response.get_json()
    assert response.get_json()['error'] == 'module_retired'
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 1


def test_admin_retired_toggle_is_validation_error_and_historical_complete_refund_work(shop):
    pid = historical(shop)
    orderid = shop.db.create_activation_order(shop.user_id, pid, locket_username='history', initial_status='paid')
    shop.db.update_plan(pid, is_active=0)
    client, headers = shop.authenticated_client(shop.admin_id)
    response = client.post('/api/admin/plans/' + str(pid) + '/toggle', headers=headers, json={'is_active': True})
    assert response.status_code == 400 and response.get_json()['error'] == 'validation_error'
    for action in ('start', 'complete'):
        response = client.post('/api/admin/orders/' + str(orderid) + '/' + action, headers=headers, json={})
        assert response.status_code == 200, response.get_json()
    assert shop.db.get_activation_order_by_id(orderid)['plan_name_snapshot'] == 'Historical label'


def test_pro_qr_enters_admin_work_and_notifies_only_after_verified_payment(shop):
    """A signed bank webhook, not QR creation or a customer action, releases work."""
    import hmac

    public(shop)
    pid = pro(shop)
    admin, headers = shop.authenticated_client(shop.admin_id)

    def webhook(payment, amount, transaction_id):
        body = json.dumps({'id': transaction_id, 'transferType': 'in', 'transferAmount': amount,
            'accountNumber': 'TESTACCOUNT', 'content': payment['transfer_code'],
            'transactionDate': time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime())}).encode()
        timestamp = str(int(time.time()))
        signature = hmac.new(b'test-only-webhook-secret', timestamp.encode() + b'.' + body,
                             hashlib.sha256).hexdigest()
        return shop.client.post('/api/payment/webhook', data=body, content_type='application/json',
            headers={'X-SePay-Timestamp': timestamp, 'X-SePay-Signature': 'sha256=' + signature})

    with patch('locket.notifications.notify_paid_order') as notify:
        created = shop.client.post('/api/payments/plan', headers=shop.headers, json={
            'plan_id': pid, 'platform': 'ios', 'username': 'paid-only-fixture',
            'contact_zalo': '0912345678',
            'idempotency_key': 'paid-only-fixture'})
        assert created.status_code == 200, created.get_json()
        oid = created.get_json()['activation_order_id']
        payment = shop.db.get_payment_order_by_id(created.get_json()['payment_id'])
        assert shop.db.get_activation_order_by_id(oid)['status'] == 'awaiting_payment'
        assert shop.db.get_manual_pending_orders_count() == 0
        assert admin.get('/api/admin/orders?status=manual_pending', headers=headers).get_json()['items'] == []
        assert shop.db.admin_transition_manual_order(oid, 'start', shop.admin_id)[0] == 'invalid_transition'
        notify.assert_not_called()

        assert webhook(payment, payment['amount_vnd'] - 1000, 8801).status_code == 200
        assert shop.db.get_manual_pending_orders_count() == 0
        notify.assert_not_called()

        assert webhook(payment, payment['amount_vnd'], 8802).status_code == 200
        assert shop.db.get_activation_order_by_id(oid)['status'] == 'paid'
        assert shop.db.get_manual_pending_orders_count() == 1
        work = admin.get('/api/admin/orders?status=manual_pending', headers=headers).get_json()['items']
        assert [item['id'] for item in work] == [oid]
        notify.assert_called_once()

        assert webhook(payment, payment['amount_vnd'], 8802).status_code == 200
        notify.assert_called_once()
        assert shop.db.admin_transition_manual_order(oid, 'start', shop.admin_id)[0] == 'ok'
