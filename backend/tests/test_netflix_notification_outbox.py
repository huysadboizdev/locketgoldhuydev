"""Offline financial/event atomicity and delivery fencing checks."""

import concurrent.futures
import importlib
import importlib.util
import json
import sqlite3
import threading
import time

import pytest

from netflix_test_support import shop


@pytest.fixture
def telegram_shop(shop, monkeypatch):
    monkeypatch.setenv("TELEGRAM_NOTIFICATIONS_ENABLED", "1")
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "1")
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_DELIVERED", "1")
    monkeypatch.setenv("NETFLIX_TELEGRAM_WORKER_ENABLED", "0")
    return shop


def events(shop):
    exists = shop.db.get_conn().execute("SELECT 1 FROM sqlite_master WHERE name='netflix_notification_events'").fetchone()
    assert exists, "Netflix notification outbox must be migrated"
    return [dict(row) for row in shop.db.get_conn().execute("SELECT * FROM netflix_notification_events ORDER BY id")]


def outbox_module():
    assert importlib.util.find_spec("locket.netflix.notification_outbox"), "durable notification outbox is required"
    return importlib.import_module("locket.netflix.notification_outbox")


def buy(shop, key="telegram-coin-purchase"):
    response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": "1m", "idempotency_key": key})
    assert response.status_code in (200, 201), response.get_json()
    return response.get_json()["order"]


def test_unpaid_qr_never_creates_a_paid_notification(telegram_shop):
    telegram_shop.qr()
    assert events(telegram_shop) == []


def test_coin_purchase_and_replay_create_one_paid_event(telegram_shop):
    order = buy(telegram_shop)
    buy(telegram_shop)
    rows = events(telegram_shop)
    assert len(rows) == 1
    assert (rows[0]["order_id"], rows[0]["event_type"], rows[0]["status"]) == (order["id"], "paid", "pending")
    payload = json.loads(rows[0]["payload_json"])
    assert payload["order_code"] == order["order_code"]
    assert payload["amount_vnd"] == 10000
    assert payload["coin_amount"] == 10
    assert payload["payment_method"] == "coin"
    assert telegram_shop.db.get_wallet_balance(telegram_shop.user_id) == 990


def test_qr_confirmation_replay_creates_one_paid_event(telegram_shop):
    shop = telegram_shop
    first = shop.qr()
    payment = first["payment"]
    assert shop.payments.confirm_payment(payment["payment_id"], "OFFLINE_BANK")[0] == "ok"
    assert shop.payments.confirm_payment(payment["payment_id"], "OFFLINE_BANK")[0] == "already_paid"
    rows = events(shop)
    assert len(rows) == 1 and rows[0]["event_type"] == "paid"
    assert json.loads(rows[0]["payload_json"])["transfer_code"] == payment["transfer_code"]


def test_qr_payment_commit_already_contains_notification_before_enqueue(telegram_shop):
    shop = telegram_shop
    first = shop.qr()
    payment = first["payment"]
    assert shop.db.confirm_payment_order_tx(payment["payment_id"], "ATOMIC_QR_BANK")[0] == "ok"
    assert shop.storage.get_order(first["order"]["id"])["status"] == "awaiting_payment"
    rows = events(shop)
    assert len(rows) == 1 and rows[0]["event_type"] == "paid"
    assert json.loads(rows[0]["payload_json"])["transfer_code"] == payment["transfer_code"]


def test_disabled_qr_at_payment_time_stays_skipped_after_recovery(telegram_shop, monkeypatch):
    shop = telegram_shop
    first = shop.qr()
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "0")
    assert shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "DISABLED_QR_BANK")[0] == "ok"
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "1")
    shop.storage.recover_paid_payments()
    assert len(events(shop)) == 1
    assert events(shop)[0]["status"] == "skipped"


def test_failed_notification_insert_rolls_back_qr_confirmation(telegram_shop):
    shop = telegram_shop
    first = shop.qr()
    events(shop)
    shop.db.get_conn().execute("""CREATE TRIGGER reject_qr_event BEFORE INSERT ON netflix_notification_events
        BEGIN SELECT RAISE(ABORT, 'offline QR event insert failure'); END""")
    status, _ = shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "ROLLBACK_QR_BANK")
    assert status == "error"
    assert shop.db.get_payment_order_by_id(first["payment"]["payment_id"])["status"] == "pending"
    assert events(shop) == []


def test_renewed_qr_recovery_does_not_duplicate_paid_event(telegram_shop):
    shop = telegram_shop
    first = shop.qr()
    old = first["payment"]
    shop.renew(old)
    shop.payments.confirm_payment(old["payment_id"], "OFFLINE_LATE_BANK", recover_expired=True)
    shop.storage.recover_paid_payments()
    shop.storage.recover_paid_payments()
    rows = events(shop)
    assert len(rows) == 1 and rows[0]["order_id"] == first["order"]["id"]
    assert json.loads(rows[0]["payload_json"])["transfer_code"] == old["transfer_code"]


def test_completed_job_creates_one_delivered_event_without_key(telegram_shop):
    shop = telegram_shop
    order = buy(shop)
    job = shop.storage.claim_job()
    assert shop.storage.complete_job(job["id"], job["lease_token"], {"trans_id": "OFFLINE_PROVIDER"}, "secret-ciphertext")
    assert not shop.storage.complete_job(job["id"], job["lease_token"], {}, "secret-ciphertext")
    rows = events(shop)
    assert [row["event_type"] for row in rows] == ["paid", "delivered"]
    assert rows[1]["order_id"] == order["id"]
    assert "secret-ciphertext" not in rows[1]["payload_json"]
    assert "key_ciphertext" not in json.loads(rows[1]["payload_json"])


def test_admin_reconciliation_creates_one_delivery_event(telegram_shop):
    shop = telegram_shop
    order = buy(shop)
    assert shop.storage.reconcile_complete(order["id"], {"trans_id": "OFFLINE_RECONCILE"}, "encrypted-key")
    assert shop.storage.reconcile_complete(order["id"], {}, "encrypted-key") is None
    assert [row["event_type"] for row in events(shop)] == ["paid", "delivered"]


def test_failed_event_insert_rolls_back_coin_purchase(telegram_shop):
    shop = telegram_shop
    events(shop)
    shop.db.get_conn().execute("""CREATE TRIGGER reject_event BEFORE INSERT ON netflix_notification_events
        BEGIN SELECT RAISE(ABORT, 'offline notification insert failure'); END""")
    with pytest.raises(sqlite3.IntegrityError):
        shop.storage.checkout(shop.user_id, "1m", "coin", "atomic-event-failure", before_create=lambda: None)
    assert shop.db.get_wallet_balance(shop.user_id) == 1000
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM netflix_orders").fetchone()[0] == 0
    assert shop.storage.get_product("1m")["provider_stock"] == 10


def test_migration_never_backfills_historical_notifications(telegram_shop):
    shop = telegram_shop
    order = buy(shop)
    events(shop)
    shop.db.get_conn().execute("DELETE FROM netflix_notification_events")
    shop.storage.migrate(shop.db.get_conn())
    shop.storage.migrate(shop.db.get_conn())
    assert events(shop) == []
    assert shop.storage.get_order(order["id"])["status"] == "queued"


def test_disabled_event_is_not_sent_after_reenabling(telegram_shop, monkeypatch):
    shop = telegram_shop
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "0")
    buy(shop)
    assert events(shop)[0]["status"] == "skipped"
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "1")
    buy(shop)
    buy(shop, "new-enabled-purchase")
    assert [row["status"] for row in events(shop)] == ["skipped", "pending"]


def test_customer_snapshot_is_immutable_and_whitelisted(telegram_shop):
    shop = telegram_shop
    buy(shop)
    payload = events(shop)[0]["payload_json"]
    shop.db.get_conn().execute("UPDATE users SET display_name='Changed later' WHERE id=?", (shop.user_id,))
    assert events(shop)[0]["payload_json"] == payload
    assert json.loads(payload)["customer_name"] == "Buyer"
    assert not {"key", "key_ciphertext", "api_secret", "password_hash", "email"}.intersection(json.loads(payload))


def test_two_workers_can_only_claim_an_event_once(telegram_shop):
    shop = telegram_shop
    buy(shop)
    events(shop)
    outbox = outbox_module()
    barrier = threading.Barrier(2)

    def claim(_):
        try:
            barrier.wait(timeout=5)
            return outbox.claim()
        finally:
            shop.db.close_conn()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        claimed = list(pool.map(claim, range(2)))
    assert sum(item is not None for item in claimed) == 1
    assert events(shop)[0]["attempt_count"] == 1


def test_crashed_sender_becomes_unclear_and_is_not_replayed(telegram_shop):
    shop = telegram_shop
    buy(shop)
    outbox = outbox_module()
    now = time.time() + 1
    claimed = outbox.claim(now=now, lease_seconds=30)
    assert outbox.claim(now=now + 31) is None
    assert events(shop)[0]["status"] == "unclear"
    assert not outbox.finish(claimed["id"], claimed["lease_token"], {"status": "sent", "message_id": 101}, now=now + 32)


def test_known_rejection_retries_later_and_saves_acknowledgement(telegram_shop):
    shop = telegram_shop
    buy(shop)
    outbox = outbox_module()
    now = time.time() + 1
    first = outbox.claim(now=now)
    assert outbox.finish(first["id"], first["lease_token"], {"status": "retry", "error_code": "rate_limited", "retry_after": 30}, now=now)
    assert outbox.claim(now=now + 29) is None
    second = outbox.claim(now=now + 31)
    assert second["attempt_count"] == 2
    assert outbox.finish(second["id"], second["lease_token"], {"status": "sent", "message_id": 202}, now=now + 31)
    row = events(shop)[0]
    assert row["status"] == "sent" and row["telegram_message_id"] == 202
    assert outbox.claim(now=now + 100) is None


def test_no_sent_state_without_valid_message_id(telegram_shop):
    shop = telegram_shop
    buy(shop)
    outbox = outbox_module()
    claimed = outbox.claim()
    assert outbox.finish(claimed["id"], claimed["lease_token"], {"status": "sent", "message_id": None})
    assert events(shop)[0]["status"] == "unclear"


def test_delivered_notification_waits_for_paid_event(telegram_shop):
    shop = telegram_shop
    order = buy(shop)
    shop.storage.reconcile_complete(order["id"], {}, "encrypted-key")
    outbox = outbox_module()
    first = outbox.claim()
    assert first["event_type"] == "paid"
    assert outbox.claim() is None
    outbox.finish(first["id"], first["lease_token"], {"status": "sent", "message_id": 303})
    assert outbox.claim()["event_type"] == "delivered"


def test_retry_limit_stops_sending(telegram_shop):
    shop = telegram_shop
    buy(shop)
    outbox = outbox_module()
    now = time.time() + 1
    for attempt in range(3):
        claimed = outbox.claim(now=now, max_attempts=3)
        assert claimed
        outbox.finish(claimed["id"], claimed["lease_token"], {"status": "retry", "error_code": "connect_timeout", "retry_after": 1}, now=now, max_attempts=3)
        now += 2
    assert outbox.claim(now=now, max_attempts=3) is None
    assert events(shop)[0]["status"] == "failed"


def test_admin_status_exposes_safe_delivery_state(telegram_shop):
    shop = telegram_shop
    buy(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    response = client.get("/api/admin/netflix/status", headers=headers)
    assert response.status_code == 200
    body = response.get_json()
    assert "notifications" in body, "Admin Netflix must expose Telegram delivery state"
    assert body["notifications"]["counts"]["pending"] == 1
    assert "payload_json" not in json.dumps(body["notifications"])
