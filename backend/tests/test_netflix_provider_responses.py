"""Provider boundary failures must stop fulfillment safely, without live purchases."""

import time
from unittest.mock import Mock, patch

import pytest

from netflix_test_support import shop


@pytest.mark.parametrize("payload", [[], ["malformed"], "malformed", 1, True])
@pytest.mark.parametrize("operation,code,unclear", [
    ("products", "invalid_products_response", False),
    ("buy", "invalid_buy_response", True),
    ("get_order", "invalid_order_response", True),
])
def test_invalid_nested_data_is_a_provider_error(shop, payload, operation, code, unclear):
    from locket.netflix.client import NetflixClient, ProviderError

    client = NetflixClient()
    with patch.object(client, "_request", return_value={"success": True, "data": payload}):
        with pytest.raises(ProviderError) as caught:
            if operation == "products":
                client.products()
            elif operation == "get_order":
                client.get_order("offline-response-check", "1m")
            else:
                getattr(client, operation)("1m", "offline-response-check")
    assert caught.value.code == code
    assert caught.value.unclear is unclear


def queued_order(shop):
    response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
        json={"plan": "1m", "idempotency_key": "offline-worker-response"})
    assert response.status_code == 201, response.get_json()
    return response.get_json()["order"]["id"]


def test_malformed_purchase_and_lookup_move_order_to_reconciliation(shop):
    from locket.netflix.client import NetflixClient
    from locket.netflix.worker import NetflixWorker

    order_id = queued_order(shop)
    worker = NetflixWorker()
    worker.client = NetflixClient()
    with patch.object(worker.client, "_request", return_value={"success": True, "data": ["malformed"]}) as request:
        assert worker.run_once() is True
        assert worker.run_once() is False
    assert request.call_count == 2  # One purchase, followed by one read-only lookup.
    assert shop.storage.get_order(order_id)["status"] == "awaiting_reconciliation"
    row = shop.db.get_conn().execute("SELECT * FROM netflix_provider_jobs WHERE order_id=?", (order_id,)).fetchone()
    assert row["status"] == "awaiting_reconciliation"
    assert row["lease_token"] is None
    assert row["attempt_count"] == 1


def test_expired_lease_at_attempt_limit_never_sends_another_purchase(shop, monkeypatch):
    from locket.netflix.worker import NetflixWorker

    order_id = queued_order(shop)
    monkeypatch.setenv("NETFLIX_MAX_ATTEMPTS", "5")
    shop.db.get_conn().execute("""UPDATE netflix_provider_jobs
        SET status='leased',attempt_count=5,lease_until=?,lease_token='expired'
        WHERE order_id=?""", (time.time() - 1, order_id))
    worker = NetflixWorker()
    worker.client = Mock()
    worker.client.buy.return_value = {"keys": ["offline-test-key"], "order_id": 99}
    assert worker.run_once() is True
    worker.client.buy.assert_not_called()
    assert shop.storage.get_order(order_id)["status"] == "awaiting_reconciliation"
    assert worker.run_once() is False


def test_unexpected_error_after_claim_is_not_replayed_automatically(shop):
    from locket.netflix.worker import NetflixWorker

    order_id = queued_order(shop)
    worker = NetflixWorker()
    worker.client = Mock()
    worker.client.buy.side_effect = RuntimeError("unexpected transport failure")
    assert worker.run_once() is True
    assert worker.run_once() is False
    worker.client.buy.assert_called_once()
    order = shop.storage.get_order(order_id)
    assert order["status"] == "awaiting_reconciliation"
    assert order["error_code"] == "unexpected_error"
    assert "transport failure" not in order["error_message"]


def test_valid_provider_purchase_is_delivered_once(shop):
    from locket.netflix.client import NetflixClient
    from locket.netflix.worker import NetflixWorker

    order_id = queued_order(shop)
    order = shop.storage.get_order(order_id)
    worker = NetflixWorker()
    worker.client = NetflixClient()
    response = {"success": True, "data": {"order": {
        "plan": "1m", "product": "netflix", "quantity": 1,
        "request_id": order["provider_request_id"], "keys": ["offline-test-key"],
        "order_id": 99, "trans_id": "offline-test-transaction",
    }}}
    with patch.object(worker.client, "_request", return_value=response) as request:
        assert worker.run_once() is True
        assert worker.run_once() is False
    request.assert_called_once()
    delivered = shop.storage.get_order(order_id)
    assert delivered["status"] == "completed"
    assert "offline-test-key" not in shop.storage.get_ciphertext(order_id)


def test_missing_order_is_still_a_read_only_not_found(shop):
    from locket.netflix.client import NetflixClient

    client = NetflixClient()
    with patch.object(client, "_request", return_value={"success": True, "data": {"order": None}}):
        assert client.get_order("offline-missing-order", "1m") is None
