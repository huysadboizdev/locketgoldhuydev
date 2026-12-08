"""Pro recipient input is local contact information, never a verified identity."""
import hashlib
import json
import time
from unittest.mock import Mock, patch

import pytest
from netflix_test_support import shop


@pytest.mark.parametrize('raw,canonical', [
    ('  @User.Name-1  ', 'User.Name-1'), ('user_1', 'user_1'),
    ('https://locket.cam/User.Name/', 'https://locket.cam/User.Name'),
    ('www.locket.cam/User.Name', 'https://locket.cam/User.Name'),
    ('locket.camera/links/Share_Token-123', 'https://locket.camera/links/Share_Token-123'),
    ('https://www.locket.camera/links/Share_Token-123/', 'https://locket.camera/links/Share_Token-123'),
    ('https://locket.camera/links/' + 'A' * 256, 'https://locket.camera/links/' + 'A' * 256),
])
def test_normalize_pro_recipient(raw, canonical):
    from locket.manual_locket_service import normalize_pro_recipient
    assert normalize_pro_recipient(raw) == canonical


@pytest.mark.parametrize('raw', ['', None, {}, '.', '..', 'a' * 65, 'a' * 501,
    'https://evil.example/user', 'https://locket.cam.evil.example/user',
    'javascript:alert(1)', 'http://locket.cam/user', 'ftp://locket.cam/user',
    'https://someone@locket.cam/user', 'https://locket.cam:443/user',
    'https://locket.cam/user?x=1', 'https://locket.cam/user#x', 'https://locket.cam/a/b',
    'https://locket.camera/user', 'https://locket.camera/links/a/b',
    'https://locket.cam/%75ser', 'https://locket.cam/../', 'https://[', 'a\nb',
    'https://locket.camera/links/' + 'A' * 257])
def test_reject_invalid_pro_recipient(raw):
    from locket.manual_locket_service import ManualLookupError, normalize_pro_recipient
    with pytest.raises(ManualLookupError):
        normalize_pro_recipient(raw)


@pytest.fixture
def pro_shop(shop, monkeypatch):
    from locket.public import bp
    shop.app.register_blueprint(bp)
    monkeypatch.setenv('PURCHASE_REVIEW_REQUIRED', '1')
    monkeypatch.setenv('REVENUECAT_PUBLIC_KEY', '')
    shop.app.rotator = Mock()
    shop.app.rotator.list_ids.return_value = []
    shop.app.queue_manager = Mock()
    shop.app.queue_manager.call_round_robin.side_effect = AssertionError('Pro must never look up Gold or identity')
    with patch('requests.sessions.Session.request', side_effect=AssertionError('network forbidden')), \
         patch('urllib.request.urlopen', side_effect=AssertionError('network forbidden')), \
         patch('locket.manual_locket_service.lookup_profile', side_effect=AssertionError('lookup forbidden')), \
         patch('locket.public.routes._gold_block_error', side_effect=AssertionError('Gold forbidden')):
        yield shop


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('recipient', ['@Buyer-1', 'https://locket.cam/Buyer-1', 'locket.camera/links/Share_Token-123'])
@pytest.mark.parametrize('gold', [None, True, False])
def test_pro_review_and_purchase_without_lookup_or_gold(pro_shop, method, recipient, gold):
    s = pro_shop
    pid = s.db.create_plan(name='Pro recipient', slug='recipient-' + str(time.time_ns()),
        activation_provider='manual_locket_pro', duration_days=47, price_vnd=73000)
    canonical = ('Buyer-1' if recipient.startswith('@') else
                 'https://' + recipient if recipient.startswith('locket.camera') else recipient)
    # An old optional lookup may disagree with the actual recipient. Ignore it.
    token = 'old-token'
    s.db.create_provider_lookup(hashlib.sha256(token.encode()).hexdigest(), 'manual_locket_pro',
        s.user_id, pid, 'DifferentUser', 'old-verified-uid', json.dumps({'has_gold': gold}), time.time() + 600)
    payload = {'source': 'activation', 'method': method, 'plan_id': pid, 'platform': 'ios',
        'username': recipient, 'contact_zalo': '0912345678', 'uid': 'forged', 'has_gold': gold}
    before_lookup = [tuple(r) for r in s.db.get_conn().execute('SELECT * FROM provider_lookups')]
    review_response = s.client.post('/api/checkout/review', headers=s.headers, json=payload)
    assert review_response.status_code == 200, review_response.get_json()
    review = review_response.get_json()['review']
    assert review['recipient']['value'] == canonical
    assert not any('Gold' in text for text in review['notices'])
    endpoint = '/api/orders/coin' if method == 'coin' else '/api/payments/plan'
    old_lookup = {'lookup_token': token} if gold is not None else {}
    purchase = s.client.post(endpoint, headers=s.headers, json={**payload, **old_lookup,
        'review_token': review['review_token'], 'idempotency_key': 'recipient-order'})
    assert purchase.status_code == 200, purchase.get_json()
    order = s.db.get_activation_order_by_id(purchase.get_json()['activation_order_id'])
    assert order['locket_username'] == order['provider_username'] == canonical
    assert order['provider_uid'] is None
    assert json.loads(order['provider_profile_json']) == {'recipient': canonical}
    assert order['status'] == ('paid' if method == 'coin' else 'awaiting_payment')
    assert s.db.get_manual_pending_orders_count() == (1 if method == 'coin' else 0)
    admin, headers = s.authenticated_client(s.admin_id)
    work = admin.get('/api/admin/orders?status=manual_pending', headers=headers).get_json()['items']
    assert [item['locket_username'] for item in work] == ([canonical] if method == 'coin' else [])
    assert before_lookup == [tuple(r) for r in s.db.get_conn().execute('SELECT * FROM provider_lookups')]
    s.app.queue_manager.call_round_robin.assert_not_called()


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('raw', ['https://evil.example/user', 'https://locket.camera/links/a/b', 'javascript:alert(1)', 'a' * 65])
def test_invalid_pro_recipient_rejected_before_review_and_purchase(pro_shop, method, raw):
    s = pro_shop
    pid = s.db.create_plan(name='Invalid recipient', slug='invalid-' + str(time.time_ns()),
        activation_provider='manual_locket_pro', duration_days=47, price_vnd=73000)
    payload = {'source': 'activation', 'method': method, 'plan_id': pid, 'platform': 'ios',
        'username': raw, 'contact_zalo': '0912345678'}
    paths = ['/api/checkout/review', '/api/orders/coin' if method == 'coin' else '/api/payments/plan']
    for path in paths:
        response = s.client.post(path, headers=s.headers, json=payload)
        assert response.status_code == 400, response.get_json()
        assert response.get_json()['error'] == 'invalid_pro_recipient'
    assert s.db.get_conn().execute('SELECT COUNT(*) FROM activation_orders').fetchone()[0] == 0


@pytest.mark.parametrize('gold,expected', [(None, 'gold_check_unavailable'), (True, 'existing_gold_not_supported')])
def test_existing_manual_provider_still_requires_lookup_and_gold(shop, gold, expected):
    from locket.public.routes import _resolve_lunakey_purchase
    pid = shop.db.create_plan(name='Historical manual', slug='manual-' + str(time.time_ns()),
        activation_provider='manual_locket_pro', duration_days=47, price_vnd=73000)
    shop.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?", (pid,))
    plan = shop.db.get_plan_by_id(pid, public=False)
    token = 'manual-token'
    shop.db.create_provider_lookup(hashlib.sha256(token.encode()).hexdigest(), 'manual_locket',
        shop.user_id, pid, 'VerifiedUser', 'verified-uid', json.dumps({'has_gold': gold}), time.time() + 600)
    with shop.app.test_request_context(), patch('locket.manual_locket_service.readiness', return_value=[]):
        _, error = _resolve_lunakey_purchase(plan, {'username': 'UntrustedUser'}, shop.user_id, read_only=True)
        assert error[1] == 409 and error[0].get_json()['error'] == 'lookup_confirmation_required'
        _, error = _resolve_lunakey_purchase(plan, {'lookup_token': token}, shop.user_id, read_only=True)
        assert error[1] == 409 and error[0].get_json()['error'] == expected


def recipient_payload(s, recipient, method='coin'):
    pid = s.db.create_plan(name='Pro aliases', slug='aliases-' + str(time.time_ns()),
        activation_provider='manual_locket_pro', duration_days=47, price_vnd=73000)
    return {'source': 'activation', 'method': method, 'plan_id': pid, 'platform': 'ios',
        'username': recipient, 'contact_zalo': '0912345678'}


def paid_recipient(s, pid, recipient):
    return s.db.create_activation_order(s.user_id, pid, platform='ios',
        locket_username=recipient, initial_status='paid')


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('stored,incoming', [
    ('Alice', 'https://locket.cam/aLiCe'),
    ('https://locket.cam/Alice', '@aLiCe'),
])
def test_pro_paid_recipient_alias_blocks_review_and_purchase(pro_shop, method, stored, incoming):
    s = pro_shop
    payload = recipient_payload(s, incoming, method)
    # Get consent before another order enters paid operator work.
    review = s.client.post('/api/checkout/review', headers=s.headers, json=payload).get_json()['review']
    oid = paid_recipient(s, payload['plan_id'], stored)
    balance = s.db.get_or_create_wallet(s.user_id)['balance_coin']
    for path in ['/api/checkout/review', '/api/orders/coin' if method == 'coin' else '/api/payments/plan']:
        response = s.client.post(path, headers=s.headers, json={**payload,
            'review_token': review['review_token'], 'idempotency_key': 'alias-conflict'})
        assert response.status_code == 409, response.get_json()
        assert response.get_json()['error'] == 'duplicate_in_progress'
    assert s.db.get_or_create_wallet(s.user_id)['balance_coin'] == balance
    assert s.db.get_conn().execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 0
    assert s.db.get_conn().execute('SELECT COUNT(*) FROM activation_orders').fetchone()[0] == 1
    assert s.db.get_activation_order_by_id(oid)['locket_username'] == stored


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('stored,incoming', [
    ('Alice', 'https://locket.cam/Bob'),
    ('Alice', 'https://locket.camera/links/Alice'),
    ('https://locket.camera/links/Alice', '@Alice'),
    ('https://locket.camera/links/Alice', 'https://locket.camera/links/alice'),
])
def test_pro_different_and_opaque_recipients_are_not_inferred_to_be_same(pro_shop, method, stored, incoming):
    s = pro_shop
    payload = recipient_payload(s, incoming, method)
    paid_recipient(s, payload['plan_id'], stored)
    response = s.client.post('/api/checkout/review', headers=s.headers, json=payload)
    assert response.status_code == 200, response.get_json()
    token = response.get_json()['review']['review_token']
    path = '/api/orders/coin' if method == 'coin' else '/api/payments/plan'
    response = s.client.post(path, headers=s.headers, json={**payload,
        'review_token': token, 'idempotency_key': 'distinct-recipient'})
    assert response.status_code == 200, response.get_json()


@pytest.mark.parametrize('method', ['coin', 'qr'])
def test_pro_identical_opaque_share_link_blocks_duplicate(pro_shop, method):
    s = pro_shop
    payload = recipient_payload(s, 'locket.camera/links/OpaqueToken', method)
    paid_recipient(s, payload['plan_id'], 'https://locket.camera/links/OpaqueToken')
    response = s.client.post('/api/checkout/review', headers=s.headers, json=payload)
    assert response.status_code == 409 and response.get_json()['error'] == 'duplicate_in_progress'


@pytest.mark.parametrize('method', ['coin', 'qr'])
@pytest.mark.parametrize('stored,incoming', [('Alice', 'https://locket.cam/ALICE'),
    ('https://locket.cam/Alice', '@ALICE')])
def test_pro_alias_is_rechecked_under_purchase_write_lock(pro_shop, method, stored, incoming):
    s = pro_shop
    from locket.public import routes
    payload = recipient_payload(s, incoming, method)
    review = s.client.post('/api/checkout/review', headers=s.headers, json=payload).get_json()['review']
    precheck = routes._lunakey_duplicate_error
    injected = []

    def competing_order(meta):
        error = precheck(meta)
        if not s.db.get_conn().in_transaction and not injected:
            assert error is None
            injected.append(paid_recipient(s, payload['plan_id'], stored))
        return error

    path = '/api/orders/coin' if method == 'coin' else '/api/payments/plan'
    balance = s.db.get_or_create_wallet(s.user_id)['balance_coin']
    with patch.object(routes, '_lunakey_duplicate_error', side_effect=competing_order):
        response = s.client.post(path, headers=s.headers, json={**payload,
            'review_token': review['review_token'], 'idempotency_key': 'alias-race'})
    assert injected
    assert response.status_code == 409, response.get_json()
    assert response.get_json()['error'] == 'duplicate_in_progress'
    assert s.db.get_or_create_wallet(s.user_id)['balance_coin'] == balance
    assert s.db.get_conn().execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 0
    assert s.db.get_conn().execute('SELECT COUNT(*) FROM activation_orders').fetchone()[0] == 1
