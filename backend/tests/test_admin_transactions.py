"""One administrative transaction page, with QR attempts grouped under their key order."""
import json
import pytest
from netflix_test_support import shop


def seed(shop):
    gold = dict(plan='locket-ledger', product='locket', days=30, price=5000, stock=20, available=True)
    shop.storage.sync_catalog([{**shop.products[0], 'stock': 20}, gold])
    shop.storage.set_product(gold['plan'], display_name='Gold ledger', retail_price_vnd=10000, is_enabled=True)
    coin = shop.client.post('/api/netflix/orders/coin', headers=shop.headers,
        json={'plan': gold['plan'], 'idempotency_key': 'ledger-coin'}).get_json()['order']
    qr = shop.qr('ledger-qr')
    renewed = shop.renew(qr['payment'])
    topup = shop.db.create_payment_order('LEDGER-TOPUP', shop.user_id, 'wallet_topup', 20000,
        coin_amount=20, transfer_code='LEDGER-TRANSFER', idempotency_key='PRIVATE-TOPUP-TOKEN')
    manual = shop.db.create_payment_order('LEDGER-MANUAL', shop.other_id, 'plan_purchase', 30000,
        coin_amount=30, transfer_code='MANUAL-TRANSFER')
    orphan = shop.db.create_payment_order('LEDGER-ORPHAN', shop.other_id, 'plan_purchase', 40000,
        coin_amount=40, transfer_code='ORPHAN-TRANSFER', service_type='netflix')
    shop.db.get_conn().execute("UPDATE payment_orders SET service_type='netflix' WHERE id=?", (orphan,))
    return coin, qr, renewed, topup, manual, orphan


def admin(shop):
    return shop.authenticated_client(shop.admin_id)


def test_one_count_keeps_bank_and_coin_orders_but_groups_all_key_qr_attempts(shop):
    coin, qr, renewed, topup, manual, orphan = seed(shop)
    client, headers = admin(shop)
    body = client.get('/api/admin/transactions?limit=100', headers=headers).get_json()
    assert body and body['success']
    assert body['pagination']['total'] == 5
    assert len(body['items']) == 5
    keyed = [item for item in body['items'] if item['source'] == 'key']
    assert {item['id'] for item in keyed} == {coin['id'], qr['order']['id']}
    qr_row = next(item for item in keyed if item['id'] == qr['order']['id'])
    assert {p['id'] for p in qr_row['payments']} == {qr['payment']['payment_id'], renewed['payment_id']}
    standalone = [item for item in body['items'] if item['source'] == 'payment']
    assert len(standalone) == 3
    assert {item['payment_code'] for item in standalone} == {'LEDGER-TOPUP', 'LEDGER-MANUAL', 'LEDGER-ORPHAN'}
    serialized = json.dumps(body)
    for secret in ('idempotency_key', 'idempotency_hash', 'key_ciphertext', 'PRIVATE-TOPUP-TOKEN', 'qr_payload'):
        assert secret not in serialized


@pytest.mark.parametrize('query,expected', [('purpose=wallet_topup', 1), ('purpose=netflix', 2),
    ('purpose=locket', 2), ('purpose=plan_purchase', 4), ('q=LEDGER-TRANSFER', 1),
    ('q=Gold%20ledger', 1), ('q=TESTNF', 1), ('status=awaiting_payment', 1), ('status=expired', 1)])
def test_filters_apply_before_unified_total_and_page(shop, query, expected):
    seed(shop)
    client, headers = admin(shop)
    response = client.get('/api/admin/transactions?limit=1&' + query, headers=headers)
    assert response.status_code == 200, response.get_json()
    body = response.get_json()
    assert body['total'] == expected
    assert len(body['items']) == min(1, expected)


def test_global_pagination_ties_and_authorization(shop):
    seed(shop)
    conn = shop.db.get_conn()
    conn.execute('UPDATE payment_orders SET created_at=100')
    conn.execute('UPDATE netflix_orders SET created_at=100')
    client, headers = admin(shop)
    whole = client.get('/api/admin/transactions?limit=100', headers=headers).get_json()
    seen = []
    for page in range(1, 4):
        body = client.get(f'/api/admin/transactions?limit=2&page={page}', headers=headers).get_json()
        assert body['total'] == 5
        seen.extend((row['source'], row['id']) for row in body['items'])
    assert seen == [(row['source'], row['id']) for row in whole['items']]
    empty = client.get('/api/admin/transactions?offset=100', headers=headers).get_json()
    assert empty['items'] == [] and empty['total'] == 5
    assert shop.app.test_client().get('/api/admin/transactions').status_code == 401
    assert shop.client.get('/api/admin/transactions', headers=shop.headers).status_code == 403


def test_key_detail_stays_available_after_order_leaves_status_filter(shop):
    coin, qr, *_ = seed(shop)
    shop.db.get_conn().execute("UPDATE netflix_orders SET status='queued' WHERE id=?", (qr['order']['id'],))
    client, headers = admin(shop)
    response = client.get(f"/api/admin/transactions/key/{qr['order']['id']}", headers=headers)
    assert response.status_code == 200, response.get_json()
    row = response.get_json()['transaction']
    assert row['source'] == 'key' and row['id'] == qr['order']['id']
    assert row['key_order']['status'] == 'queued' and len(row['payments']) == 2
    assert client.get('/api/admin/transactions/key/999999', headers=headers).status_code == 404
    assert shop.client.get(f"/api/admin/transactions/key/{coin['id']}", headers=shop.headers).status_code == 403
