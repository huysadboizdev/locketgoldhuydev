"""Offline Netflix fixtures: one database per test, no live workers/providers."""
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def shop(tmp_path, monkeypatch):
    for key, value in {
        "PYTHON_DOTENV_DISABLED": "1", "LOCKET_DB": str(tmp_path / "netflix.sqlite"),
        "BEHIND_HTTPS": "0", "FLASK_SECRET_KEY": "test-netflix-flask-secret-1234567890",
        "JWT_SECRET": "test-netflix-jwt-secret-1234567890",
        "REFRESH_TOKEN_PEPPER": "test-netflix-pepper-1234567890",
        "NETFLIX_ENABLED": "1", "NETFLIX_WORKER_ENABLED": "1",
        "NETFLIX_TELEGRAM_WORKER_ENABLED": "0",
        "PURCHASE_REVIEW_REQUIRED": "0",
        "LUNAKEY_NETFLIX_API_KEY": "test-only-key", "LUNAKEY_NETFLIX_API_SECRET": "test-only-secret",
        "PAYMENT_TRANSFER_PREFIX": "TESTNF", "PAYMENT_TRANSFER_DIGITS": "3",
        "PAYMENT_CODE_REUSE_DELAY_SECONDS": "86400", "VIETQR_ACCOUNT_NO": "TESTACCOUNT",
        "PAYMENT_WEBHOOK_ENABLED": "1", "SEPAY_WEBHOOK_SECRET": "test-only-webhook-secret",
        "LUNAKEY_WORKER_ENABLED": "0", "SPOTIFY_COMPLETION_WORKER_ENABLED": "0",
        "TELEGRAM_BOT_TOKEN": "", "TELEGRAM_CHAT_ID": "", "EMAIL": "", "PASSWORD": "",
    }.items():
        monkeypatch.setenv(key, value)
    from cryptography.fernet import Fernet
    monkeypatch.setenv("NETFLIX_KEY_ENCRYPTION_KEY", Fernet.generate_key().decode())
    from flask import Flask
    from locket import db, payment_service
    from locket.netflix import bp, client as provider, storage
    from locket.admin_api import admin_api_bp
    from locket.sepay_webhook import sepay_webhook_bp
    from locket.token_auth import create_access_token, create_token_family

    db.close_conn()
    with patch.object(db, "_migrate_legacy_files"):
        db.init(force=True)
    app = Flask("netflix-tests")
    app.config.update(TESTING=True, SECRET_KEY="test-netflix-flask-secret-1234567890")
    app.register_blueprint(bp)
    app.register_blueprint(admin_api_bp)
    app.register_blueprint(sepay_webhook_bp)
    from locket.checkout_review import bp as checkout_review_bp
    app.register_blueprint(checkout_review_bp)
    user_id = db.create_user("buyer@example.invalid", "nf_buyer", "Buyer", "unused")
    other_id = db.create_user("other@example.invalid", "nf_other", "Other", "unused")
    admin_id = db.create_user("admin@example.invalid", "nf_admin", "Admin", "unused", role="admin")
    db.get_conn().execute("INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,1000,?)", (user_id, time.time()))
    products = [dict(plan="1m", product="netflix", months=1, price=5000, stock=10, available=True)]
    storage.sync_catalog(products)
    storage.set_product("1m", display_name="Netflix Test", retail_price_vnd=10000, is_enabled=True)

    def authenticated_client(uid):
        client = app.test_client()
        with client.session_transaction() as session:
            session["csrf_token"] = "netflix-test-csrf"
        family_id, _, _ = create_token_family(uid)
        return client, {"Authorization": "Bearer " + create_access_token(uid, family_id), "X-CSRF-Token": "netflix-test-csrf"}

    client, headers = authenticated_client(user_id)

    def qr(key="netflix-test-request"):
        response = client.post("/api/netflix/payments", headers=headers, json={"plan": "1m", "idempotency_key": key})
        assert response.status_code == 201, response.get_json()
        return response.get_json()

    def expire(payment_id):
        db.get_conn().execute("UPDATE payment_orders SET expires_at=? WHERE id=?", (time.time() - 60, payment_id))

    def renew(payment):
        expire(payment["payment_id"])
        storage.expire_pending_payments()
        response = client.post("/api/netflix/payments/" + payment["payment_code"] + "/renew", headers=headers)
        assert response.status_code == 200, response.get_json()
        return response.get_json()["payment"]

    with patch.object(provider.NetflixClient, "_request", side_effect=AssertionError("Unexpected provider network call")):
        yield SimpleNamespace(app=app, db=db, payments=payment_service, storage=storage, client=client,
            headers=headers, user_id=user_id, other_id=other_id, admin_id=admin_id,
            authenticated_client=authenticated_client, qr=qr, expire=expire, renew=renew, products=products)
    db.close_conn()
