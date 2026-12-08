"""Product history filtering must happen before pagination and preserve ownership."""

import pytest
from netflix_test_support import shop


def seed_mixed_orders(shop):
    gold = dict(plan='locket-history-fixture', product='locket', days=90,
                price=5000, stock=100, available=True)
    shop.storage.sync_catalog([{**shop.products[0], 'stock': 100}, gold])
    shop.storage.set_product(gold['plan'], display_name='Locket history fixture',
                             retail_price_vnd=10000, is_enabled=True)
    ids = {'netflix': [], 'locket': []}
    for kind, count, code in [('netflix', 35, '1m'), ('locket', 3, gold['plan'])]:
        for index in range(count):
            response = shop.client.post('/api/netflix/orders/coin', headers=shop.headers,
                json={'plan': code, 'idempotency_key': f'history-{kind}-{index}'})
            assert response.status_code == 201, response.get_json()
            ids[kind].append(response.get_json()['order']['id'])
    return ids, gold['plan']


@pytest.mark.parametrize('kind,expected', [('locket', 3), ('netflix', 35)])
def test_product_filter_counts_and_paginates_only_the_owned_product(shop, kind, expected):
    ids, code = seed_mixed_orders(shop)
    other, headers = shop.authenticated_client(shop.other_id)
    assert other.post('/api/netflix/payments', headers=headers,
        json={'plan': code, 'idempotency_key': 'other-history-fixture'}).status_code == 201
    first = shop.client.get(f'/api/netflix/orders?product_type={kind}&limit=2&offset=0', headers=shop.headers)
    assert first.status_code == 200, first.get_json()
    body = first.get_json()
    assert body['total'] == expected
    assert len(body['items']) == 2
    assert all(item['product_type'] == kind and item['id'] in ids[kind] for item in body['items'])
    last = shop.client.get(f'/api/netflix/orders?product_type={kind}&limit=2&offset={expected-1}', headers=shop.headers).get_json()
    assert last['total'] == expected and len(last['items']) == 1
    assert last['items'][0]['product_type'] == kind
    assert len(shop.client.get('/api/netflix/orders?limit=100', headers=shop.headers).get_json()['items']) == 38


@pytest.mark.parametrize('kind', ['spotify', 'all', 'invalid'])
def test_invalid_history_filter_is_rejected_instead_of_leaking_mixed_history(shop, kind):
    response = shop.client.get('/api/netflix/orders?product_type=' + kind, headers=shop.headers)
    assert response.status_code == 400
    assert response.get_json()['error_code'] == 'INVALID_PRODUCT_TYPE'
