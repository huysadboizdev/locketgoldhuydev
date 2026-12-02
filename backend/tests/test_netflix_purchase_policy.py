"""Offline regression tests for Netflix maintenance and idempotent checkout."""
import concurrent.futures
import threading
from unittest.mock import patch

import pytest
from netflix_test_support import shop


def snapshot(shop):
    conn = shop.db.get_conn()
    tables = ("wallets", "wallet_transactions", "netflix_products",
              "netflix_orders", "payment_orders", "netflix_provider_jobs")
    return {table: [tuple(row) for row in conn.execute(
        f"SELECT * FROM {table} ORDER BY rowid").fetchall()] for table in tables}


def maintenance(enabled=True, allow_admin=False):
    from locket import site_settings
    site_settings.set_maintenance({"enabled": enabled,
        "allow_admin": allow_admin, "message": "Test maintenance"})


@pytest.mark.parametrize("method,path", [
    ("coin", "/api/netflix/orders/coin"), ("qr", "/api/netflix/payments")])
def test_maintenance_blocks_new_purchase_without_writes(shop, method, path):
    maintenance()
    before = snapshot(shop)
    response = shop.client.post(path, headers=shop.headers, json={
        "plan": "1m", "idempotency_key": f"blocked-new-{method}"})
    assert response.status_code == 503
    assert response.get_json()["error_code"] == "MAINTENANCE"
    assert snapshot(shop) == before


@pytest.mark.parametrize("uid_attr,allow_admin,expected", [
    ("user_id", True, 503), ("admin_id", False, 503), ("admin_id", True, 201)])
def test_maintenance_bypass_requires_authenticated_admin(shop, uid_attr, allow_admin, expected):
    uid = getattr(shop, uid_attr)
    shop.db.get_or_create_wallet(uid)
    shop.db.get_conn().execute("UPDATE wallets SET balance_coin=1000 WHERE user_id=?", (uid,))
    client, headers = shop.authenticated_client(uid)
    maintenance(allow_admin=allow_admin)
    response = client.post("/api/netflix/orders/coin", headers=headers,
        json={"plan": "1m", "idempotency_key": "maintenance-admin-check"})
    assert response.status_code == expected


@pytest.mark.parametrize("method,path", [
    ("coin", "/api/netflix/orders/coin"), ("qr", "/api/netflix/payments")])
@pytest.mark.parametrize("reason", ["maintenance", "provider_paused"])
def test_existing_purchase_replays_while_new_sales_blocked(shop, method, path, reason):
    body = {"plan": "1m", "idempotency_key": f"replay-{method}-{reason}"}
    first = shop.client.post(path, headers=shop.headers, json=body)
    assert first.status_code == 201
    if reason == "maintenance":
        maintenance()
    else:
        shop.storage.set_provider_paused(True, "test-pause")
    before = snapshot(shop)
    with patch.object(shop.payments, "allocate_transfer_code",
                      side_effect=AssertionError("replay allocated a new code")):
        replay = shop.client.post(path, headers=shop.headers, json=body)
    assert replay.status_code == 200
    assert replay.get_json()["idempotent"] is True
    assert replay.get_json()["order"]["id"] == first.get_json()["order"]["id"]
    if method == "qr":
        assert replay.get_json()["payment"]["payment_id"] == first.get_json()["payment"]["payment_id"]
    assert snapshot(shop) == before


def test_conflict_is_reported_before_provider_readiness(shop):
    body = {"plan": "1m", "idempotency_key": "conflict-paused-shop"}
    assert shop.client.post("/api/netflix/orders/coin", headers=shop.headers, json=body).status_code == 201
    shop.storage.set_provider_paused(True, "test-pause")
    before = snapshot(shop)
    response = shop.client.post("/api/netflix/payments", headers=shop.headers, json=body)
    assert response.status_code == 409
    assert response.get_json()["error_code"] == "IDEMPOTENCY_CONFLICT"
    assert snapshot(shop) == before


def test_new_purchase_is_still_blocked_when_provider_paused(shop):
    shop.storage.set_provider_paused(True, "test-pause")
    before = snapshot(shop)
    response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": "1m", "idempotency_key": "new-paused-purchase"})
    assert response.status_code == 503
    assert response.get_json()["error_code"] == "SERVICE_DISABLED"
    assert snapshot(shop) == before


@pytest.mark.parametrize("path,expected_payments", [
    ("/api/netflix/orders/coin", 0), ("/api/netflix/payments", 1)])
def test_concurrent_same_key_creates_one_order(shop, path, expected_payments):
    clients = [shop.authenticated_client(shop.user_id) for _ in range(2)]
    gate = threading.Barrier(2)
    def buy(index):
        client, headers = clients[index]
        try:
            gate.wait(timeout=5)
            response = client.post(path, headers=headers, json={
                "plan": "1m", "idempotency_key": "concurrent-same-request"})
            return response.status_code, response.get_json()
        finally:
            shop.db.close_conn()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(buy, range(2)))
    assert sorted(code for code, _ in responses) == [200, 201]
    assert len({data["order"]["id"] for _, data in responses}) == 1
    conn = shop.db.get_conn()
    assert conn.execute("SELECT COUNT(*) FROM netflix_orders").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM payment_orders").fetchone()[0] == expected_payments
    assert conn.execute("SELECT COUNT(*) FROM wallet_transactions WHERE type='purchase'").fetchone()[0] == (1 - expected_payments)
    assert shop.db.get_wallet_balance(shop.user_id) == (990 if expected_payments == 0 else 1000)
    assert shop.storage.get_product("1m")["provider_stock"] == 9
    assert conn.execute("SELECT COUNT(*) FROM netflix_provider_jobs").fetchone()[0] == (1 - expected_payments)


@pytest.mark.parametrize("reason,error", [
    ("maintenance", "MAINTENANCE"), ("provider_paused", "SERVICE_DISABLED")])
def test_new_renewal_is_blocked_without_writes(shop, reason, error):
    first = shop.qr("renewal-block-request")
    payment = first["payment"]
    shop.expire(payment["payment_id"])
    shop.storage.expire_pending_payments()
    if reason == "maintenance":
        maintenance()
    else:
        shop.storage.set_provider_paused(True, "test-pause")
    before = snapshot(shop)
    response = shop.client.post("/api/netflix/payments/" + payment["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 503
    assert response.get_json()["error_code"] == error
    assert snapshot(shop) == before


@pytest.mark.parametrize("reason", ["maintenance", "provider_paused"])
def test_existing_renewal_replays_while_new_sales_blocked(shop, reason):
    first = shop.qr("renewal-replay-request")
    renewed = shop.renew(first["payment"])
    if reason == "maintenance":
        maintenance()
    else:
        shop.storage.set_provider_paused(True, "test-pause")
    before = snapshot(shop)
    response = shop.client.post("/api/netflix/payments/" + first["payment"]["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 200
    assert response.get_json()["payment"]["payment_id"] == renewed["payment_id"]
    assert snapshot(shop) == before


def test_enabling_maintenance_during_checkout_does_not_invert_locks(shop):
    """The settings writer must wait for checkout's DB lock, not vice versa."""
    from locket import site_settings
    from locket.netflix import service

    writer_waiting = threading.Event()
    original_write = site_settings._write
    original_guard = service.creation_block
    writer = None

    def write_setting(key, value):
        writer_waiting.set()
        return original_write(key, value)

    def enable_maintenance():
        try:
            # Keep the regression deterministic and fast if lock ordering breaks.
            shop.db.get_conn().execute("PRAGMA busy_timeout=3000")
            return site_settings.set_maintenance({"enabled": True})
        finally:
            shop.db.close_conn()

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        def guard(user):
            nonlocal writer
            assert shop.db.get_conn().in_transaction
            writer = pool.submit(enable_maintenance)
            assert writer_waiting.wait(timeout=5)
            return original_guard(user)

        with patch.object(site_settings, "_write", side_effect=write_setting), \
             patch.object(service, "creation_block", side_effect=guard):
            response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
                json={"plan": "1m", "idempotency_key": "maintenance-lock-order"})
            assert response.status_code == 201
            assert writer.result(timeout=5)["enabled"] is True
    assert site_settings.get_maintenance()["enabled"] is True
