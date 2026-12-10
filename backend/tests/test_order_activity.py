"""Offline contract tests for historical, privacy-safe order notifications."""
import importlib.util
import json
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pytest
from netflix_test_support import shop


DEFAULT_CONFIG = {
    "enabled": False, "revision": 1, "audience": "all", "show_auth_pages": False,
    "first_delay_min_seconds": 8, "first_delay_max_seconds": 15, "display_seconds": 6,
    "delay_min_seconds": 20, "delay_max_seconds": 45, "repeat_window_seconds": 600,
    "history_days": None, "service_types": ["locket", "pro", "netflix"],
}
EVENT_FIELDS = {
    "event_key", "actor_key", "actor_label", "source", "service", "product_name",
    "duration_label", "action", "order_created_at", "completed_at", "destination",
}


def draft(**changes):
    return {**DEFAULT_CONFIG, "service_types": list(DEFAULT_CONFIG["service_types"]), **changes}


def activation(shop, **changes):
    conn = shop.db.get_conn()
    now = time.time()
    conn.execute("""INSERT OR IGNORE INTO plans(name,slug,duration_days,price_vnd,product_id,created_at,updated_at)
        VALUES('Mutable catalog name','activity-fixture',365,10000,'activity-product',?,?)""", (now, now))
    plan_id = conn.execute("SELECT id FROM plans WHERE slug='activity-fixture'").fetchone()["id"]
    values = {
        "user_id": shop.user_id, "plan_id": plan_id, "plan_name_snapshot": "Snapshot Locket",
        "product_id_snapshot": "private-product-id", "duration_days_snapshot": 30,
        "price_vnd_snapshot": 10000, "price_coin_snapshot": 10, "payment_method": "coin",
        "platform": "ios", "locket_username": "PRIVATE-RECIPIENT", "status": "completed",
        "created_at": now - 100, "updated_at": now + 9999, "service_type_snapshot": "locket",
        "activation_provider_snapshot": "manual_locket_pro", "handled_at": now - 50,
        "provider_completed_at": now - 20, "contact_zalo": "PRIVATE-CONTACT",
        "contact_facebook": "PRIVATE-FACEBOOK", "provider_request_id": "PRIVATE-REQUEST",
        "provider_uid": "PRIVATE-UID", "admin_note": "PRIVATE-NOTE",
    }
    values.update(changes)
    return conn.execute(
        f"INSERT INTO activation_orders({','.join(values)}) VALUES({','.join('?' for _ in values)})",
        tuple(values.values()),
    ).lastrowid


def key_order(shop, **changes):
    now = time.time()
    unique = uuid4().hex
    values = {
        "order_code": "PRIVATE-CODE-" + unique, "user_id": shop.user_id, "plan_code": "1m",
        "plan_name_snapshot": "Snapshot Netflix", "months_snapshot": 3,
        "unit_price_vnd": 10000, "amount_vnd": 10000, "coin_amount": 10,
        "payment_method": "coin", "status": "completed", "idempotency_key": unique,
        "idempotency_hash": unique, "provider_request_id": unique, "created_at": now - 90,
        "updated_at": now + 9999, "completed_at": now - 40, "product_type": "netflix",
    }
    values.update(changes)
    conn = shop.db.get_conn()
    oid = conn.execute(
        f"INSERT INTO netflix_orders({','.join(values)}) VALUES({','.join('?' for _ in values)})",
        tuple(values.values()),
    ).lastrowid
    conn.execute("INSERT INTO netflix_order_keys VALUES(?,?,?)", (oid, "PRIVATE-KEY-CIPHERTEXT", now))
    return oid


def save(shop, **changes):
    from locket import order_activity
    return order_activity.save_config(
        {**order_activity.get_config(), **changes}, admin_user_id=shop.admin_id,
        ip_address="127.0.0.1", user_agent="activity-test",
    )


def test_order_activity_service_exists(shop):
    assert importlib.util.find_spec("locket.order_activity") is not None, "historical notification service is missing"


def test_defaults_are_exact_independent_and_do_not_write(shop):
    from locket import order_activity
    before = shop.db.get_conn().total_changes
    config = order_activity.get_config()
    assert config == DEFAULT_CONFIG
    config["service_types"].clear()
    assert order_activity.get_config() == DEFAULT_CONFIG
    assert shop.db.get_conn().total_changes == before


@pytest.mark.parametrize("changes", [
    {"enabled": 1}, {"enabled": "false"}, {"show_auth_pages": 0}, {"show_auth_pages": None},
    {"revision": True}, {"revision": 0}, {"revision": 1.0}, {"revision": "1"},
    {"first_delay_min_seconds": True}, {"first_delay_min_seconds": -1},
    {"first_delay_max_seconds": 121}, {"first_delay_max_seconds": float("inf")},
    {"first_delay_min_seconds": 16}, {"first_delay_min_seconds": 0.5},
    {"display_seconds": 2}, {"display_seconds": 16}, {"display_seconds": float("nan")},
    {"delay_min_seconds": 1}, {"delay_max_seconds": 601}, {"delay_min_seconds": 46},
    {"repeat_window_seconds": 59}, {"repeat_window_seconds": 3601},
    {"history_days": True}, {"history_days": 1}, {"history_days": 7.0}, {"history_days": "30"},
    {"audience": "admin"}, {"audience": None}, {"audience": ["all"]},
    {"service_types": []}, {"service_types": ["locket", "locket"]},
    {"service_types": ["spotify"]}, {"service_types": [True]},
    {"service_types": "locket"}, {"service_types": [["locket"]]}, {"unknown": 1},
])
def test_strict_validation_rejects_invalid_full_configs(shop, changes):
    from locket import order_activity
    with pytest.raises(ValueError):
        order_activity.validate_config(draft(**changes))


@pytest.mark.parametrize("payload", [None, [], {}, {"enabled": True}])
def test_validation_requires_full_object(shop, payload):
    from locket import order_activity
    with pytest.raises(ValueError):
        order_activity.validate_config(payload)


@pytest.mark.parametrize("history", [None, 7, 30, 90])
@pytest.mark.parametrize("audience", ["all", "guests", "logged_in"])
def test_validation_accepts_boundaries_and_returns_copy(shop, history, audience):
    from locket import order_activity
    payload = draft(first_delay_min_seconds=0, first_delay_max_seconds=120, display_seconds=3,
        delay_min_seconds=2, delay_max_seconds=600, repeat_window_seconds=60,
        history_days=history, audience=audience, service_types=["pro"])
    assert order_activity.validate_config(payload) == payload
    assert order_activity.validate_config(draft(display_seconds=15, repeat_window_seconds=3600))


def test_disabled_does_not_read_orders_or_sample(shop, monkeypatch):
    from locket import order_activity
    conn = shop.db.get_conn()
    reads = []

    def no_sample(*args, **kwargs):
        pytest.fail("Disabled notifications must not sample orders")

    monkeypatch.setattr(order_activity._random, "sample", no_sample)

    def authorizer(action, table, column, database, trigger):
        if action == sqlite3.SQLITE_READ and table in ("activation_orders", "netflix_orders"):
            reads.append(table)
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    conn.set_authorizer(authorizer)
    try:
        with shop.app.app_context():
            body = order_activity.get_feed()
        assert body == {"success": True, "config": DEFAULT_CONFIG, "items": [], "refresh_after_seconds": 60}
        assert reads == []
    finally:
        conn.set_authorizer(None)


def test_safe_snapshot_dto_ownership_source_identity_and_actions(shop):
    from locket import order_activity
    first_id = activation(shop, created_at=100, handled_at=150)
    key_id = key_order(shop, created_at=101, completed_at=151)
    assert first_id == key_id
    activation(shop, plan_name_snapshot="Free trial", is_free_trial=1, created_at=102)
    activation(shop, activation_provider_snapshot="lunakey", plan_name_snapshot="Provider", created_at=103,
        handled_at=999999, provider_completed_at=153)
    activation(shop, activation_provider_snapshot="legacy_locket", plan_name_snapshot="Legacy", created_at=104)
    key_order(shop, product_type="locket", plan_name_snapshot="Snapshot Gold key", duration_days_snapshot=90, created_at=105)
    save(shop, enabled=True)
    with shop.app.app_context():
        items = order_activity.get_feed()["items"]
        again = order_activity.get_feed()["items"]
    assert len(items) == 6
    assert {e["event_key"] for e in items} == {e["event_key"] for e in again}
    assert len({e["event_key"] for e in items}) == 6
    assert len({e["actor_key"] for e in items}) == 1
    by_name = {e["product_name"]: e for e in items}
    assert by_name["Snapshot Locket"]["service"] == "pro"
    assert by_name["Snapshot Locket"]["duration_label"] == "30 ngày"
    assert by_name["Snapshot Locket"]["action"] == "service_completed"
    assert by_name["Snapshot Locket"]["order_created_at"] == 100
    assert by_name["Snapshot Locket"]["completed_at"] == 150
    assert by_name["Snapshot Locket"]["destination"] == "/dashboard?tab=wizard&service=pro"
    assert by_name["Snapshot Netflix"]["duration_label"] == "3 tháng"
    assert by_name["Snapshot Netflix"]["action"] == "key_delivered"
    assert by_name["Snapshot Netflix"]["destination"] == "/dashboard?tab=netflix"
    assert by_name["Snapshot Netflix"]["completed_at"] == 151
    assert by_name["Free trial"]["action"] == "free_trial_completed"
    assert by_name["Provider"]["completed_at"] == 153
    assert by_name["Legacy"]["completed_at"] is None
    assert by_name["Snapshot Gold key"]["duration_label"] == "90 ngày"
    assert by_name["Snapshot Gold key"]["destination"] == "/dashboard?tab=locket"
    for event in items:
        assert set(event) == EVENT_FIELDS
        assert event["source"] == "historical_order"
        assert event["actor_label"] == "nf***"
        assert len(event["event_key"]) == len(event["actor_key"]) == 64
        assert event["event_key"] != event["actor_key"]
    serialized = json.dumps(items)
    for private in ("PRIVATE", "nf_buyer", "buyer@example.invalid", "private-product-id", "user_id", "order_code"):
        assert private not in serialized


def test_legacy_manual_completion_uses_exact_handled_time_without_updated_fallback(shop):
    from locket import order_activity
    oid = activation(shop, activation_provider_snapshot="legacy_locket",
        fulfillment_mode_snapshot="manual_contact", status="processing",
        plan_name_snapshot="Legacy manual", created_at=100, updated_at=101,
        handled_at=None, provider_completed_at=155)
    with patch("locket.db.time.time", return_value=200):
        status, completed = shop.db.admin_transition_manual_order(oid, "complete", shop.admin_id)
    assert status == "ok" and completed["handled_at"] == 200
    shop.db.get_conn().execute("UPDATE activation_orders SET updated_at=999999 WHERE id=?", (oid,))
    activation(shop, activation_provider_snapshot="legacy_locket",
        fulfillment_mode_snapshot="auto_activation", plan_name_snapshot="Legacy auto",
        created_at=101, updated_at=999999, handled_at=None, provider_completed_at=None)
    activation(shop, activation_provider_snapshot="legacy_locket",
        fulfillment_mode_snapshot="manual_contact", plan_name_snapshot="Legacy manual missing time",
        created_at=102, updated_at=999999, handled_at=None, provider_completed_at=250)
    save(shop, enabled=True)
    with shop.app.app_context():
        events = {event["product_name"]: event for event in order_activity.get_feed()["items"]}
    assert events["Legacy manual"]["completed_at"] == 200
    assert events["Legacy manual"]["order_created_at"] == 100
    assert events["Legacy auto"]["completed_at"] is None
    assert events["Legacy manual missing time"]["completed_at"] is None


def test_pending_refunded_spotify_admin_and_inactive_owners_are_excluded(shop):
    from locket import order_activity
    activation(shop, plan_name_snapshot="Only eligible")
    for status in ("paid", "queued", "processing", "refunded", "failed", "cancelled", "awaiting_payment"):
        activation(shop, status=status)
    for status in ("queued", "processing", "refunded", "refund_pending", "cancelled"):
        key_order(shop, status=status)
    activation(shop, service_type_snapshot="spotify")
    activation(shop, user_id=shop.admin_id)
    key_order(shop, user_id=shop.admin_id)
    shop.db.get_conn().execute("UPDATE users SET is_active=0 WHERE id=?", (shop.other_id,))
    activation(shop, user_id=shop.other_id)
    key_order(shop, user_id=shop.other_id)
    save(shop, enabled=True)
    with shop.app.app_context():
        items = order_activity.get_feed()["items"]
    assert [e["product_name"] for e in items] == ["Only eligible"]


def test_catalog_changes_and_deletions_do_not_change_history(shop):
    from locket import order_activity
    activation(shop)
    key_order(shop)
    conn = shop.db.get_conn()
    conn.execute("UPDATE plans SET name='Changed',duration_days=999,is_active=0 WHERE slug='activity-fixture'")
    conn.execute("DELETE FROM plans WHERE slug='activity-fixture'")
    conn.execute("UPDATE netflix_products SET display_name='Changed',months=12,is_enabled=0")
    # The key catalog FK restricts deletion; a historical database can still lack catalog rows.
    conn.execute("PRAGMA foreign_keys=OFF")
    conn.execute("DELETE FROM netflix_products")
    conn.execute("PRAGMA foreign_keys=ON")
    save(shop, enabled=True)
    with shop.app.app_context():
        items = order_activity.get_feed()["items"]
    assert {(e["product_name"], e["duration_label"]) for e in items} == {
        ("Snapshot Locket", "30 ngày"), ("Snapshot Netflix", "3 tháng"),
    }


def test_created_date_history_window_and_draft_service_filter(shop):
    from locket import order_activity
    now = time.time()
    activation(shop, created_at=now - 8 * 86400, plan_name_snapshot="Old but recently updated")
    activation(shop, created_at=now - 86400, plan_name_snapshot="Recent Pro")
    key_order(shop, created_at=now - 86400, plan_name_snapshot="Recent Netflix")
    save(shop, enabled=True, history_days=7)
    with shop.app.app_context():
        assert {e["product_name"] for e in order_activity.get_feed()["items"]} == {"Recent Pro", "Recent Netflix"}
        preview = order_activity.get_feed(config=draft(history_days=7, service_types=["netflix"]), preview=True)
    assert preview["config"]["enabled"] is False
    assert [e["product_name"] for e in preview["items"]] == ["Recent Netflix"]


@pytest.mark.parametrize("username,expected", [("a", "***"), ("ab", "***"), ("alice", "al***")])
def test_username_masking_and_text_limits(shop, username, expected):
    from locket import order_activity
    shop.db.get_conn().execute("UPDATE users SET username=? WHERE id=?", (username, shop.user_id))
    activation(shop, plan_name_snapshot="\x00\n" + "A" * 200 + "\u202e")
    save(shop, enabled=True)
    with shop.app.app_context():
        event = order_activity.get_feed()["items"][0]
    assert event["actor_label"] == expected
    assert event["product_name"] == "A" * 160


def test_malformed_timestamps_skip_created_and_null_invalid_completion(shop):
    from locket import order_activity
    for invalid in ("not-a-date", float("inf"), -1):
        activation(shop, created_at=invalid)
        key_order(shop, created_at=invalid)
    activation(shop, plan_name_snapshot="Valid manual", handled_at="bad-time")
    key_order(shop, completed_at=float("inf"))
    save(shop, enabled=True)
    with shop.app.app_context():
        items = order_activity.get_feed()["items"]
    assert len(items) == 2
    assert all(e["completed_at"] is None for e in items)


def test_latest_500_are_selected_before_sampling_at_most_24(shop):
    from locket import order_activity
    for index in range(510):
        activation(shop, created_at=1000 + index, plan_name_snapshot=f"Order {index}")
    save(shop, enabled=True)
    with shop.app.app_context():
        items = order_activity.get_feed()["items"]
    assert len(items) == 24
    assert len({e["event_key"] for e in items}) == 24
    assert all(e["order_created_at"] >= 1010 for e in items)


def test_feed_is_read_only_and_never_uses_network_or_private_columns(shop, monkeypatch):
    from locket import order_activity
    import requests
    activation(shop)
    key_order(shop)
    save(shop, enabled=True)
    conn = shop.db.get_conn()
    before = conn.total_changes
    forbidden = {
        "activation_orders": {"contact_zalo", "contact_facebook", "provider_uid", "provider_profile_json", "locket_username", "updated_at", "price_vnd_snapshot", "admin_note"},
        "netflix_orders": {"order_code", "idempotency_key", "provider_request_id", "updated_at", "amount_vnd"},
        "netflix_order_keys": {"key_ciphertext"}, "users": {"email", "password_hash", "display_name"},
    }
    reads = []

    def authorizer(action, table, column, database, trigger):
        if action == sqlite3.SQLITE_READ:
            reads.append((table, column))
            if column in forbidden.get(table, set()):
                return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    def no_network(*args, **kwargs):
        pytest.fail("Historical notifications must never call network providers")

    monkeypatch.setattr(requests.sessions.Session, "request", no_network)
    conn.set_authorizer(authorizer)
    try:
        with shop.app.app_context():
            assert len(order_activity.get_feed()["items"]) == 2
        assert conn.total_changes == before
        assert reads
    finally:
        conn.set_authorizer(None)


def test_save_increments_revision_and_writes_atomic_audit(shop):
    from locket import order_activity
    conn = shop.db.get_conn()
    statements = []
    conn.set_trace_callback(statements.append)
    try:
        saved = order_activity.save_config(draft(enabled=True), admin_user_id=shop.admin_id,
            ip_address="127.0.0.1", user_agent="activity-test")
    finally:
        conn.set_trace_callback(None)
    assert saved == draft(enabled=True, revision=2)
    assert order_activity.get_config() == saved
    stored = conn.execute("SELECT value FROM site_settings WHERE key='order_activity'").fetchone()
    assert json.loads(stored["value"]) == saved
    audit = conn.execute("SELECT * FROM admin_audit_logs WHERE entity_id='order_activity'").fetchone()
    assert audit["admin_user_id"] == shop.admin_id
    assert json.loads(audit["before_json"]) == DEFAULT_CONFIG
    assert json.loads(audit["after_json"]) == saved
    assert audit["ip_address"] == "127.0.0.1"
    begin = next(i for i, sql in enumerate(statements) if sql.upper() == "BEGIN IMMEDIATE")
    settings_read = next(i for i, sql in enumerate(statements) if "SELECT value FROM site_settings" in sql)
    audit_insert = next(i for i, sql in enumerate(statements) if "INSERT INTO admin_audit_logs" in sql)
    commit = next(i for i, sql in enumerate(statements) if sql.upper() == "COMMIT")
    assert begin < settings_read < audit_insert < commit


def test_revision_conflict_does_not_write_or_audit(shop):
    from locket import order_activity
    save(shop, enabled=True)
    before = shop.db.get_conn().total_changes
    with pytest.raises(order_activity.RevisionConflict):
        order_activity.save_config(draft(), admin_user_id=shop.admin_id)
    assert shop.db.get_conn().total_changes == before
    assert order_activity.get_config() == draft(enabled=True, revision=2)


def test_failed_audit_rolls_back_settings_and_inserted_audit(shop):
    from locket import order_activity
    conn = shop.db.get_conn()
    original = shop.db.record_admin_audit_log

    def fail_after_insert(*args, **kwargs):
        original(*args, **kwargs)
        raise RuntimeError("audit failed")

    with patch.object(shop.db, "record_admin_audit_log", side_effect=fail_after_insert):
        with pytest.raises(RuntimeError, match="audit failed"):
            save(shop, enabled=True)
    assert order_activity.get_config() == DEFAULT_CONFIG
    assert conn.execute("SELECT COUNT(*) FROM site_settings WHERE key='order_activity'").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM admin_audit_logs").fetchone()[0] == 0
    assert not conn.in_transaction


def test_concurrent_saves_of_same_revision_only_one_wins(shop):
    from locket import order_activity
    barrier = Barrier(2)

    def writer():
        barrier.wait(timeout=5)
        try:
            return order_activity.save_config(draft(enabled=True), admin_user_id=shop.admin_id)["revision"]
        except order_activity.RevisionConflict:
            return "conflict"
        finally:
            shop.db.close_conn()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: writer(), range(2)))
    assert sorted(results, key=str) == [2, "conflict"]
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs").fetchone()[0] == 1


def test_cache_expires_and_save_invalidates_after_commit(shop, monkeypatch):
    from locket import order_activity
    activation(shop, plan_name_snapshot="First")
    save(shop, enabled=True)
    clock = [100.0]
    monkeypatch.setattr(order_activity.time, "monotonic", lambda: clock[0])
    with shop.app.app_context():
        assert len(order_activity.get_feed()["items"]) == 1
        activation(shop, plan_name_snapshot="Second")
        assert len(order_activity.get_feed()["items"]) == 1
        clock[0] += 30.01
        assert len(order_activity.get_feed()["items"]) == 2
        activation(shop, plan_name_snapshot="Third")
        save(shop, display_seconds=7)
        assert len(order_activity.get_feed()["items"]) == 3
        save(shop, enabled=False)
        assert order_activity.get_feed()["items"] == []


def test_cache_isolated_by_secret_database_and_draft_filter(shop, tmp_path, monkeypatch):
    from flask import Flask
    from locket import order_activity
    activation(shop)
    key_order(shop)
    save(shop, enabled=True)
    with shop.app.app_context():
        original = order_activity.get_feed()["items"]
        filtered = order_activity.get_feed(config=draft(enabled=True, service_types=["netflix"]), preview=True)["items"]
        assert len(filtered) == 1 and filtered[0]["service"] == "netflix"
        shop.app.config["SECRET_KEY"] = "another-activity-secret"
        changed = order_activity.get_feed()["items"]
        assert {e["event_key"] for e in original}.isdisjoint(e["event_key"] for e in changed)
        assert {e["actor_key"] for e in original}.isdisjoint(e["actor_key"] for e in changed)
    shop.db.close_conn()
    monkeypatch.setenv("LOCKET_DB", str(tmp_path / "different-activity.sqlite"))
    with patch.object(shop.db, "_migrate_legacy_files"):
        shop.db.init(force=True)
    other = Flask("activity-other-database")
    other.config["SECRET_KEY"] = shop.app.config["SECRET_KEY"]
    with other.app_context():
        assert order_activity.get_feed(config=draft(enabled=True, revision=2), preview=True)["items"] == []


def test_corrupt_stored_config_fails_closed(shop):
    from locket import order_activity
    conn = shop.db.get_conn()
    for raw in ("not-json", "[]", json.dumps(draft(enabled="yes"))):
        conn.execute("INSERT OR REPLACE INTO site_settings VALUES('order_activity',?,?)", (raw, time.time()))
        assert order_activity.get_config() == DEFAULT_CONFIG


def test_enabled_empty_database_is_empty_and_cache_is_bounded_safe_dtos(shop):
    from locket import order_activity
    with shop.app.app_context():
        assert order_activity.get_feed(config=draft(enabled=True), preview=True)["items"] == []
        activation(shop)
        for revision in range(2, 72):
            items = order_activity.get_feed(config=draft(revision=revision), preview=True)["items"]
            assert len(items) == 1
        assert len(order_activity._pool_cache) <= 64
        for expires_at, pool in order_activity._pool_cache.values():
            assert len(pool) <= 500
            assert all(set(event) == EVENT_FIELDS for event in pool)


def test_cached_events_are_not_mutable_through_response(shop):
    from locket import order_activity
    activation(shop)
    save(shop, enabled=True)
    with shop.app.app_context():
        body = order_activity.get_feed()
        body["items"][0]["actor_label"] = "leaked-name"
        body["config"]["service_types"].clear()
        again = order_activity.get_feed()
    assert again["items"][0]["actor_label"] == "nf***"
    assert again["config"]["service_types"] == DEFAULT_CONFIG["service_types"]
