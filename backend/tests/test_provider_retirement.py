"""Retire old catalog entries while keeping historical/manual orders intact."""

from unittest.mock import Mock, patch

from netflix_test_support import shop


def old_plan(shop, slug):
    return shop.db.create_plan(name="Old supplier", slug=slug, duration_days=365,
        activation_provider="lunakey", provider_category="yearly")


def test_retirement_dry_run_and_apply_preserve_history_and_manual_plan(shop):
    from retire_lunakey import retire
    unused = old_plan(shop, "old-unused")
    historical = old_plan(shop, "old-history")
    manual = shop.db.create_plan(name="Manual", slug="keep-manual", activation_provider="manual_locket_pro", duration_days=47, price_vnd=73000)
    order_id = shop.db.create_activation_order(shop.user_id, historical,
        locket_username="fixture-user", initial_status="completed")
    conn = shop.db.get_conn()
    preview = retire(conn)
    assert preview["deletable_ids"] == [unused]
    assert preview["archived_ids"] == [historical]
    assert shop.db.get_plan_by_id(unused)["is_active"] == 1
    applied = retire(conn, apply=True)
    assert applied["applied"] is True
    assert shop.db.get_plan_by_id(unused) is None
    assert shop.db.get_plan_by_id(historical)["is_active"] == 0
    assert shop.db.get_plan_by_id(manual)["is_active"] == 1
    assert shop.db.get_activation_order_by_id(order_id)["plan_name_snapshot"] == "Old supplier"
    assert retire(conn, apply=True)["applied"] is True


def test_retirement_refuses_unsettled_paid_orders(shop):
    from retire_lunakey import retire
    plan_id = old_plan(shop, "old-paid")
    order_id = shop.db.create_activation_order(shop.user_id, plan_id,
        locket_username="fixture-unsettled", initial_status="paid")
    report = retire(shop.db.get_conn(), apply=True)
    assert report["applied"] is False
    assert report["blocking_order_ids"] == [order_id]
    assert shop.db.get_plan_by_id(plan_id)["is_active"] == 1


def test_retirement_refuses_a_live_unpaid_qr_but_keeps_expired_history(shop):
    from retire_lunakey import retire
    plan_id = old_plan(shop, "old-awaiting")
    payment_id = shop.db.create_payment_order("OLD-QRFIX", shop.user_id,
        "plan_purchase", 10000, plan_id=plan_id)
    order_id = shop.db.create_activation_order(shop.user_id, plan_id, payment_method="qr",
        payment_order_id=payment_id, locket_username="fixture-qr")
    assert retire(shop.db.get_conn())["blocking_order_ids"] == [order_id]
    shop.db.get_conn().execute("UPDATE payment_orders SET status='expired' WHERE id=?", (payment_id,))
    report = retire(shop.db.get_conn(), apply=True)
    assert report["applied"] is True and report["blocking_order_ids"] == []
    assert shop.db.get_activation_order_by_id(order_id)["status"] == "awaiting_payment"


def test_old_worker_never_starts_or_claims_when_provider_disabled(shop, monkeypatch):
    from locket.provider_worker import ProviderWorker
    monkeypatch.setenv("LUNAKEY_ENABLED", "0")
    monkeypatch.setenv("LUNAKEY_WORKER_ENABLED", "1")
    worker = ProviderWorker()
    with patch("locket.provider_worker.threading.Thread") as thread:
        assert worker.start() is False
        thread.assert_not_called()
    worker._maintenance = Mock()
    assert worker.tick("disabled-fixture-owner") is False
    worker._maintenance.assert_not_called()


def test_retired_expired_qr_cannot_be_renewed_into_new_old_provider_debt(shop, monkeypatch):
    from locket.public import bp
    from retire_lunakey import retire
    shop.app.register_blueprint(bp)
    plan_id = old_plan(shop, "old-renewal-fixture")
    payment_id = shop.db.create_payment_order("OLD-RENEW-FIX", shop.user_id,
        "plan_purchase", 10000, plan_id=plan_id)
    shop.db.create_activation_order(shop.user_id, plan_id, payment_method="qr",
        payment_order_id=payment_id, locket_username="old-renewal")
    shop.db.get_conn().execute("UPDATE payment_orders SET status='expired' WHERE id=?", (payment_id,))
    assert retire(shop.db.get_conn(), apply=True)["applied"] is True
    monkeypatch.setenv("LUNAKEY_ENABLED", "0")
    response = shop.client.post("/api/payments/OLD-RENEW-FIX/renew", headers=shop.headers)
    assert response.status_code == 503, response.get_json()
    assert response.get_json()["error"] == "provider_disabled"
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM payment_orders").fetchone()[0] == 1


def test_coupon_scope_is_not_broadened_by_removing_its_only_old_plan(shop):
    from retire_lunakey import retire
    plan_id = old_plan(shop, "old-coupon-scope")
    conn = shop.db.get_conn()
    import time
    now = time.time()
    cursor = conn.execute("""INSERT INTO coupons(code,normalized_code,name,discount_type,discount_value,is_active,created_at,updated_at)
        VALUES('OLDONLY','OLDONLY','Old only','percent',10,1,?,?)""", (now, now))
    coupon_id = cursor.lastrowid
    conn.execute("INSERT INTO coupon_plan_rules(coupon_id,plan_id) VALUES(?,?)", (coupon_id, plan_id))
    report = retire(conn, apply=True)
    assert report["archived_ids"] == [plan_id]
    assert conn.execute("SELECT plan_id FROM coupon_plan_rules WHERE coupon_id=?", (coupon_id,)).fetchone()[0] == plan_id
