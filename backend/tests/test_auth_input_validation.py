"""Malformed public auth input must fail closed without database writes or provider calls."""
from unittest.mock import patch

import pytest
from flask import Flask
from werkzeug.security import generate_password_hash

from locket import db
from locket.user_auth import auth_bp, reset_rate_limits


@pytest.fixture
def auth_client(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCKET_DB", str(tmp_path / "auth-input.sqlite"))
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "fixture.apps.googleusercontent.com")
    db.close_conn()
    with patch.object(db, "_migrate_legacy_files"):
        db.init(force=True)
    db.create_user("input@example.invalid", "input_user", "Input", generate_password_hash("fixture-password"))
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="auth-input-fixture-secret")
    app.register_blueprint(auth_bp)
    reset_rate_limits()
    client = app.test_client()
    token = client.get("/api/auth/csrf").get_json()["csrf_token"]
    yield client, token
    db.close_conn()
    db._initialized = False


@pytest.mark.parametrize("path", ["login", "register", "google"])
@pytest.mark.parametrize("body", [["not-an-object"], 42, "text"])
def test_auth_rejects_non_object_body(auth_client, path, body):
    client, token = auth_client
    response = client.post("/api/auth/" + path, json=body, headers={"X-CSRF-Token": token})
    assert response.status_code == 400
    assert response.is_json
    assert response.get_json()["success"] is False


@pytest.mark.parametrize("path,body", [
    ("login", {"identifier": 123, "password": "fixture-password"}),
    ("login", {"identifier": "input_user", "password": 123}),
    ("login", {"identifier": "input_user", "password": ["x"] * 12}),
    ("register", {"email": ["x"], "username": "new_user", "password": "fixture-password"}),
    ("register", {"email": "new@example.invalid", "username": 123, "password": "fixture-password"}),
    ("register", {"email": "new@example.invalid", "username": "new_user", "password": ["x"] * 12}),
    ("register", {"email": "new@example.invalid", "username": "new_user", "password": "fixture-password", "display_name": {"x": 1}}),
    ("google", {"credential": 123}),
    ("google", {"id_token": ["x"]}),
])
def test_auth_rejects_non_string_credentials(auth_client, path, body):
    client, token = auth_client
    before = db.get_conn().execute("SELECT COUNT(*) FROM users").fetchone()[0]
    with patch("locket.user_auth.verify_google_token") as verify:
        response = client.post("/api/auth/" + path, json=body, headers={"X-CSRF-Token": token})
    assert response.status_code == 400
    assert response.is_json
    assert db.get_conn().execute("SELECT COUNT(*) FROM users").fetchone()[0] == before
    verify.assert_not_called()


@pytest.mark.parametrize("body", [["not-an-object"], {"csrf_token": "\u2603"}, {"csrf_token": "\ud800"}, {"csrf_token": ["x"]}])
def test_invalid_csrf_body_returns_forbidden(auth_client, body):
    client, _ = auth_client
    response = client.post("/api/auth/refresh", json=body)
    assert response.status_code == 403
    assert response.get_json()["error"] == "invalid_csrf_token"
