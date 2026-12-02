"""Offline sender lifecycle checks against a real temporary SQLite outbox."""

import importlib
import importlib.util
from unittest.mock import Mock

from flask import Flask
import pytest

from netflix_test_support import shop


@pytest.fixture
def sending_shop(shop, monkeypatch):
    from locket.netflix import telegram

    for name in ("TELEGRAM_NOTIFICATIONS_ENABLED", "TELEGRAM_NOTIFY_NETFLIX_PAID", "TELEGRAM_NOTIFY_NETFLIX_DELIVERED"):
        monkeypatch.setenv(name, "1")
    monkeypatch.setenv("NETFLIX_TELEGRAM_WORKER_ENABLED", "0")
    monkeypatch.setattr(telegram, "can_deliver", Mock(return_value=True))
    monkeypatch.setattr(telegram, "send_event", Mock(return_value={"status": "sent", "message_id": 101}))
    return shop, telegram


def worker_class():
    assert importlib.util.find_spec("locket.netflix.notification_worker"), "an independent Telegram worker is required"
    return importlib.import_module("locket.netflix.notification_worker").NetflixNotificationWorker


def buy(shop):
    response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": "1m", "idempotency_key": "offline-notification-worker"})
    assert response.status_code == 201
    return response.get_json()["order"]["id"]


def row(shop):
    return dict(shop.db.get_conn().execute("SELECT * FROM netflix_notification_events ORDER BY id LIMIT 1").fetchone())


def test_worker_delivers_once_and_keeps_acknowledgement(sending_shop):
    shop, telegram = sending_shop
    buy(shop)
    worker = worker_class()()
    assert worker.run_once() is True
    assert worker.run_once() is False
    telegram.send_event.assert_called_once()
    assert row(shop)["status"] == "sent"
    assert row(shop)["telegram_message_id"] == 101
    assert shop.db.get_wallet_balance(shop.user_id) == 990


def test_network_call_never_holds_a_database_transaction(sending_shop):
    shop, telegram = sending_shop
    buy(shop)

    def send(payload):
        assert not shop.db.get_conn().in_transaction
        return {"status": "sent", "message_id": 202}

    telegram.send_event.side_effect = send
    assert worker_class()().run_once() is True


def test_uncertain_transport_is_not_sent_twice(sending_shop):
    shop, telegram = sending_shop
    buy(shop)
    telegram.send_event.return_value = {"status": "unclear", "error_code": "read_timeout"}
    worker = worker_class()()
    assert worker.run_once() is True
    assert worker.run_once() is False
    assert row(shop)["status"] == "unclear"
    telegram.send_event.assert_called_once()


def test_unexpected_sender_exception_does_not_escape_or_replay(sending_shop):
    shop, telegram = sending_shop
    buy(shop)
    telegram.send_event.side_effect = RuntimeError("contains-a-sensitive-transport-value")
    worker = worker_class()()
    assert worker.run_once() is True
    assert worker.run_once() is False
    assert row(shop)["status"] == "unclear"
    assert row(shop)["last_error_code"] == "unexpected_sender_error"
    assert "sensitive" not in str(row(shop))


def test_safe_retry_is_delayed(sending_shop):
    shop, telegram = sending_shop
    buy(shop)
    telegram.send_event.return_value = {"status": "retry", "error_code": "rate_limited", "retry_after": 30}
    worker = worker_class()()
    assert worker.run_once() is True
    assert worker.run_once() is False
    assert row(shop)["status"] == "pending"
    assert row(shop)["attempt_count"] == 1
    telegram.send_event.assert_called_once()


def test_fast_fulfillment_sends_paid_before_delivered(sending_shop):
    shop, telegram = sending_shop
    order_id = buy(shop)
    shop.storage.reconcile_complete(order_id, {}, "encrypted-test-key")
    worker = worker_class()()
    assert worker.run_once() is True
    assert worker.run_once() is True
    assert worker.run_once() is False
    assert [call.args[0]["event_type"] for call in telegram.send_event.call_args_list] == ["paid", "delivered"]
    assert all("encrypted-test-key" not in str(call) for call in telegram.send_event.call_args_list)


def test_unconfigured_transport_does_not_claim_the_event(sending_shop):
    shop, telegram = sending_shop
    buy(shop)
    telegram.can_deliver.return_value = False
    assert worker_class()().run_once() is False
    telegram.send_event.assert_not_called()
    assert row(shop)["status"] == "pending" and row(shop)["attempt_count"] == 0


def test_disabled_worker_never_starts_a_thread(sending_shop):
    worker = worker_class()()
    worker.start()
    assert worker._thread is None


def test_worker_uses_the_application_context(sending_shop):
    from flask import current_app

    shop, telegram = sending_shop
    buy(shop)
    app = Flask("offline-worker-context")
    app.config["TESTING"] = True

    def send(payload):
        assert current_app.name == "offline-worker-context"
        return {"status": "sent", "message_id": 303}

    telegram.send_event.side_effect = send
    assert worker_class()(app=app).run_once() is True
