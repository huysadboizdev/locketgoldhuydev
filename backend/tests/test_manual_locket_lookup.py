"""Offline manual Locket lookups must survive retirement of the old provider."""
import hashlib
import json
import os
import sys
import tempfile
import time
import unittest
from unittest.mock import MagicMock, patch

_fd, _db_path = tempfile.mkstemp(suffix=".db")
os.close(_fd)
os.environ.update({
    "LOCKET_DB": _db_path,
    "FLASK_SECRET_KEY": "manual-lookup-test-flask-secret-123456",
    "JWT_SECRET": "manual-lookup-test-jwt-secret-123456789",
    "REFRESH_TOKEN_PEPPER": "manual-lookup-test-pepper-123456789",
    "ADMIN_PASSWORD": "manual-lookup-admin-password-12345", "ADMIN_EMAIL": "manual-admin@example.com", "ADMIN_USERNAME": "manual_admin",
    "LUNAKEY_API_KEY": "", "LUNAKEY_ENABLED": "0", "LUNAKEY_WORKER_ENABLED": "0",
    "EMAIL": "", "PASSWORD": "", "TELEGRAM_NOTIFICATIONS_ENABLED": "0",
    "REVENUECAT_PUBLIC_KEY": "",
    "NETFLIX_WORKER_ENABLED": "0", "SPOTIFY_COMPLETION_WORKER_ENABLED": "0",
})
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# Never load local provider credentials or make a real request in this suite.
with patch("dotenv.load_dotenv", return_value=False):
    from locket import create_app, db, lunakey_service
    from locket.token_auth import create_access_token, create_token_family
from locket.user_auth import reset_rate_limits
from werkzeug.security import generate_password_hash


class ManualLocketLookupTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with patch("dotenv.load_dotenv", return_value=False):
            cls.app = create_app()
        cls.app.config["TESTING"] = True
        db.get_conn().execute(
            "INSERT INTO users (id,email,username,display_name,password_hash,is_active,role,created_at) "
            "VALUES (501,'manual@example.com','manual-user','Manual User',?,1,'user',?)",
            (generate_password_hash("password-12345"), time.time()),
        )
        cls.plan_id = db.create_plan(name="Manual Locket", slug="manual-lookup-test",
            duration_days=180, price_vnd=30000, supported_platforms="all",
            activation_provider="manual_locket_pro")
        cls.other_plan_id = db.create_plan(name="Other Manual", slug="manual-lookup-other",
            duration_days=180, price_vnd=30000, activation_provider="manual_locket_pro")

    @classmethod
    def tearDownClass(cls):
        db.close_conn()
        for suffix in ("", "-wal", "-shm"):
            try:
                os.remove(_db_path + suffix)
            except OSError:
                pass

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        csrf = self.client.get("/api/auth/csrf").get_json()["csrf_token"]
        family, _, _ = create_token_family(user_id=501)
        self.headers = {"Authorization": f"Bearer {create_access_token(501, family)}",
                        "X-CSRF-Token": csrf}
        self.pool = MagicMock()
        self.pool.list_ids.return_value = ["healthy-slot"]
        self.queue = MagicMock()
        self.profile = {"result": {"data": {"uid": "verified-uid", "username": "CanonicalUser",
                         "first_name": "Real", "last_name": "User",
                         "profile_picture_url": "https://example.com/avatar.jpg"}}}
        self.subscriber = {"subscriber": {"entitlements": {}}}
        self.queue.call_round_robin.side_effect = lambda method, value: (
            self.profile if method == "getUserByUsername" else self.subscriber)
        self.patches = [patch.object(self.app, "rotator", self.pool),
                        patch.object(self.app, "queue_manager", self.queue),
                        patch("locket.providers.lunakey.LunaKeyClient", side_effect=AssertionError("old provider used")),
                        patch("urllib.request.urlopen", side_effect=AssertionError("network forbidden")),
                        patch("requests.sessions.Session.request", side_effect=AssertionError("network forbidden"))]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)

    def lookup(self, path="/api/lunakey/lookup"):
        return self.client.post(path, headers=self.headers,
            json={"plan_id": self.plan_id, "username": "https://locket.cam/CanonicalUser"})

    def use_historical_manual_plan(self):
        # Keep verifying the original manual provider's eligibility behavior;
        # bypass only the independent retirement guard for this historical row.
        db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?", (self.plan_id,))
        self.addCleanup(lambda: db.get_conn().execute(
            "UPDATE plans SET activation_provider='manual_locket_pro' WHERE id=?", (self.plan_id,)))
        guard = patch.object(db, "is_retired_plan", return_value=False)
        guard.start()
        self.addCleanup(guard.stop)

    def test_manual_lookup_works_with_old_api_disabled_and_server_binds_confirmation(self):
        response = self.lookup()
        self.assertEqual(response.status_code, 200, response.get_json())
        body = response.get_json()
        self.assertIs(body["profile"]["has_gold"], False)
        self.assertEqual(body["profile"]["name"], "Real User")
        self.queue.call_round_robin.assert_any_call("getUserByUsername", "CanonicalUser")
        self.queue.call_round_robin.assert_any_call("getSubscriber", "verified-uid")
        token = body["lookup_token"]
        self.assertIsNone(lunakey_service.consume_confirmation(999, self.plan_id, token))
        self.assertIsNone(lunakey_service.consume_confirmation(501, self.other_plan_id, token))
        confirmation = lunakey_service.consume_confirmation(501, self.plan_id, token)
        self.assertEqual(confirmation["provider"], "manual_locket_pro")
        self.assertEqual(confirmation["uid"], "verified-uid")

    def test_neutral_lookup_endpoint_preserves_compatibility_alias(self):
        response = self.lookup("/api/locket/lookup")
        self.assertEqual(response.status_code, 200, response.get_json())

    def test_absent_account_pool_returns_explicit_readiness_error(self):
        self.pool.list_ids.return_value = []
        response = self.lookup()
        self.assertEqual(response.status_code, 503, response.get_json())
        self.assertEqual(response.get_json()["error"], "manual_lookup_unavailable")
        self.queue.call_round_robin.assert_not_called()
        with self.app.app_context():
            plan = db.get_plan_by_id(self.plan_id)
            self.assertEqual(lunakey_service.plan_readiness(plan), [])
            self.assertEqual(lunakey_service.plan_readiness({**plan, "activation_provider": "manual_locket"}),
                ["manual_lookup_unavailable"])

    def test_profile_errors_and_unresolved_profiles_do_not_create_confirmation(self):
        for value in ({}, {"result": {"data": {}}}, {"result": {"data": {"uid": None}}}):
            with self.subTest(profile=value):
                self.profile = value
                response = self.lookup()
                self.assertEqual(response.status_code, 404, response.get_json())
        self.queue.call_round_robin.side_effect = RuntimeError("secret upstream detail")
        response = self.lookup()
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("secret", str(response.get_json()))

    def test_gold_unknown_or_malformed_blocks_lookup_without_issuing_token(self):
        for value in ({}, {"subscriber": {}}, {"subscriber": {"entitlements": None}},
                      {"subscriber": {"entitlements": {"Gold": {}}}},
                      {"subscriber": {"entitlements": {"Gold": {"expires_date": "bad"}}}}):
            with self.subTest(subscriber=value):
                self.subscriber = value
                response = self.lookup()
                self.assertEqual(response.status_code, 502, response.get_json())
                self.assertEqual(response.get_json()["error"], "gold_check_unavailable")
                self.assertNotIn("lookup_token", response.get_json())
        def unavailable(method, value):
            if method == "getSubscriber":
                raise TimeoutError("subscriber secret")
            return self.profile
        self.queue.call_round_robin.side_effect = unavailable
        self.assertEqual(self.lookup().status_code, 502)

    def test_gold_unknown_blocks_both_payments_even_when_renewal_enabled(self):
        self.use_historical_manual_plan()
        # Simulate a historical/manual DB setting, bypassing plan normalization.
        db.get_conn().execute("UPDATE plans SET allow_existing_gold=1 WHERE id=?", (self.plan_id,))
        self.addCleanup(db.update_plan, self.plan_id, allow_existing_gold=False)
        token = "unknown-gold-confirmation"
        db.create_provider_lookup(hashlib.sha256(token.encode()).hexdigest(), "lunakey", 501,
            self.plan_id, "CanonicalUser", "verified-uid", json.dumps({"has_gold": None}),
            time.time() + 300)
        before = db.get_conn().execute("SELECT COUNT(*) FROM activation_orders").fetchone()[0]
        for endpoint in ("/api/orders/coin", "/api/payments/plan"):
            response = self.client.post(endpoint, headers=self.headers, json={
                "plan_id": self.plan_id, "platform": "ios", "username": "CanonicalUser",
                "lookup_token": token, "contact_zalo": "0912345678"})
            self.assertEqual(response.status_code, 409, response.get_json())
            self.assertEqual(response.get_json()["error"], "gold_check_unavailable")
        after = db.get_conn().execute("SELECT COUNT(*) FROM activation_orders").fetchone()[0]
        self.assertEqual(before, after)

    def test_public_fallback_verifies_uid_without_fabricating_display_profile(self):
        self.pool.list_ids.return_value = []
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": "test-public-key"}), \
             patch("locket.user_resolver.resolve_locket_uid", return_value="A" * 28) as resolve, \
             patch("locket.locket_api.LocketAPI.getSubscriber", return_value=self.subscriber) as subscriber:
            response = self.lookup()
        self.assertEqual(response.status_code, 200, response.get_json())
        profile = response.get_json()["profile"]
        self.assertEqual(profile["uid"], "A" * 28)
        self.assertIsNone(profile["name"])
        self.assertIsNone(profile["avatar"])
        self.assertIs(profile["has_gold"], False)
        resolve.assert_called_once_with("CanonicalUser")
        subscriber.assert_called_once_with("A" * 28)
        self.queue.call_round_robin.assert_not_called()

    def test_public_fallback_requires_remote_uid_and_verified_gold(self):
        self.pool.list_ids.return_value = []
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": "test-public-key"}), \
             patch("locket.user_resolver.resolve_locket_uid", return_value=None) as resolve, \
             patch("locket.locket_api.LocketAPI.getSubscriber") as subscriber:
            response = self.lookup()
            self.assertEqual(response.status_code, 404, response.get_json())
            subscriber.assert_not_called()
            resolve.return_value = "A" * 28
            for value in ({}, {"subscriber": {"entitlements": {"Gold": {}}}}):
                subscriber.return_value = value
                self.assertEqual(self.lookup().get_json()["error"], "gold_check_unavailable")
            subscriber.side_effect = TimeoutError("upstream secret")
            self.assertEqual(self.lookup().get_json()["error"], "gold_check_unavailable")

    def test_public_fallback_rejects_uid_invites_and_unsafe_handles_without_fetch(self):
        self.pool.list_ids.return_value = []
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": "test-public-key"}), \
             patch("locket.user_resolver.resolve_locket_uid") as resolve:
            for value in ("A" * 28, "https://locket.cam/invites/" + "A" * 28,
                          "https://evil.example/account", "https://[", "a?unsafe=yes", "a/b"):
                response = self.client.post("/api/locket/lookup", headers=self.headers,
                    json={"plan_id": self.plan_id, "username": value})
                self.assertEqual(response.status_code, 400, response.get_json())
                self.assertEqual(response.get_json()["error"], "manual_username_required")
            resolve.assert_not_called()

    def test_failed_native_pool_can_fallback_to_verified_public_profile(self):
        self.queue.call_round_robin.side_effect = TimeoutError("pool unavailable")
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": "test-public-key"}), \
             patch("locket.user_resolver.resolve_locket_uid", return_value="A" * 28), \
             patch("locket.locket_api.LocketAPI.getSubscriber", return_value=self.subscriber):
            self.assertEqual(self.lookup().status_code, 200)

    def test_known_gold_product_stays_ineligible_even_with_expired_entitlement(self):
        self.use_historical_manual_plan()
        self.subscriber = {"subscriber": {"entitlements": {"Gold": {
            "product_identifier": "locket_199_1m", "expires_date": "2000-01-01T00:00:00Z"}}}}
        response = self.lookup()
        self.assertIs(response.get_json()["profile"]["has_gold"], True)
        payment = self.client.post("/api/payments/plan", headers=self.headers, json={
            "plan_id": self.plan_id, "platform": "ios", "username": "CanonicalUser",
            "lookup_token": response.get_json()["lookup_token"], "contact_zalo": "0912345678"})
        self.assertEqual(payment.status_code, 409, payment.get_json())
        self.assertEqual(payment.get_json()["error"], "existing_gold_not_supported")

    def test_legacy_manual_confirmation_still_pays_using_server_identity(self):
        self.use_historical_manual_plan()
        token = "legacy-verified-confirmation"
        db.create_provider_lookup(hashlib.sha256(token.encode()).hexdigest(), "lunakey", 501,
            self.plan_id, "legacy.manual", "legacy-uid", json.dumps({"has_gold": False}),
            time.time() + 300)
        response = self.client.post("/api/payments/plan", headers=self.headers, json={
            "plan_id": self.plan_id, "platform": "ios", "username": "forged.username",
            "uid": "forged-uid", "lookup_token": token, "contact_zalo": "0912345678"})
        self.assertEqual(response.status_code, 200, response.get_json())
        order = db.get_activation_order_by_id(response.get_json()["activation_order_id"])
        self.assertEqual(order["provider_uid"], "legacy-uid")
        self.assertEqual(order["provider_username"], "legacy.manual")

    def test_readiness_outside_app_context_is_local_configuration_only(self):
        from locket.manual_locket_service import readiness
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": ""}):
            self.assertEqual(readiness(), ["manual_lookup_unavailable"])
        with patch.dict(os.environ, {"REVENUECAT_PUBLIC_KEY": "test-public-key"}):
            self.assertEqual(readiness(), [])
