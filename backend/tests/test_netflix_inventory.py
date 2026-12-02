import pytest
from netflix_test_support import shop


def test_sweep_releases_already_expired_payment_once(shop):
    first = shop.qr()
    shop.expire(first["payment"]["payment_id"])
    shop.payments.allocate_transfer_code()
    assert shop.storage.expire_pending_payments() == 1
    assert shop.storage.expire_pending_payments() == 0
    order = shop.storage.get_order(first["order"]["id"])
    assert order["status"] == "cancelled" and order["stock_reserved"] == 0
    assert shop.storage.get_product("1m")["provider_stock"] == 10


@pytest.mark.parametrize("available", [True, False])
def test_sync_then_cancel_preserves_supplier_availability(shop, available):
    shop.storage.sync_catalog([{**shop.products[0], "stock": 1}])
    first = shop.qr()
    shop.storage.sync_catalog([{**shop.products[0], "stock": 1, "available": available}])
    for _ in range(2):
        shop.payments.reject_payment(first["payment"]["payment_id"])
    product = shop.storage.get_product("1m")
    assert product["provider_stock"] == 1
    assert bool(product["provider_available"]) == available
    assert bool(shop.storage.list_products(sellable_only=True)) == available


def test_cleanup_does_not_cancel_paid_ancestor_before_recovery(shop):
    first = shop.qr()
    renewed = shop.renew(first["payment"])
    shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "LATE_PAID", recover_expired=True)
    shop.expire(renewed["payment_id"])
    assert shop.storage.expire_pending_payments() == 0
    shop.storage.recover_paid_payments()
    assert shop.storage.get_order(first["order"]["id"])["status"] == "queued"
    assert shop.storage.get_product("1m")["provider_stock"] == 9


@pytest.mark.parametrize("status", ["underpaid", "review_needed"])
def test_cleanup_preserves_payments_needing_review(shop, status):
    first = shop.qr()
    shop.expire(first["payment"]["payment_id"])
    shop.db.get_conn().execute("UPDATE payment_orders SET status=? WHERE id=?", (status, first["payment"]["payment_id"]))
    assert shop.storage.expire_pending_payments() == 0
    assert shop.storage.get_order(first["order"]["id"])["stock_reserved"] == 1


def test_status_endpoint_heals_already_expired_stock(shop):
    first = shop.qr()
    shop.expire(first["payment"]["payment_id"])
    shop.payments.allocate_transfer_code()
    response = shop.client.get("/api/netflix/payments/" + first["payment"]["payment_code"], headers=shop.headers)
    assert response.get_json()["order"]["status"] == "cancelled"
    assert shop.storage.get_product("1m")["provider_stock"] == 10


def test_cancel_never_releases_paid_stock_after_confirmation_race(shop):
    first = shop.qr()
    shop.db.confirm_payment_order_tx(first["payment"]["payment_id"], "CONFIRMED_FIRST")
    shop.storage.cancel_payment(first["payment"]["payment_id"])
    shop.storage.recover_paid_payments()
    assert shop.storage.get_product("1m")["provider_stock"] == 9
    assert shop.storage.get_order(first["order"]["id"])["status"] == "queued"


def test_cancelling_after_supplier_stock_drop_does_not_oversell(shop):
    shop.storage.sync_catalog([{**shop.products[0], "stock": 2}])
    first = shop.qr("reserve-first-unit")
    second = shop.qr("reserve-second-unit")
    shop.storage.sync_catalog([{**shop.products[0], "stock": 1}])
    shop.payments.reject_payment(first["payment"]["payment_id"])
    assert shop.storage.get_product("1m")["provider_stock"] == 0
    response = shop.client.post("/api/netflix/payments", headers=shop.headers,
        json={"plan": "1m", "idempotency_key": "no-unreserved-unit"})
    assert response.status_code == 409
    shop.payments.reject_payment(second["payment"]["payment_id"])
    assert shop.storage.get_product("1m")["provider_stock"] == 1


def test_completing_a_reserved_order_does_not_erase_the_stock_shortfall(shop):
    shop.storage.sync_catalog([{**shop.products[0], "stock": 3}])
    first, second, third = [shop.qr(f"shortfall-order-{i}") for i in range(3)]
    shop.storage.sync_catalog([{**shop.products[0], "stock": 1}])
    shop.payments.confirm_payment(first["payment"]["payment_id"], "SHORTFALL_BANK")
    job = shop.storage.claim_job()
    shop.storage.complete_job(job["id"], job["lease_token"], {}, "encrypted-test-key")
    shop.payments.reject_payment(second["payment"]["payment_id"])
    shop.payments.reject_payment(third["payment"]["payment_id"])
    assert shop.storage.get_product("1m")["provider_stock"] == 0


def test_late_paid_order_tracks_shortfall_before_another_reservation_is_cancelled(shop):
    shop.storage.sync_catalog([{**shop.products[0], "stock": 1}])
    first = shop.qr("late-payment-first")
    shop.expire(first["payment"]["payment_id"])
    shop.storage.expire_pending_payments()
    second = shop.qr("late-payment-second")
    shop.payments.confirm_payment(first["payment"]["payment_id"], "LATE_STOCK_BANK", recover_expired=True)
    shop.payments.reject_payment(second["payment"]["payment_id"])
    assert shop.storage.get_product("1m")["provider_stock"] == 0
