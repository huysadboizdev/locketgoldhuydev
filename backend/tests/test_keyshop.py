"""Mixed key-shop acceptance tests. All supplier responses are offline fixtures."""

from unittest.mock import patch

import pytest

from netflix_test_support import shop


LOCKET = dict(plan="locket-fixture-90d", product="locket", name="Locket fixture",
              days=90, price=5000, stock=8, available=True)


def enable_locket(shop):
    shop.storage.sync_catalog([*shop.products, LOCKET])
    shop.storage.set_product(LOCKET["plan"], display_name="Locket Gold 90 ngày",
                             retail_price_vnd=12000, is_enabled=True)


def test_sync_imports_explicit_locket_without_opening_sales(shop):
    products = shop.storage.sync_catalog([*shop.products, LOCKET])
    product = next((p for p in products if p["plan_code"] == LOCKET["plan"]), None)
    assert product is not None
    assert product["product_type"] == "locket"
    assert product["duration_days"] == 90
    assert product["is_enabled"] == 0
    assert product["retail_price_vnd"] == 0


@pytest.mark.parametrize("changes", [
    {"product": "unknown"}, {"plan": "../locket"}, {"plan": "1m"},
    {"days": 0}, {"days": True}, {"days": "90"}, {"days": 365001},
    {"price": True}, {"stock": True}, {"stock": -1},
])
def test_invalid_catalog_entries_never_become_products(shop, changes):
    shop.storage.sync_catalog([*shop.products, {**LOCKET, **changes}])
    products = shop.storage.list_products()
    assert [p["plan_code"] for p in products] == ["1m"]


def test_sync_preserves_operator_price_and_restart_does_not_retire_locket(shop):
    enable_locket(shop)
    shop.storage.sync_catalog([*shop.products, {**LOCKET, "price": 6000}])
    shop.storage.migrate(shop.db.get_conn())
    product = shop.storage.get_product(LOCKET["plan"])
    assert product["is_enabled"] == 1
    assert product["retail_price_vnd"] == 12000
    assert product["provider_price_vnd"] == 6000
    assert product["provider_stock"] == 8


@pytest.mark.parametrize("method,path", [("coin", "/api/netflix/orders/coin"), ("qr", "/api/netflix/payments")])
def test_locket_checkout_preserves_payment_replay_and_snapshot(shop, method, path):
    enable_locket(shop)
    body = {"plan": LOCKET["plan"], "idempotency_key": "mixed-fixture-order"}
    first = shop.client.post(path, headers=shop.headers, json=body)
    assert first.status_code == 201, first.get_json()
    order = first.get_json()["order"]
    assert order["product_type"] == "locket"
    assert order["duration_days_snapshot"] == 90
    assert "key" not in order and "code=" not in order["activation_url"]
    repeated = shop.client.post(path, headers=shop.headers, json=body)
    assert repeated.status_code == 200
    assert repeated.get_json()["order"]["id"] == order["id"]
    assert shop.storage.get_product(LOCKET["plan"])["provider_stock"] == 7
    balance = shop.db.get_conn().execute("SELECT balance_coin FROM wallets WHERE user_id=?", (shop.user_id,)).fetchone()[0]
    assert balance == (988 if method == "coin" else 1000)
    shop.storage.sync_catalog([*shop.products, {**LOCKET, "days": 365}])
    saved = shop.storage.get_order(order["id"])
    assert saved["product_type"] == "locket" and saved["duration_days_snapshot"] == 90


@pytest.mark.parametrize("response_product,expected_status", [("locket", "completed"), ("netflix", "awaiting_reconciliation")])
def test_worker_validates_product_against_order_snapshot(shop, response_product, expected_status):
    from locket.netflix.client import NetflixClient
    from locket.netflix.worker import NetflixWorker

    enable_locket(shop)
    response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": LOCKET["plan"], "idempotency_key": "mixed-worker-fixture"})
    assert response.status_code == 201, response.get_json()
    order = shop.storage.get_order(response.get_json()["order"]["id"])
    provider_response = {"success": True, "data": {"order": {
        "plan": LOCKET["plan"], "product": response_product, "quantity": 1,
        "request_id": order["provider_request_id"], "keys": ["LK-OFFLINE-KEY"],
    }}}
    worker = NetflixWorker()
    worker.client = NetflixClient()
    with patch.object(worker.client, "_request", return_value=provider_response):
        assert worker.run_once() is True
        assert worker.run_once() is False
    assert shop.storage.get_order(order["id"])["status"] == expected_status
    if expected_status == "completed":
        assert "LK-OFFLINE-KEY" not in shop.storage.get_ciphertext(order["id"])
        detail = shop.client.get(f"/api/netflix/orders/{order['id']}", headers=shop.headers).get_json()["order"]
        assert detail["key"] == "LK-OFFLINE-KEY"
        assert detail["activation_url"] == "https://dichvuchat.com/?tab=locket"
        other, headers = shop.authenticated_client(shop.other_id)
        assert other.get(f"/api/netflix/orders/{order['id']}", headers=headers).status_code == 404
        history = shop.client.get("/api/netflix/orders", headers=shop.headers).get_json()
        assert "key" not in history["items"][0]
        assert "LK-OFFLINE-KEY" not in str(history)


def test_locket_qr_confirmation_uses_existing_key_worker_not_manual_queue(shop):
    enable_locket(shop)
    response = shop.client.post("/api/netflix/payments", headers=shop.headers,
        json={"plan": LOCKET["plan"], "idempotency_key": "mixed-qr-settlement"})
    assert response.status_code == 201, response.get_json()
    body = response.get_json()
    status, _ = shop.payments.confirm_payment(body["payment"]["payment_id"], "OFFLINE-LOCKET-BANK")
    assert status == "ok"
    job = shop.storage.get_job_for_order(body["order"]["id"])
    assert job["status"] == "pending"
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM activation_orders").fetchone()[0] == 0


def test_mixed_public_catalog_and_notification_labels(shop):
    from locket.netflix import telegram
    enable_locket(shop)
    products = shop.client.get("/api/netflix/products").get_json()["data"]["products"]
    assert {p["product"] for p in products} == {"netflix", "locket"}
    locket = next(p for p in products if p["product"] == "locket")
    assert locket["duration_days"] == 90
    text, _ = telegram.build_message({"product_type": "locket", "event_type": "delivered"})
    assert "LOCKET" in text and "NETFLIX" not in text


def test_empty_or_unrecognized_catalog_does_not_leave_stale_sales_open(shop):
    enable_locket(shop)
    shop.storage.sync_catalog([{"plan": "new-unrecognized-product", "product": "other"}])
    assert shop.storage.list_products(sellable_only=True) == []


def test_admin_reconciliation_uses_immutable_locket_product(shop):
    from locket.netflix.client import NetflixClient
    enable_locket(shop)
    created = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": LOCKET["plan"], "idempotency_key": "mixed-admin-reconcile"}).get_json()["order"]
    order = shop.storage.get_order(created["id"])
    shop.db.get_conn().execute("UPDATE netflix_orders SET status='awaiting_reconciliation' WHERE id=?", (order["id"],))
    shop.db.get_conn().execute("UPDATE netflix_provider_jobs SET status='awaiting_reconciliation' WHERE order_id=?", (order["id"],))
    response = {"success": True, "data": {"order": {"product": "locket", "plan": LOCKET["plan"],
        "request_id": order["provider_request_id"], "quantity": 1, "keys": ["LK-ADMIN-FIXTURE"]}}}
    admin, headers = shop.authenticated_client(shop.admin_id)
    with patch.object(NetflixClient, "_request", return_value=response):
        result = admin.post(f"/api/admin/netflix/orders/{order['id']}/reconcile", headers=headers)
    assert result.status_code == 200, result.get_json()
    assert result.get_json()["order"]["status"] == "completed"
    listed = admin.get("/api/admin/netflix/orders", headers=headers).get_json()["items"][0]
    assert listed["product_type"] == "locket" and listed["duration_days_snapshot"] == 90
    assert "LK-ADMIN-FIXTURE" not in str(listed)


def test_catalog_cannot_relabel_existing_code_or_order(shop):
    enable_locket(shop)
    shop.storage.sync_catalog([{**LOCKET, "product": "netflix", "months": 1}])
    saved = shop.storage.get_product(LOCKET["plan"])
    assert saved["product_type"] == "locket"
    assert saved["provider_available"] == 0
