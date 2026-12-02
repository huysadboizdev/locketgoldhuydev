import concurrent.futures
import hashlib
import hmac
import json
import threading
import time
from unittest.mock import Mock, patch

import pytest
from netflix_test_support import shop


def test_checkout_auth_and_ownership(shop):
    first = shop.qr()
    payment = shop.db.get_payment_order_by_id(first["payment"]["payment_id"])
    assert payment["service_type"] == "netflix"
    assert first["order"]["status"] == "awaiting_payment"
    assert shop.client.post("/api/netflix/payments", headers={"Authorization": shop.headers["Authorization"]}, json={}).status_code == 403
    client, headers = shop.authenticated_client(shop.other_id)
    assert client.get(f"/api/netflix/orders/{first['order']['id']}", headers=headers).status_code == 404


def test_qr_replay_does_not_allocate_another_transfer_code(shop):
    first = shop.qr("replay-with-full-pool")
    with patch.object(shop.payments, "allocate_transfer_code", side_effect=shop.payments.PaymentCodePoolExhaustedError):
        response = shop.client.post("/api/netflix/payments", headers=shop.headers,
            json={"plan": "1m", "idempotency_key": "replay-with-full-pool"})
    assert response.status_code == 200
    assert response.get_json()["payment"]["payment_id"] == first["payment"]["payment_id"]
    assert response.get_json()["idempotent"] is True


def test_transfer_allocation_is_inside_create_and_renew_transaction(shop):
    allocate = shop.payments.allocate_transfer_code

    def checked(*args, **kwargs):
        assert shop.db.get_conn().in_transaction, "transfer allocation requires the payment write lock"
        return allocate(*args, **kwargs)

    with patch.object(shop.payments, "allocate_transfer_code", side_effect=checked):
        first = shop.qr()
        shop.renew(first["payment"])


def test_concurrent_checkouts_do_not_share_transfer_code(shop):
    clients = [shop.authenticated_client(uid) for uid in (shop.user_id, shop.other_id)]
    gate = threading.Barrier(2)

    def buy(index):
        client, headers = clients[index]
        try:
            gate.wait(timeout=5)
            response = client.post("/api/netflix/payments", headers=headers,
                json={"plan": "1m", "idempotency_key": f"parallel-{index}"})
            assert response.status_code == 201, response.get_json()
            return response.get_json()
        finally:
            shop.db.close_conn()

    with patch.object(shop.payments.secrets, "randbelow", return_value=42):
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            first, second = list(pool.map(buy, range(2)))
    assert first["payment"]["transfer_code"] != second["payment"]["transfer_code"]
    status, _ = shop.payments.confirm_payment(first["payment"]["payment_id"], "BANK_FIRST")
    assert status == "ok"
    assert shop.db.get_payment_order_by_id(second["payment"]["payment_id"])["status"] == "pending"


def test_renew_replay_works_with_full_pool(shop):
    first = shop.qr()
    renewed = shop.renew(first["payment"])
    with patch.object(shop.payments, "allocate_transfer_code", side_effect=shop.payments.PaymentCodePoolExhaustedError):
        response = shop.client.post("/api/netflix/payments/" + first["payment"]["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 200
    assert response.get_json()["payment"]["payment_id"] == renewed["payment_id"]


def test_renew_full_pool_rolls_back(shop):
    first = shop.qr()
    shop.expire(first["payment"]["payment_id"])
    with patch.object(shop.payments, "allocate_transfer_code", side_effect=shop.payments.PaymentCodePoolExhaustedError):
        response = shop.client.post("/api/netflix/payments/" + first["payment"]["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 503
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM payment_orders").fetchone()[0] == 1
    assert not shop.db.get_conn().in_transaction


def test_coin_replay_debits_only_once(shop):
    for _ in range(2):
        response = shop.client.post("/api/netflix/orders/coin", headers=shop.headers,
            json={"plan": "1m", "idempotency_key": "same-coin-attempt"})
        assert response.status_code in (200, 201)
    assert shop.db.get_conn().execute("SELECT balance_coin FROM wallets WHERE user_id=?", (shop.user_id,)).fetchone()[0] == 990
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM wallet_transactions").fetchone()[0] == 1


def test_paid_old_qr_after_renewal_enqueues_one_order(shop):
    first = shop.qr()
    shop.renew(first["payment"])
    for _ in range(2):
        status, _ = shop.payments.confirm_payment(first["payment"]["payment_id"], "TEST_LATE_BANK", recover_expired=True)
        assert status in ("ok", "already_paid")
    shop.storage.recover_paid_payments()
    order = shop.storage.get_order(first["order"]["id"])
    assert order["status"] == "queued"
    assert order["settled_payment_order_id"] == first["payment"]["payment_id"]
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM netflix_provider_jobs").fetchone()[0] == 1


def test_multi_renew_replay_returns_latest_payment(shop):
    first = shop.qr()
    second = shop.renew(first["payment"])
    third = shop.renew(second)
    response = shop.client.post("/api/netflix/payments/" + first["payment"]["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 200
    assert response.get_json()["payment"]["payment_id"] == third["payment_id"]
    assert response.get_json()["order"]["id"] == first["order"]["id"]


def test_recover_paid_ancestor_after_commit_before_enqueue(shop):
    first = shop.qr()
    shop.renew(shop.renew(first["payment"]))
    assert shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "CRASH_BANK", recover_expired=True)[0] == "ok"
    assert shop.storage.recover_paid_payments() == 1
    assert shop.storage.recover_paid_payments() == 0
    assert shop.storage.get_order(first["order"]["id"])["status"] == "queued"


def test_no_new_renewal_after_ancestor_is_paid(shop):
    first = shop.qr()
    shop.renew(first["payment"])
    shop.payments.confirm_payment(first["payment"]["payment_id"], "PAID_ANCESTOR", recover_expired=True)
    response = shop.client.post("/api/netflix/payments/" + first["payment"]["payment_code"] + "/renew", headers=shop.headers)
    assert response.status_code == 409


def send_webhook(shop, payment, bank_id):
    payload = json.dumps({"id": bank_id, "transferType": "in", "transferAmount": 10000,
        "accountNumber": "TESTACCOUNT", "content": payment["transfer_code"],
        "transactionDate": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())}).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(b"test-only-webhook-secret", timestamp.encode() + b"." + payload, hashlib.sha256).hexdigest()
    return shop.client.post("/api/payment/webhook", data=payload, content_type="application/json",
        headers={"X-SePay-Timestamp": timestamp, "X-SePay-Signature": "sha256=" + signature})


def test_two_paid_qrs_keep_one_key_and_expose_review_to_admin(shop):
    first = shop.qr()
    renewed = shop.renew(first["payment"])
    assert send_webhook(shop, first["payment"], 901).status_code == 200
    assert send_webhook(shop, renewed, 902).status_code == 200
    assert send_webhook(shop, first["payment"], 901).status_code == 200
    from locket.netflix.worker import NetflixWorker
    worker = NetflixWorker()
    worker.client = Mock()
    worker.client.buy.return_value = {"order_id": 9, "trans_id": "TEST_PROVIDER", "keys": ["KEY-PRIVATE-TEST"]}
    assert worker.run_once() is True
    assert worker.run_once() is False
    admin, headers = shop.authenticated_client(shop.admin_id)
    item = admin.get("/api/admin/netflix/orders", headers=headers).get_json()["items"][0]
    assert {p["bank_transaction_id"] for p in item["payment_review"]["payments"]} == {"SEPAY_901", "SEPAY_902"}
    assert "KEY-PRIVATE-TEST" not in json.dumps(item)
    detail = shop.client.get(f"/api/netflix/orders/{first['order']['id']}", headers=shop.headers).get_json()["order"]
    assert detail["key"] == "KEY-PRIVATE-TEST"
    assert detail["payment"]["status"] == "paid"
    assert "key" not in shop.client.get("/api/netflix/orders", headers=shop.headers).get_json()["items"][0]
    assert worker.client.buy.call_count == 1


@pytest.mark.parametrize("terminal", ["completed", "refunded"])
def test_payment_replay_does_not_reopen_terminal_order(shop, terminal):
    first = shop.qr()
    shop.payments.confirm_payment(first["payment"]["payment_id"], "TERMINAL_BANK")
    shop.db.get_conn().execute("UPDATE netflix_orders SET status=? WHERE id=?", (terminal, first["order"]["id"]))
    shop.payments.confirm_payment(first["payment"]["payment_id"], "TERMINAL_BANK")
    assert shop.storage.get_order(first["order"]["id"])["status"] == terminal


def test_migration_backfill_is_repeatable_and_keeps_keys_and_ledger(shop):
    first = shop.qr()
    shop.renew(first["payment"])
    shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "HISTORIC_BANK", recover_expired=True)
    shop.db.get_conn().execute("UPDATE netflix_orders SET status='completed' WHERE id=?", (first["order"]["id"],))
    shop.db.get_conn().execute("INSERT INTO netflix_order_keys(order_id,key_ciphertext,created_at) VALUES(?,?,?)", (first["order"]["id"], "unchanged-ciphertext", time.time()))
    for _ in range(2):
        shop.storage.migrate(shop.db.get_conn())
    order = shop.storage.get_order(first["order"]["id"])
    assert order["settled_payment_order_id"] == first["payment"]["payment_id"]
    assert order["status"] == "completed"
    assert shop.storage.get_ciphertext(order["id"]) == "unchanged-ciphertext"
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM wallet_transactions").fetchone()[0] == 0
