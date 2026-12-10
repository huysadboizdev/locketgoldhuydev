"""HTTP contracts, admin authorization and maintenance with an offline database."""
import sqlite3
from unittest.mock import patch

import pytest
from netflix_test_support import shop
from test_order_activity import DEFAULT_CONFIG, EVENT_FIELDS, activation, draft, key_order, save


PUBLIC = "/api/activity-notifications"
ADMIN = "/api/admin/activity-notifications"


def register(shop):
    from locket.order_activity_routes import bp
    shop.app.register_blueprint(bp)


def assert_no_store(response):
    assert "no-store" in response.headers.get("Cache-Control", "")


def factory_app():
    import locket
    # Exercise composition while suppressing all boot-time workers and provider setup.
    with patch.object(locket, "AccountRotator"), patch.object(locket, "QueueManager"), \
            patch.object(locket, "ProviderWorker"), patch.object(locket, "provision_admin_user"), \
            patch("locket.netflix.worker.NetflixWorker"), \
            patch("locket.netflix.notification_worker.NetflixNotificationWorker"), \
            patch("locket.frames.notification_worker.FrameNotificationWorker"), \
            patch("locket.frames.bootstrap.seed_default_catalog"), \
            patch("locket.spotify_service.SpotifyCompletionWorker"):
        return locket.create_app()


def test_public_route_is_registered_by_app_factory(shop):
    app = factory_app()
    assert any(rule.rule == PUBLIC for rule in app.url_map.iter_rules())


def test_real_app_disabled_poll_does_not_read_or_write_any_orders(shop):
    app = factory_app()
    conn = shop.db.get_conn()
    touched = []

    def authorizer(action, table, column, database, trigger):
        if table in ("activation_orders", "netflix_orders"):
            touched.append((action, table, column))
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    conn.set_authorizer(authorizer)
    try:
        with patch.object(shop.db, "close_conn"):
            response = app.test_client().get(PUBLIC)
        assert response.status_code == 200
        assert response.get_json()["items"] == []
        assert touched == []
    finally:
        conn.set_authorizer(None)


@pytest.mark.parametrize("method,path", [
    ("POST", PUBLIC), ("POST", ADMIN), ("GET", ADMIN + "/preview"),
])
def test_real_app_wrong_methods_do_not_reconcile_due_spotify_orders(shop, method, path):
    app = factory_app()
    oid = activation(shop, service_type_snapshot="spotify", status="processing",
        fulfillment_mode_snapshot="manual_contact", paid_at=100, auto_complete_at=200,
        created_at=100, updated_at=150, handled_at=None, provider_completed_at=None)
    conn = shop.db.get_conn()
    before = dict(conn.execute("SELECT * FROM activation_orders WHERE id=?", (oid,)).fetchone())
    touched = []

    def authorizer(action, table, column, database, trigger):
        if table in ("activation_orders", "netflix_orders"):
            touched.append((action, table, column))
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    conn.set_authorizer(authorizer)
    try:
        with patch.object(shop.db, "close_conn"):
            response = app.test_client().open(path, method=method)
    finally:
        conn.set_authorizer(None)
    after = dict(conn.execute("SELECT * FROM activation_orders WHERE id=?", (oid,)).fetchone())
    assert after == before
    assert response.status_code == 405
    assert touched == []
    assert_no_store(response)


def test_public_get_default_disabled_and_no_listing_parameters(shop):
    register(shop)
    response = shop.app.test_client().get(PUBLIC)
    assert response.status_code == 200
    assert response.get_json() == {"success": True, "config": DEFAULT_CONFIG, "items": [], "refresh_after_seconds": 60}
    assert_no_store(response)
    for query in ("limit=500", "offset=1", "search=nf_buyer", "user_id=1"):
        response = shop.app.test_client().get(PUBLIC + "?" + query)
        assert response.status_code == 400
        assert response.get_json()["error"] == "validation_error"
        assert_no_store(response)


def test_public_feed_uses_only_safe_dto_without_login(shop):
    register(shop)
    activation(shop)
    key_order(shop)
    save(shop, enabled=True)
    response = shop.app.test_client().get(PUBLIC)
    assert response.status_code == 200
    body = response.get_json()
    assert body["config"]["revision"] == 2
    assert len(body["items"]) == 2
    assert all(set(item) == EVENT_FIELDS for item in body["items"])
    assert_no_store(response)


@pytest.mark.parametrize("method,path", [("get", ADMIN), ("put", ADMIN), ("post", ADMIN + "/preview")])
def test_admin_routes_require_token_and_admin_role(shop, method, path):
    register(shop)
    anonymous = getattr(shop.app.test_client(), method)(path, json=draft())
    assert anonymous.status_code == 401
    assert_no_store(anonymous)
    ordinary = getattr(shop.client, method)(path, headers=shop.headers, json=draft())
    assert ordinary.status_code == 403
    assert_no_store(ordinary)


@pytest.mark.parametrize("method,path", [("put", ADMIN), ("post", ADMIN + "/preview")])
def test_admin_mutations_require_csrf(shop, method, path):
    register(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    headers.pop("X-CSRF-Token")
    response = getattr(client, method)(path, headers=headers, json=draft())
    assert response.status_code == 403
    assert response.get_json()["error"] == "invalid_csrf_token"
    assert_no_store(response)


def test_admin_get_put_revision_conflict_and_atomic_audit(shop):
    register(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    first = client.get(ADMIN, headers=headers)
    assert first.get_json() == {"success": True, "config": DEFAULT_CONFIG}
    assert_no_store(first)
    response = client.put(ADMIN, headers=headers, json=draft(enabled=True))
    assert response.status_code == 200
    assert response.get_json() == {"success": True, "config": draft(enabled=True, revision=2)}
    assert_no_store(response)
    conflict = client.put(ADMIN, headers=headers, json=draft())
    assert conflict.status_code == 409
    body = conflict.get_json()
    assert body["success"] is False and body["error"] == "revision_conflict" and body["msg"]
    assert_no_store(conflict)
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs WHERE entity_id='order_activity'").fetchone()[0] == 1


@pytest.mark.parametrize("payload", [{"enabled": True}, draft(display_seconds=True), draft(unknown=1), [], None])
@pytest.mark.parametrize("preview", [False, True])
def test_invalid_payloads_have_consistent_json_errors(shop, payload, preview):
    register(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    response = client.post(ADMIN + "/preview", headers=headers, json=payload) if preview else client.put(ADMIN, headers=headers, json=payload)
    assert response.status_code == 400
    body = response.get_json()
    assert body["success"] is False and body["error"] == "validation_error" and body["msg"]
    assert_no_store(response)
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM site_settings WHERE key='order_activity'").fetchone()[0] == 0


def test_malformed_json_has_validation_error_and_no_store(shop):
    register(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    for path in (ADMIN, ADMIN + "/preview"):
        method = client.post if path.endswith("preview") else client.put
        response = method(path, headers=headers, data="{bad-json", content_type="application/json")
        assert response.status_code == 400
        assert response.get_json()["error"] == "validation_error"
        assert_no_store(response)


def test_preview_uses_draft_and_ignores_enabled_without_settings_or_audit_writes(shop):
    register(shop)
    activation(shop)
    key_order(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    conn = shop.db.get_conn()
    statements = []
    conn.set_trace_callback(statements.append)
    try:
        response = client.post(ADMIN + "/preview", headers=headers, json=draft(service_types=["netflix"]))
    finally:
        conn.set_trace_callback(None)
    assert response.status_code == 200
    body = response.get_json()
    assert body["config"] == draft(service_types=["netflix"])
    assert len(body["items"]) == 1 and body["items"][0]["service"] == "netflix"
    assert body["refresh_after_seconds"] == 60
    assert_no_store(response)
    assert not any("site_settings" in sql and sql.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for sql in statements)
    assert conn.execute("SELECT COUNT(*) FROM admin_audit_logs").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM site_settings WHERE key='order_activity'").fetchone()[0] == 0


def test_public_suppressed_and_admin_management_available_during_maintenance(shop):
    register(shop)
    from locket import site_settings
    activation(shop)
    save(shop, enabled=True)
    assert len(shop.app.test_client().get(PUBLIC).get_json()["items"]) == 1
    site_settings.set_maintenance({"enabled": True, "allow_admin": False})
    response = shop.app.test_client().get(PUBLIC)
    assert response.status_code == 200
    assert response.get_json()["config"]["enabled"] is False
    assert response.get_json()["items"] == []
    assert_no_store(response)
    client, headers = shop.authenticated_client(shop.admin_id)
    response = client.get(ADMIN, headers=headers)
    assert response.status_code == 200 and response.get_json()["config"]["enabled"] is True
    assert client.put(ADMIN, headers=headers, json=draft(enabled=True, revision=2)).status_code == 200
    preview = client.post(ADMIN + "/preview", headers=headers, json=draft())
    assert preview.status_code == 200 and len(preview.get_json()["items"]) == 1


def test_audit_failure_returns_no_store_json_and_rolls_back(shop):
    register(shop)
    client, headers = shop.authenticated_client(shop.admin_id)
    with patch.object(shop.db, "record_admin_audit_log", side_effect=RuntimeError("audit unavailable")):
        response = client.put(ADMIN, headers=headers, json=draft(enabled=True))
    assert response.status_code == 500
    assert response.get_json()["success"] is False
    assert_no_store(response)
    assert client.get(ADMIN, headers=headers).get_json()["config"] == DEFAULT_CONFIG
