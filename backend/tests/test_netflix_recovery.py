"""Integration checks for historical data and payment/stock races."""
import concurrent.futures
import sqlite3
import threading
import time
from unittest.mock import patch

import pytest
from netflix_test_support import shop


def test_backup_of_old_schema_recovers_without_touching_ledger_or_key(shop, tmp_path, monkeypatch):
    paid = shop.qr("historical-paid-order")
    old = paid["payment"]
    shop.renew(old)
    shop.db.confirm_payment_order_tx(old["payment_id"], "BACKUP_BANK", recover_expired=True)
    expired = shop.qr("historical-stock-order")
    shop.expire(expired["payment"]["payment_id"])
    shop.payments.allocate_transfer_code()
    balance = shop.db.get_conn().execute("SELECT balance_coin FROM wallets WHERE user_id=?", (shop.user_id,)).fetchone()[0]
    copied = tmp_path / "backup.sqlite"
    with sqlite3.connect(copied) as conn:
        shop.db.get_conn().backup(conn)
        conn.execute("ALTER TABLE netflix_orders DROP COLUMN settled_payment_order_id")
        conn.execute("ALTER TABLE netflix_products DROP COLUMN provider_stock_deficit")
    shop.db.close_conn()
    monkeypatch.setenv("LOCKET_DB", str(copied))
    for _ in range(2):
        shop.storage.migrate(shop.db.get_conn())
        shop.storage.expire_pending_payments()
        shop.storage.recover_paid_payments()
    assert shop.storage.get_order(paid["order"]["id"])["status"] == "queued"
    assert shop.storage.get_order(expired["order"]["id"])["status"] == "cancelled"
    assert shop.storage.get_product("1m")["provider_stock"] == 9
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM netflix_provider_jobs").fetchone()[0] == 1
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM wallet_transactions").fetchone()[0] == 0
    assert shop.db.get_conn().execute("SELECT balance_coin FROM wallets WHERE user_id=?", (shop.user_id,)).fetchone()[0] == balance
    assert shop.db.get_payment_order_by_id(old["payment_id"])["bank_transaction_id"] == "BACKUP_BANK"


def test_renew_racing_confirmation_still_has_one_fulfillment(shop):
    first = shop.qr()
    old = first["payment"]
    shop.expire(old["payment_id"])
    gate = threading.Barrier(2)

    def confirm():
        try:
            gate.wait(timeout=5)
            return shop.payments.confirm_payment(old["payment_id"], "RACE_BANK", recover_expired=True)[0]
        finally:
            shop.db.close_conn()

    def renew():
        try:
            gate.wait(timeout=5)
            return shop.client.post("/api/netflix/payments/" + old["payment_code"] + "/renew", headers=shop.headers).status_code
        finally:
            shop.db.close_conn()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        confirm_future = pool.submit(confirm)
        renew_future = pool.submit(renew)
        assert confirm_future.result() == "ok"
        assert renew_future.result() in (200, 409)
    shop.storage.recover_paid_payments()
    assert shop.storage.get_order(first["order"]["id"])["status"] == "queued"
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM netflix_provider_jobs").fetchone()[0] == 1
    assert shop.storage.get_product("1m")["provider_stock"] == 9


def test_cancel_racing_renewal_does_not_release_the_new_reservation(shop):
    first = shop.qr()
    old = first["payment"]
    shop.expire(old["payment_id"])
    gate = threading.Barrier(2)
    clients = [shop.authenticated_client(shop.user_id) for _ in range(2)]

    def request(index):
        client, headers = clients[index]
        try:
            gate.wait(timeout=5)
            action = "cancel" if index == 0 else "renew"
            return client.post("/api/netflix/payments/" + old["payment_code"] + "/" + action, headers=headers).status_code
        finally:
            shop.db.close_conn()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(request, range(2))) == [200, 200]
    assert shop.storage.get_product("1m")["provider_stock"] == 9
    assert shop.storage.get_order(first["order"]["id"])["stock_reserved"] == 1


@pytest.mark.parametrize("changed_field,changed_value", [("user_id", 2), ("service_type", "spotify"), ("amount_vnd", 20000)])
def test_recovery_does_not_cross_payment_ownership_service_or_amount(shop, changed_field, changed_value):
    first = shop.qr()
    shop.db.get_conn().execute(f"UPDATE payment_orders SET {changed_field}=?,status='paid',paid_at=? WHERE id=?",
        (changed_value, time.time(), first["payment"]["payment_id"]))
    assert shop.storage.enqueue_paid_payment(first["payment"]["payment_id"]) is None
    assert shop.storage.recover_paid_payments() == 0
    assert shop.storage.get_order(first["order"]["id"])["status"] == "awaiting_payment"


def test_an_expired_payment_is_not_accepted_without_bank_time_recovery(shop):
    first = shop.qr()
    shop.renew(first["payment"])
    assert shop.payments.confirm_payment(first["payment"]["payment_id"], "TOO_LATE_BANK")[0] == "expired"
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM netflix_provider_jobs").fetchone()[0] == 0


def test_factory_registers_netflix_routes_without_starting_workers(shop, tmp_path, monkeypatch):
    for name in ("NETFLIX_WORKER_ENABLED", "LUNAKEY_WORKER_ENABLED", "SPOTIFY_COMPLETION_WORKER_ENABLED"):
        monkeypatch.setenv(name, "0")
    monkeypatch.setenv("REVIEW_STORAGE_ROOT", str(tmp_path / "reviews"))
    monkeypatch.setenv("CREATOR_STORAGE_ROOT", str(tmp_path / "creators"))
    from locket import create_app
    with patch("locket.provision_admin_user"), patch("locket.AccountRotator") as rotator:
        rotator.return_value.list_ids.return_value = []
        app = create_app()
    response = app.test_client().get("/api/netflix/products")
    assert response.status_code == 200
    assert response.get_json()["data"]["enabled"] is False
    assert app.netflix_worker._thread is None
