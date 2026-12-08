"""Purchase reviews use local snapshots only; every provider/bank call is forbidden."""
import hashlib
import json
import time
from unittest.mock import Mock, patch

import pytest

from netflix_test_support import shop


KEY_PATHS = {"coin": "/api/netflix/orders/coin", "qr": "/api/netflix/payments"}
ACTIVATION_PATHS = {"coin": "/api/orders/coin", "qr": "/api/payments/plan"}


@pytest.fixture
def review_shop(shop, monkeypatch):
    monkeypatch.setenv("PURCHASE_REVIEW_REQUIRED", "1")
    from locket.public import bp
    shop.app.register_blueprint(bp)
    shop.app.rotator = Mock()
    shop.app.rotator.list_ids.return_value = ["offline-slot"]
    shop.app.queue_manager = Mock()
    shop.app.queue_manager.call_round_robin.side_effect = AssertionError("Preview must reuse lookup")
    with patch("requests.sessions.Session.request", side_effect=AssertionError("network forbidden")), \
         patch("urllib.request.urlopen", side_effect=AssertionError("network forbidden")):
        yield shop


def manual_payload(shop, method="coin", **changes):
    pid = shop.db.create_plan(name="Locket Pro fixture", slug="review-pro-" + str(time.time_ns()),
        activation_provider="manual_locket_pro", duration_days=47, price_vnd=73000,
        features=["Tính năng do Admin công bố"])
    token = "offline-lookup-" + str(pid)
    shop.db.create_provider_lookup(hashlib.sha256(token.encode()).hexdigest(), "manual_locket_pro",
        shop.user_id, pid, "CanonicalUser", "verified-uid", json.dumps({"has_gold": False}), time.time() + 600)
    return {"source": "activation", "method": method, "plan_id": pid, "platform": "ios",
        "username": "https://locket.cam/CanonicalUser", "lookup_token": token,
        "contact_zalo": "0912 345 678", **changes}


def state(shop):
    tables = ("wallets", "wallet_transactions", "payment_orders", "activation_orders", "provider_lookups",
        "provider_jobs", "coupon_redemptions", "netflix_products", "netflix_orders", "netflix_provider_jobs")
    return {table: [tuple(r) for r in shop.db.get_conn().execute("SELECT * FROM " + table).fetchall()]
            for table in tables}


def preview(shop, body):
    response = shop.client.post("/api/checkout/review", headers=shop.headers, json=body)
    assert response.status_code == 200, response.get_json()
    assert response.headers.get("Cache-Control") == "no-store"
    return response.get_json()["review"]


def error_code(response):
    body = response.get_json()
    return body.get("error_code") or body.get("error")


def create(shop, payload, token=None, key="review-checkout-001"):
    body = {**payload, "idempotency_key": key}
    if token is not None:
        body["review_token"] = token
    paths = KEY_PATHS if payload["source"] == "keyshop" else ACTIVATION_PATHS
    return shop.client.post(paths[payload["method"]], headers=shop.headers, json=body)


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_key_preview_is_read_only_and_uses_website_recipient(review_shop, method):
    s = review_shop
    before = state(s)
    review = preview(s, {"source": "keyshop", "method": method, "plan": "1m"})
    assert state(s) == before
    assert review["source"] == "keyshop" and review["product"] == "netflix"
    assert review["duration"] == {"value": 1, "unit": "months"}
    assert review["fulfillment"] == "key_delivery"
    assert review["recipient"]["value"] == "nf_buyer" and review["recipient"]["label"]
    assert review["platform"] is None and review["contact"] == {"zalo": None, "facebook": None}
    assert (review["original_vnd"], review["discount_vnd"], review["total_vnd"], review["total_coin"]) == (10000, 0, 10000, 10)
    assert review["balance_after_coin"] == (990 if method == "coin" else None)
    assert review["expires_at"] - review["server_time"] == 180
    assert isinstance(review["features"], list) and review["notices"]


def test_locket_key_duration_keeps_days(review_shop):
    s = review_shop
    s.storage.sync_catalog([*s.products, dict(plan="review-locket-90d", product="locket", days=90,
        price=5000, stock=5, available=True)])
    s.storage.set_product("review-locket-90d", display_name="Locket 90 ngày", retail_price_vnd=12000, is_enabled=True)
    review = preview(s, {"source": "keyshop", "method": "qr", "plan": "review-locket-90d"})
    assert review["product"] == "locket" and review["duration"] == {"value": 90, "unit": "days"}


def test_pro_preview_preserves_recipient_without_using_optional_lookup(review_shop):
    s = review_shop
    payload = manual_payload(s)
    s.db.get_conn().execute("UPDATE wallets SET balance_coin=5 WHERE user_id=?", (s.user_id,))
    before = state(s)
    review = preview(s, payload)
    assert state(s) == before
    assert review["name"] == "Locket Pro fixture"
    assert review["duration"] == {"value": 47, "unit": "days"}
    assert review["fulfillment"] == "manual_contact" and review["platform"] == "ios"
    assert review["recipient"]["value"] == "https://locket.cam/CanonicalUser"
    assert review["contact"] == {"zalo": "0912345678", "facebook": None}
    assert review["features"] == ["Tính năng do Admin công bố"]
    assert review["total_coin"] == 73 and review["balance_after_coin"] == -68
    assert payload["lookup_token"] not in review["review_token"]


def test_coupon_preview_counts_expiry_without_sweeping_or_reserving(review_shop):
    from locket import coupon_service
    s = review_shop
    payload = manual_payload(s, coupon_code=" save10 ")
    cid = s.db.create_coupon("SAVE10", "Fixture", "percent", 10, usage_limit_total=1, usage_limit_per_user=1)["id"]
    pay = s.db.create_payment_order("OLD-COUPON", s.user_id, "plan_purchase", 73000, plan_id=payload["plan_id"])
    coupon_service.reserve_coupon_for_payment(s.db.get_conn(), cid, s.user_id, pay, None,
        73000, 7000, 66000, ttl_seconds=1, now=time.time() - 60)
    before = state(s)
    review = preview(s, payload)
    assert state(s) == before
    assert (review["original_vnd"], review["discount_vnd"], review["total_vnd"], review["total_coin"]) == (73000, 7000, 66000, 66)
    assert review["coupon_code"] == "SAVE10"
    s.db.get_conn().execute("UPDATE coupon_redemptions SET expires_at=?", (time.time() + 600,))
    before = state(s)
    response = s.client.post("/api/checkout/review", headers=s.headers, json=payload)
    assert response.status_code == 400 and error_code(response) == "coupon_exhausted"
    assert state(s) == before


@pytest.mark.parametrize("source", ["activation", "keyshop"])
@pytest.mark.parametrize("method", ["coin", "qr"])
@pytest.mark.parametrize("token,code", [(None, "PURCHASE_REVIEW_REQUIRED"), ("bad-token", "PURCHASE_REVIEW_INVALID")])
def test_new_creates_require_valid_review_without_side_effects(review_shop, source, method, token, code):
    s = review_shop
    payload = manual_payload(s, method) if source == "activation" else {"source": source, "method": method, "plan": "1m"}
    before = state(s)
    response = create(s, payload, token)
    assert response.status_code == 400 and error_code(response) == code, response.get_json()
    # Lookup confirmation may be consumed by creation validation; commercial state cannot change.
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert after == before


@pytest.mark.parametrize("source", ["activation", "keyshop"])
@pytest.mark.parametrize("method", ["coin", "qr"])
def test_valid_review_creates_and_replays_after_expiry_and_price_change(review_shop, source, method):
    s = review_shop
    payload = manual_payload(s, method) if source == "activation" else {"source": source, "method": method, "plan": "1m"}
    review = preview(s, payload)
    first = create(s, payload, review["review_token"])
    assert first.status_code == (200 if source == "activation" else 201), first.get_json()
    before = state(s)
    if source == "activation":
        s.db.update_plan(payload["plan_id"], price_vnd=99000, is_active=0)
    else:
        s.storage.set_product("1m", display_name="Changed", retail_price_vnd=22000, is_enabled=False)
        before["netflix_products"] = state(s)["netflix_products"]
    with patch("itsdangerous.TimestampSigner.get_timestamp", return_value=int(time.time()) + 181):
        replay = create(s, payload, review["review_token"])
    assert replay.status_code == 200, replay.get_json()
    assert state(s) == before
    if source == "activation":
        assert replay.get_json()["activation_order_id"] == first.get_json()["activation_order_id"]
    else:
        assert replay.get_json()["order"]["id"] == first.get_json()["order"]["id"]


@pytest.mark.parametrize("source", ["activation", "keyshop"])
@pytest.mark.parametrize("method", ["coin", "qr"])
def test_expired_review_blocks_new_purchase(review_shop, source, method):
    s = review_shop
    payload = manual_payload(s, method) if source == "activation" else {"source": source, "method": method, "plan": "1m"}
    review = preview(s, payload)
    before = state(s)
    with patch("itsdangerous.TimestampSigner.get_timestamp", return_value=int(time.time()) + 181):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_EXPIRED", response.get_json()
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert before == after


@pytest.mark.parametrize("method", ["coin", "qr"])
@pytest.mark.parametrize("changed", ["price", "duration", "features", "fulfillment", "coupon", "contact", "method", "recipient", "provider"])
def test_changed_activation_terms_never_debit_or_allocate(review_shop, method, changed):
    s = review_shop
    payload = manual_payload(s, method)
    if changed == "provider":
        payload["contact_facebook"] = "https://facebook.com/offline.fixture"
    review = preview(s, payload)
    conn = s.db.get_conn()
    if changed == "price":
        s.db.update_plan(payload["plan_id"], price_vnd=74000)
    elif changed == "duration":
        s.db.update_plan(payload["plan_id"], duration_days=48)
    elif changed == "features":
        s.db.update_plan(payload["plan_id"], features=["Changed terms"])
    elif changed in ("fulfillment", "provider"):
        conn.execute("UPDATE plans SET activation_provider='legacy_locket',ios_fulfillment_mode=? WHERE id=?",
            ("auto_activation" if changed == "fulfillment" else "manual_contact", payload["plan_id"]))
    elif changed == "coupon":
        s.db.create_coupon("NEWCOUPON", "New", "fixed_vnd", 1000)
        payload["coupon_code"] = "NEWCOUPON"
    elif changed == "contact":
        payload["contact_zalo"] = "0987654321"
    elif changed == "method":
        payload["method"] = "qr" if method == "coin" else "coin"
    else:
        payload["username"] = "https://locket.cam/OtherUser"
    before = state(s)
    with patch("locket.public.routes._gold_block_error", return_value=None):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_CHANGED", response.get_json()
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert before == after


@pytest.mark.parametrize("method", ["coin", "qr"])
@pytest.mark.parametrize("column,value", [("retail_price_vnd", 11000), ("months", 3), ("display_name", "Changed name")])
def test_changed_key_terms_are_rejected(review_shop, method, column, value):
    s = review_shop
    payload = {"source": "keyshop", "method": method, "plan": "1m"}
    review = preview(s, payload)
    s.db.get_conn().execute("UPDATE netflix_products SET " + column + "=? WHERE plan_code='1m'", (value,))
    before = state(s)
    response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_CHANGED", response.get_json()
    assert state(s) == before


def test_wrong_user_cannot_use_review_even_with_enforcement_disabled(review_shop, monkeypatch):
    s = review_shop
    payload = {"source": "keyshop", "method": "qr", "plan": "1m"}
    review = preview(s, payload)
    monkeypatch.setenv("PURCHASE_REVIEW_REQUIRED", "0")
    client, headers = s.authenticated_client(s.other_id)
    before = state(s)
    response = client.post(KEY_PATHS["qr"], headers=headers, json={**payload,
        "review_token": review["review_token"], "idempotency_key": "wrong-user-001"})
    assert response.status_code == 400 and error_code(response) == "PURCHASE_REVIEW_INVALID"
    assert state(s) == before


def test_review_auth_csrf_and_retirement(review_shop):
    s = review_shop
    body = {"source": "keyshop", "method": "qr", "plan": "1m"}
    assert s.app.test_client().post("/api/checkout/review", json=body).status_code == 401
    assert s.client.post("/api/checkout/review", headers={"Authorization": s.headers["Authorization"]}, json=body).status_code == 403
    payload = manual_payload(s)
    s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?", (payload["plan_id"],))
    before = state(s)
    response = s.client.post("/api/checkout/review", headers=s.headers, json=payload)
    assert response.status_code == 409 and error_code(response) == "module_retired"
    assert state(s) == before


def test_balance_and_stock_are_rechecked_without_invalidating_terms(review_shop):
    s = review_shop
    payload = {"source": "keyshop", "method": "coin", "plan": "1m"}
    review = preview(s, payload)
    conn = s.db.get_conn()
    conn.execute("UPDATE wallets SET balance_coin=0 WHERE user_id=?", (s.user_id,))
    response = create(s, payload, review["review_token"])
    assert response.status_code == 402 and error_code(response) == "INSUFFICIENT_COIN_BALANCE"
    conn.execute("UPDATE wallets SET balance_coin=1000 WHERE user_id=?", (s.user_id,))
    conn.execute("UPDATE netflix_products SET provider_stock=9 WHERE plan_code='1m'")
    response = create(s, payload, review["review_token"])
    assert response.status_code == 201, response.get_json()


def test_review_never_holds_write_transaction_or_does_http(review_shop):
    s = review_shop
    payload = manual_payload(s)
    statements = []
    s.db.get_conn().set_trace_callback(statements.append)
    try:
        preview(s, payload)
    finally:
        s.db.get_conn().set_trace_callback(None)
    assert not any(sql.lstrip().upper().startswith(("BEGIN IMMEDIATE", "UPDATE", "INSERT", "DELETE")) for sql in statements)


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_coupon_edit_requires_fresh_review_and_creation_uses_discount(review_shop, method):
    s = review_shop
    payload = manual_payload(s, method, coupon_code="SAVE10")
    coupon = s.db.create_coupon("SAVE10", "Fixture", "percent", 10)
    review = preview(s, payload)
    s.db.get_conn().execute("UPDATE coupons SET discount_value=20 WHERE id=?", (coupon["id"],))
    response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_CHANGED", response.get_json()
    review = preview(s, payload)
    response = create(s, payload, review["review_token"])
    assert response.status_code == 200, response.get_json()
    order = s.db.get_activation_order_by_id(response.get_json()["activation_order_id"])
    assert (order["price_vnd_snapshot"], order["discount_vnd_snapshot"], order["price_coin_snapshot"]) == (59000, 14000, 59)
    redemption = s.db.get_conn().execute("SELECT * FROM coupon_redemptions").fetchone()
    assert redemption["status"] == ("redeemed" if method == "coin" else "reserved")


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_locket_key_can_be_purchased_with_review(review_shop, method):
    s = review_shop
    s.storage.sync_catalog([*s.products, dict(plan="review-locket-key", product="locket", days=90,
        price=5000, stock=5, available=True)])
    s.storage.set_product("review-locket-key", display_name="Locket key", retail_price_vnd=12000, is_enabled=True)
    payload = {"source": "keyshop", "method": method, "plan": "review-locket-key"}
    review = preview(s, payload)
    response = create(s, payload, review["review_token"])
    assert response.status_code == 201, response.get_json()
    assert response.get_json()["order"]["product_type"] == "locket"
    assert s.db.get_wallet_balance(s.user_id) == (988 if method == "coin" else 1000)


def test_coin_db_replay_precedes_disabled_plan_duplicates_and_expired_review(review_shop):
    s = review_shop
    payload = manual_payload(s)
    review = preview(s, payload)
    created = create(s, payload, review["review_token"])
    assert created.status_code == 200
    order = s.db.get_activation_order_by_id(created.get_json()["activation_order_id"])
    s.db.update_plan(payload["plan_id"], price_vnd=99000, is_active=0)
    before = state(s)
    with s.app.app_context(), patch("itsdangerous.TimestampSigner.get_timestamp", return_value=int(time.time()) + 181):
        status, result = s.db.purchase_plan_with_coin_atomic(s.user_id, payload["plan_id"], "ios", "manual_contact",
            locket_username="CanonicalUser", contact_zalo="0912345678", idempotency_key="review-checkout-001",
            request_fingerprint=order["request_fingerprint"], review_token=review["review_token"])
    assert status == "idempotent", result
    assert result["order"]["id"] == order["id"] and state(s) == before


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_verification_occurs_under_creation_write_lock(review_shop, method):
    from locket import checkout_review
    s = review_shop
    payload = manual_payload(s, method)
    review = preview(s, payload)
    verify = checkout_review.verify_review

    def checked(*args, **kwargs):
        assert s.db.get_conn().in_transaction
        assert s.db.get_conn().execute("SELECT COUNT(*) FROM activation_orders").fetchone()[0] == 0
        assert s.db.get_conn().execute("SELECT COUNT(*) FROM payment_orders").fetchone()[0] == 0
        return verify(*args, **kwargs)

    with patch.object(checkout_review, "verify_review", side_effect=checked):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 200, response.get_json()


def test_new_key_qr_renewal_does_not_require_purchase_review(review_shop):
    s = review_shop
    payload = {"source": "keyshop", "method": "qr", "plan": "1m"}
    review = preview(s, payload)
    first = create(s, payload, review["review_token"])
    assert first.status_code == 201
    payment = first.get_json()["payment"]
    s.expire(payment["payment_id"])
    s.storage.expire_pending_payments()
    renewed = s.client.post("/api/netflix/payments/" + payment["payment_code"] + "/renew", headers=s.headers)
    assert renewed.status_code == 200, renewed.get_json()


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_coupon_disabled_after_preview_reports_changed_terms(review_shop, method):
    s = review_shop
    payload = manual_payload(s, method, coupon_code="SAVE10")
    s.db.create_coupon("SAVE10", "Fixture", "percent", 10)
    review = preview(s, payload)
    s.db.get_conn().execute("UPDATE coupons SET is_active=0")
    before = state(s)
    response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_CHANGED", response.get_json()
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert after == before


@pytest.mark.parametrize("method", ["coin", "qr"])
def test_manual_readiness_is_rechecked_inside_creation_transaction(review_shop, method):
    s = review_shop
    payload = manual_payload(s, method)
    # Exercise the historical manual provider's lookup rule independently of
    # its retirement gate. Pro intentionally has no lookup readiness gate.
    s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?", (payload["plan_id"],))
    with patch.object(s.db, "is_retired_plan", return_value=False):
        review = preview(s, payload)

    def readiness():
        return ["manual_lookup_unavailable"] if s.db.get_conn().in_transaction else []

    before = state(s)
    with patch.object(s.db, "is_retired_plan", return_value=False), \
         patch("locket.manual_locket_service.readiness", side_effect=readiness):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 503 and error_code(response) == "manual_lookup_unavailable", response.get_json()
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert after == before


def test_coin_terms_changed_between_route_validation_and_write_lock_are_conflict(review_shop):
    s = review_shop
    payload = manual_payload(s)
    review = preview(s, payload)
    purchase = s.db.purchase_plan_with_coin_atomic

    def changed(**kwargs):
        s.db.get_conn().execute("UPDATE plans SET activation_provider='legacy_locket',ios_fulfillment_mode='auto_activation' WHERE id=?",
            (payload["plan_id"],))
        return purchase(**kwargs)

    with patch.object(s.db, "purchase_plan_with_coin_atomic", side_effect=changed):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 409 and error_code(response) == "PURCHASE_REVIEW_CHANGED", response.get_json()
    assert s.db.get_wallet_balance(s.user_id) == 1000
    assert s.db.get_conn().execute("SELECT COUNT(*) FROM activation_orders").fetchone()[0] == 0


def test_qr_replay_wins_when_route_read_misses_already_committed_order(review_shop):
    from locket.public import routes
    s = review_shop
    payload = manual_payload(s, "qr")
    review = preview(s, payload)
    first = create(s, payload, review["review_token"])
    assert first.status_code == 200
    s.db.update_plan(payload["plan_id"], price_vnd=99000)
    replay = routes._plan_payment_replay

    def missed(*args, **kwargs):
        return replay(*args, **kwargs) if s.db.get_conn().in_transaction else None

    before = state(s)
    with patch.object(routes, "_plan_payment_replay", side_effect=missed), \
         patch("itsdangerous.TimestampSigner.get_timestamp", return_value=int(time.time()) + 181):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 200, response.get_json()
    assert response.get_json()["activation_order_id"] == first.get_json()["activation_order_id"]
    after = state(s)
    before.pop("provider_lookups")
    after.pop("provider_lookups")
    assert after == before


def test_configured_provider_warranty_and_dns_are_explained_without_policy_codes(review_shop, monkeypatch):
    s = review_shop
    monkeypatch.setenv("LUNAKEY_API_KEY", "offline-only-key")
    monkeypatch.setenv("LUNAKEY_ENABLED", "1")
    payload = manual_payload(s)
    s.db.get_conn().execute("""UPDATE plans SET activation_provider='lunakey',duration_days=365,
        ios_fulfillment_mode='auto_activation',provider_category='yearly',warranty_months=2,
        warranty_policy='shop_calendar_months' WHERE id=?""", (payload["plan_id"],))
    review = preview(s, payload)
    assert any("DNS" in notice for notice in review["notices"])
    assert any("2 tháng" in notice for notice in review["notices"])
    assert "shop_calendar_months" not in str(review)


@pytest.mark.parametrize("method", ["coin", "qr"])
@pytest.mark.parametrize("service", ["locket", "spotify"])
def test_activation_replay_uses_saved_provider_even_after_module_policy_changes(review_shop, method, service):
    s = review_shop
    payload = manual_payload(s, method)
    review = preview(s, payload)
    first = create(s, payload, review["review_token"])
    assert first.status_code == 200, first.get_json()
    s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket',service_type=?,is_active=0 WHERE id=?",
        (service, payload["plan_id"]))
    before = state(s)
    with patch("itsdangerous.TimestampSigner.get_timestamp", return_value=int(time.time()) + 181):
        response = create(s, payload, review["review_token"])
    assert response.status_code == 200, response.get_json()
    assert response.get_json()["activation_order_id"] == first.get_json()["activation_order_id"]
    assert state(s) == before
