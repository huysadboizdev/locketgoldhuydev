"""The single customer order table counts and paginates all owned Locket/Netflix sources."""
import pytest
from netflix_test_support import shop


def activation(shop, *, service='locket', user_id=None, created=100):
    conn = shop.db.get_conn()
    return conn.execute("""INSERT INTO activation_orders(user_id,plan_name_snapshot,product_id_snapshot,
        duration_days_snapshot,price_vnd_snapshot,price_coin_snapshot,payment_method,platform,locket_username,
        status,created_at,updated_at,service_type_snapshot,activation_provider_snapshot,contact_zalo,provider_request_id)
        VALUES(?,?,'fixture',30,10000,10,'coin','ios','fixture-buyer','paid',?,?,?,'manual_locket_pro','0912345678','PRIVATE-REQUEST')""",
        (user_id or shop.user_id, 'Spotify excluded' if service == 'spotify' else 'Manual Pro fixture', created, created, service)).lastrowid


def seed(shop):
    from locket.public import bp
    shop.app.register_blueprint(bp)
    refs = []
    gold = dict(plan='locket-history', product='locket', days=90, price=5000, stock=100, available=True)
    shop.storage.sync_catalog([{**shop.products[0], 'stock': 100}, gold])
    shop.storage.set_product(gold['plan'], display_name='Gold fixture', retail_price_vnd=10000, is_enabled=True)
    for index in range(18):
        if index % 3 == 0:
            oid = activation(shop, created=100 + index)
            source = 'activation'
            kind = 'locket'
        else:
            kind = 'locket' if index % 3 == 1 else 'netflix'
            code = gold['plan'] if kind == 'locket' else '1m'
            response = shop.client.post('/api/netflix/orders/coin', headers=shop.headers,
                json={'plan': code, 'idempotency_key': f'unified-{index}'})
            assert response.status_code == 201, response.get_json()
            oid = response.get_json()['order']['id']
            shop.db.get_conn().execute('UPDATE netflix_orders SET created_at=? WHERE id=?', (100 + index, oid))
            source = 'key'
        refs.append((source, oid, kind))
    activation(shop, service='spotify', created=1000)
    activation(shop, user_id=shop.other_id, created=1001)
    client, headers = shop.authenticated_client(shop.other_id)
    assert client.post('/api/netflix/payments', headers=headers,
        json={'plan': '1m', 'idempotency_key': 'other-unified'}).status_code == 201
    return list(reversed(refs))


@pytest.mark.parametrize('kind,expected', [('all', 18), ('locket', 12), ('netflix', 6)])
def test_global_history_filters_counts_order_and_pages_before_limit(shop, kind, expected):
    refs = seed(shop)
    wanted = [ref for ref in refs if kind == 'all' or ref[2] == kind]
    seen = []
    for offset in range(0, expected + 1, 5):
        response = shop.client.get(f'/api/orders/history?service={kind}&limit=5&offset={offset}', headers=shop.headers)
        assert response.status_code == 200, response.get_json()
        body = response.get_json()
        assert body['pagination']['total'] == expected
        assert len(body['items']) <= 5
        seen.extend((item['source'], item['order']['id'], item['service']) for item in body['items'])
        for item in body['items']:
            assert item['order']['user_id'] == shop.user_id if item['source'] == 'activation' else 'user_id' not in item['order']
            assert 'provider_request_id' not in item['order']
            assert 'key' not in item['order']
            if item['source'] == 'activation':
                assert item['order']['contact_zalo'] != '0912345678'
    assert seen == wanted


def test_history_stable_ties_and_empty_beyond_last_page(shop):
    seed(shop)
    conn = shop.db.get_conn()
    conn.execute('UPDATE activation_orders SET created_at=100 WHERE user_id=?', (shop.user_id,))
    conn.execute('UPDATE netflix_orders SET created_at=100 WHERE user_id=?', (shop.user_id,))
    first = shop.client.get('/api/orders/history?limit=100', headers=shop.headers).get_json()
    second = shop.client.get('/api/orders/history?limit=100', headers=shop.headers).get_json()
    assert first == second and first['pagination']['total'] == 18
    empty = shop.client.get('/api/orders/history?offset=100', headers=shop.headers).get_json()
    assert empty['items'] == [] and empty['pagination']['total'] == 18


def test_history_requires_auth_and_rejects_spotify_filter(shop):
    seed(shop)
    assert shop.app.test_client().get('/api/orders/history').status_code == 401
    for query in ('service=spotify', 'service=unknown', 'limit=oops', 'offset=-1', 'limit=0'):
        assert shop.client.get('/api/orders/history?' + query, headers=shop.headers).status_code == 400
