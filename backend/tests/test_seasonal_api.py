"""Seasonal routes use real JWT/CSRF and an isolated SQLite database."""
import os
import tempfile
import unittest

os.environ["PYTHON_DOTENV_DISABLED"] = "1"
os.environ["BEHIND_HTTPS"] = "0"
os.environ["FLASK_SECRET_KEY"] = "seasonal-test-flask-secret-12345678"
os.environ["JWT_SECRET"] = "seasonal-test-jwt-secret-12345678"
os.environ["REFRESH_TOKEN_PEPPER"] = "seasonal-test-refresh-pepper-12345678"
os.environ["ADMIN_EMAIL"] = "seasonal-admin@example.test"
os.environ["ADMIN_USERNAME"] = "seasonaladmin"
os.environ["ADMIN_PASSWORD"] = "SeasonalAdminTestPassword123!"
os.environ["LUNAKEY_WORKER_ENABLED"] = "0"
os.environ["SPOTIFY_COMPLETION_WORKER_ENABLED"] = "0"
os.environ["NETFLIX_WORKER_ENABLED"] = "0"
os.environ["NETFLIX_NOTIFICATION_WORKER_ENABLED"] = "0"

from locket import create_app, db, site_settings
from locket.token_auth import create_access_token, create_token_family


class SeasonalApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix="seasonal-api-")
        os.environ["LOCKET_DB"] = os.path.join(cls.directory.name, "test.db")
        db.close_conn()
        db._initialized = False
        cls.app = create_app()
        cls.app.config["TESTING"] = True
        cls.admin_id = db.get_conn().execute("SELECT id FROM users WHERE role='admin'").fetchone()["id"]
        cls.user_id = db.create_user(email="seasonal-user@example.test", username="seasonaluser",
                                     display_name="Test", password_hash="unused-test-hash", role="user")

    @classmethod
    def tearDownClass(cls):
        db.close_conn()
        cls.directory.cleanup()

    def setUp(self):
        self.client = self.app.test_client()
        db.get_conn().execute("DELETE FROM site_settings WHERE key IN ('seasonal','maintenance')")
        self.csrf = self.client.get("/api/auth/csrf").get_json()["csrf_token"]
        family, _, _ = create_token_family(self.admin_id)
        self.headers = {"Authorization": "Bearer " + create_access_token(self.admin_id, family),
                        "X-CSRF-Token": self.csrf}

    def test_read_and_write_enforce_admin_auth_and_csrf(self):
        self.assertEqual(self.client.get("/api/admin/seasonal").status_code, 401)
        self.assertEqual(self.client.put("/api/admin/seasonal", json={}).status_code, 401)
        family, _, _ = create_token_family(self.user_id)
        user_headers = {"Authorization": "Bearer " + create_access_token(self.user_id, family)}
        self.assertEqual(self.client.get("/api/admin/seasonal", headers=user_headers).status_code, 403)
        missing_csrf = {"Authorization": self.headers["Authorization"]}
        self.assertEqual(self.client.put("/api/admin/seasonal", json={}, headers=missing_csrf).status_code, 403)
        self.assertEqual(self.client.get("/api/admin/seasonal", headers=self.headers).status_code, 200)

    def test_save_persists_and_public_settings_expose_resolved_calendar(self):
        patch = {"mode": "manual", "manual_theme": "mid_autumn", "effects": "off",
                 "events": [{"id": "tet", "greeting": "Năm mới vui vẻ"}]}
        response = self.client.put("/api/admin/seasonal", json=patch, headers=self.headers)
        self.assertEqual(response.status_code, 200)
        result = response.get_json()["seasonal"]
        self.assertEqual(result["active_theme"], "mid_autumn")
        self.assertEqual(len(result["events"]), 7)
        self.assertIn("no-store", response.headers.get("Cache-Control", ""))
        stored = site_settings.get_seasonal_config()
        self.assertEqual(stored["effects"], "off")
        self.assertNotIn("server_now", stored)
        public = self.client.get("/api/site-settings").get_json()
        self.assertEqual(public["seasonal"]["active_theme"], "mid_autumn")
        self.assertIn("theme", public)
        self.assertIn("layout", public)
        self.assertEqual(site_settings.get_theme(), {"name": "gold"})
        audit = db.get_conn().execute("SELECT action FROM admin_audit_logs WHERE action='seasonal_update'").fetchone()
        self.assertIsNotNone(audit)

    def test_invalid_json_or_payload_does_not_write(self):
        for value in ([], None, {"mode": "bad"}, {"events": [{"id": "tet", "enabled": "false"}]}):
            response = self.client.put("/api/admin/seasonal", json=value, headers=self.headers)
            self.assertEqual(response.status_code, 400, value)
            self.assertEqual(response.get_json()["error"], "validation_error")
        self.assertIsNone(db.get_conn().execute("SELECT value FROM site_settings WHERE key='seasonal'").fetchone())

    def test_partial_event_save_preserves_other_preferences(self):
        first = self.client.put("/api/admin/seasonal", headers=self.headers,
                                json={"mode": "off", "events": [{"id": "tet", "priority": 123}]})
        self.assertEqual(first.status_code, 200)
        second = self.client.put("/api/admin/seasonal", headers=self.headers,
                                 json={"events": [{"id": "tet", "greeting": "Happy New Year"}]})
        self.assertEqual(second.status_code, 200)
        saved = second.get_json()["seasonal"]
        self.assertEqual(saved["mode"], "off")
        self.assertEqual(saved["events"][-1]["priority"], 123)
        self.assertEqual(saved["events"][-1]["greeting"], "Happy New Year")

    def test_corrupt_stored_configuration_falls_back_safely(self):
        db.get_conn().execute("INSERT INTO site_settings (key,value,updated_at) VALUES ('seasonal', ?, 0)",
                              ('{"mode":"invalid","events":[{}]}',))
        response = self.client.get("/api/admin/seasonal", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["seasonal"]["mode"], "auto")
