"""Frame outbox uses temporary SQLite and mocked Telegram transport exclusively."""

import hashlib
import io
import json
from pathlib import Path
import sqlite3
import sys
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock

import pytest
import requests
from flask import Flask
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def queue(tmp_path, monkeypatch):
    from locket.frames import notifications

    path = tmp_path / "frames.sqlite"
    conn = sqlite3.connect(path, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
        CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,display_name TEXT);
        CREATE TABLE locket_frames(id INTEGER PRIMARY KEY,source_key TEXT,name TEXT,sha256 TEXT);
        CREATE TABLE frame_requests(id INTEGER PRIMARY KEY,request_code TEXT,user_id INTEGER,
            locket_username TEXT,frame_id INTEGER,frame_name_snapshot TEXT,
            frame_sha256_snapshot TEXT,status TEXT,created_at REAL);
        INSERT INTO users VALUES(1,'website<&','Website customer');
        INSERT INTO locket_frames VALUES(1,'source-frame','Frame original','unused');
    """)
    notifications.migrate(conn)
    data = io.BytesIO()
    Image.new("RGBA", (2, 2), (200, 0, 0, 100)).save(data, format="PNG")
    png = data.getvalue()
    sha = hashlib.sha256(png).hexdigest()
    image = tmp_path / (sha + ".png")
    image.write_bytes(png)
    conn.execute("INSERT INTO frame_requests VALUES(1,'FRAME-000001',1,'friend',1,?,?, 'pending',0)",
                 ("Frame <original>", sha))
    for name, value in {
        "TELEGRAM_BOT_TOKEN": "fake-secret-token", "TELEGRAM_CHAT_ID": "fake-chat",
        "TELEGRAM_NOTIFICATIONS_ENABLED": "1", "TELEGRAM_NOTIFY_FRAME_REQUESTS": "1",
        "FRAME_NOTIFICATION_WORKER_ENABLED": "1", "TELEGRAM_ALLOW_TEST_DELIVERY": "0",
        "TELEGRAM_ADMIN_ORDERS_URL": "https://shop.example/admin?tab=orders",
    }.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("TELEGRAM_FRAME_ADMIN_URL", raising=False)
    monkeypatch.setattr(notifications.db, "get_conn", lambda: conn)
    # Every test rejects accidental unmocked HTTP, including setup and worker startup.
    monkeypatch.setattr(requests, "post", Mock(side_effect=AssertionError("real_http_forbidden")))
    yield notifications, conn, path, image, png
    conn.close()


def enqueue(queue, **kwargs):
    notifications, conn, *_ = queue
    conn.execute("BEGIN IMMEDIATE")
    result = notifications.enqueue(conn, 1, now=0, **kwargs)
    conn.execute("COMMIT")
    return result


def row(queue):
    return dict(queue[1].execute("SELECT * FROM frame_notification_events").fetchone())


def test_enqueue_is_transactional_unique_and_snapshots_only_approved_fields(queue):
    n, conn, *_ = queue
    with pytest.raises(ValueError, match="business_transaction"):
        n.enqueue(conn, 1)
    conn.execute("BEGIN IMMEDIATE")
    n.enqueue(conn, 1, now=0)
    conn.execute("ROLLBACK")
    assert conn.execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 0
    enqueue(queue)
    conn.execute("UPDATE users SET username='changed'")
    conn.execute("UPDATE locket_frames SET source_key='changed'")
    enqueue(queue)
    assert conn.execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 1
    payload = json.loads(row(queue)["payload_json"])
    assert payload["customer_username"] == "website<&"
    assert payload["frame_source_key"] == "source-frame"
    assert payload["frame_name"] == "Frame <original>"
    assert "fake-secret-token" not in row(queue)["payload_json"]
    requests.post.assert_not_called()


def test_claim_persists_restart_expires_to_unclear_and_fences_stale_sender(queue):
    n, conn, path, *_ = queue
    enqueue(queue)
    claimed = n.claim(now=10, lease_seconds=30)
    assert claimed["status"] == "sending" and claimed["attempt_count"] == 1
    assert n.claim(now=11) is None
    assert n.claim(now=41) is None
    assert row(queue)["status"] == "unclear"
    assert not n.finish(claimed["id"], claimed["lease_token"], {"status": "sent", "message_id": 3}, now=42)
    assert sqlite3.connect(path).execute("SELECT status FROM frame_notification_events").fetchone()[0] == "unclear"


def test_finish_rejects_expired_lease_even_without_another_claimer(queue):
    n, *_ = queue
    enqueue(queue)
    claimed = n.claim(now=10, lease_seconds=30)
    assert not n.finish(claimed["id"], claimed["lease_token"], {"status": "sent", "message_id": 3}, now=41)
    assert row(queue)["status"] == "unclear"


def test_concurrent_claimers_claim_only_once(queue, monkeypatch):
    n, conn, path, *_ = queue
    enqueue(queue)
    def claim():
        separate = sqlite3.connect(path, isolation_level=None, timeout=5)
        separate.row_factory = sqlite3.Row
        try:
            return n.claim(conn=separate, now=1)
        finally:
            separate.close()
    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(lambda _: claim(), range(2)))
    assert sum(result is not None for result in results) == 1


def test_rate_limits_are_bounded_and_success_needs_positive_integer_id(queue):
    n, *_ = queue
    enqueue(queue)
    for attempt in range(5):
        event = n.claim(now=attempt * 4000)
        assert event is not None
        assert n.finish(event["id"], event["lease_token"], {"status": "retry", "error_code": "rate_limited", "retry_after": 99999}, now=attempt * 4000)
    assert row(queue)["status"] == "failed"
    assert row(queue)["attempt_count"] == 5
    assert n.claim(now=99999) is None


@pytest.mark.parametrize("message_id", [None, True, 0, -1, "44"])
def test_missing_or_invalid_success_id_is_unclear(queue, message_id):
    n, *_ = queue
    enqueue(queue)
    event = n.claim(now=0)
    n.finish(event["id"], event["lease_token"], {"status": "sent", "message_id": message_id}, now=1)
    assert row(queue)["status"] == "unclear"


def test_retry_is_explicit_for_unclear_and_refuses_sent_sending_or_disabled(queue, monkeypatch):
    n, conn, *_ = queue
    enqueue(queue)
    for status in ("sending", "sent"):
        conn.execute("UPDATE frame_notification_events SET status=?", (status,))
        conn.execute("BEGIN IMMEDIATE")
        with pytest.raises(ValueError, match="retry_not_allowed"):
            n.retry(conn, 1, confirm_unclear=True)
        conn.execute("ROLLBACK")
    conn.execute("UPDATE frame_notification_events SET status='unclear'")
    conn.execute("BEGIN IMMEDIATE")
    with pytest.raises(ValueError, match="unclear_confirmation_required"):
        n.retry(conn, 1)
    result = n.retry(conn, 1, confirm_unclear=True, now=7)
    conn.execute("COMMIT")
    assert result["status"] == "pending" and result["attempt_count"] == 0
    monkeypatch.setenv("TELEGRAM_NOTIFY_FRAME_REQUESTS", "0")
    conn.execute("BEGIN IMMEDIATE")
    with pytest.raises(ValueError, match="retry_not_configured"):
        n.retry(conn, 1)
    conn.execute("ROLLBACK")


def test_disabled_or_unconfigured_worker_leaves_queue_pending(queue, monkeypatch):
    from locket.frames.notification_worker import FrameNotificationWorker
    n, *_ = queue
    enqueue(queue)
    for env in ("TELEGRAM_NOTIFY_FRAME_REQUESTS", "TELEGRAM_NOTIFICATIONS_ENABLED", "FRAME_NOTIFICATION_WORKER_ENABLED"):
        monkeypatch.setenv(env, "0")
        assert not FrameNotificationWorker().process_once()
        assert row(queue)["status"] == "pending" and row(queue)["attempt_count"] == 0
        monkeypatch.setenv(env, "1")
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert not FrameNotificationWorker().process_once()
    assert row(queue)["attempt_count"] == 0


def test_testing_app_never_starts_worker_or_attempts_delivery(queue, monkeypatch):
    from locket.frames.notification_worker import FrameNotificationWorker
    app = Flask(__name__)
    app.config["TESTING"] = True
    worker = FrameNotificationWorker(app)
    enqueue(queue)
    worker.start()
    assert worker._thread is None
    assert not worker.process_once()
    monkeypatch.setenv("TELEGRAM_ALLOW_TEST_DELIVERY", "1")
    worker.start()
    assert worker._thread is None
    requests.post.assert_not_called()


def test_worker_posts_snapshot_png_outside_transaction_with_safe_caption(queue, monkeypatch):
    from locket.frames import catalog
    from locket.frames.notification_worker import FrameNotificationWorker
    n, conn, _, image, png = queue
    enqueue(queue)
    monkeypatch.setattr(catalog, "image_path", lambda sha: image)
    def post(url, **kwargs):
        assert not conn.in_transaction
        assert url.endswith("/sendPhoto")
        assert kwargs["files"]["photo"][1] == png
        assert kwargs["files"]["photo"][2] == "image/png"
        data = kwargs["data"]
        assert data["parse_mode"] == "HTML"
        assert "FRAME-000001" in data["caption"]
        assert "website&lt;&amp;" in data["caption"]
        assert "Frame &lt;original&gt;" in data["caption"]
        assert "source-frame" in data["caption"] and "friend" in data["caption"]
        assert "07:00" in data["caption"] and "Việt Nam" in data["caption"]
        assert "thủ công" in data["caption"]
        keyboard = json.loads(data["reply_markup"])
        assert keyboard["inline_keyboard"][0][0]["url"] == "https://shop.example/admin?tab=frame-requests&request_id=1"
        assert kwargs["allow_redirects"] is False
        return Mock(status_code=200, json=lambda: {"ok": True, "result": {"message_id": 88}})
    monkeypatch.setattr(requests, "post", post)
    assert FrameNotificationWorker().process_once()
    assert row(queue)["status"] == "sent" and row(queue)["telegram_message_id"] == 88
    assert not FrameNotificationWorker().process_once()


@pytest.mark.parametrize("outcome,expected", [(429,"pending"),(400,"failed"),(401,"failed"),(403,"failed"),(500,"unclear"),("timeout","unclear"),("connection","unclear"),("badjson","unclear")])
def test_transport_failure_states_never_leak_response_or_token(queue, monkeypatch, outcome, expected, caplog):
    from locket.frames import catalog
    from locket.frames.notification_worker import FrameNotificationWorker
    n, _, _, image, _ = queue
    enqueue(queue)
    monkeypatch.setattr(catalog, "image_path", lambda sha: image)
    if outcome in ("timeout", "connection"):
        error = requests.Timeout if outcome == "timeout" else requests.ConnectionError
        monkeypatch.setattr(requests, "post", Mock(side_effect=error("fake-secret-token raw response")))
    else:
        response = Mock(status_code=outcome if type(outcome) is int else 200)
        response.json = Mock(side_effect=ValueError("raw response")) if outcome == "badjson" else Mock(return_value={"description":"fake-secret-token raw response", "parameters":{"retry_after": 17}})
        monkeypatch.setattr(requests, "post", Mock(return_value=response))
    assert FrameNotificationWorker().process_once()
    assert row(queue)["status"] == expected
    assert "fake-secret-token" not in str(row(queue)) + caplog.text
    assert "raw response" not in str(row(queue)) + caplog.text


def test_corrupt_or_replaced_png_is_failed_without_transport(queue, monkeypatch):
    from locket.frames import catalog
    from locket.frames.notification_worker import FrameNotificationWorker
    _, _, _, image, _ = queue
    enqueue(queue)
    image.write_bytes(b"not a PNG")
    monkeypatch.setattr(catalog, "image_path", lambda sha: image)
    assert FrameNotificationWorker().process_once()
    assert row(queue)["status"] == "failed"
    requests.post.assert_not_called()


@pytest.mark.parametrize("value", ["http://shop.example/admin", "https://user:pass@shop.example", "https://shop.example/\nbad", "https://shop.example:99999", "javascript:alert(1)"])
def test_admin_button_rejects_unsafe_explicit_url(queue, monkeypatch, value):
    n, *_ = queue
    monkeypatch.setenv("TELEGRAM_FRAME_ADMIN_URL", value)
    _, keyboard = n.build_message({"request_id": 1})
    assert keyboard is None


def test_caption_stays_below_telegram_photo_limit_for_escaped_input(queue):
    n, *_ = queue
    caption, _ = n.build_message(dict.fromkeys(("request_code", "customer_username", "locket_username", "frame_name", "frame_source_key"), "<&" * 1000))
    # Telegram counts HTML entities after parsing; even raw markup stays bounded.
    assert len(caption) <= 1024


def test_disabled_after_claim_does_not_consume_attempt_and_worker_recovers(queue, monkeypatch):
    n, *_ = queue
    enqueue(queue)
    event = n.claim(now=0)
    n.finish(event["id"], event["lease_token"], {"status": "disabled", "error_code": "delivery_disabled"}, now=1)
    assert row(queue)["status"] == "pending" and row(queue)["attempt_count"] == 0
    assert n.claim(now=60) is None
    assert n.claim(now=61) is not None


def test_malformed_payload_is_failed_without_transport(queue):
    from locket.frames.notification_worker import FrameNotificationWorker
    n, conn, *_ = queue
    enqueue(queue)
    conn.execute("UPDATE frame_notification_events SET payload_json='[]'")
    assert FrameNotificationWorker().process_once()
    assert row(queue)["status"] == "failed"
    assert row(queue)["last_error_code"] == "invalid_payload"
    requests.post.assert_not_called()


def test_migration_does_not_backfill_historical_requests_or_commit_business_transaction(queue):
    n, conn, *_ = queue
    conn.execute("BEGIN IMMEDIATE")
    n.migrate(conn)
    assert conn.in_transaction
    conn.execute("ROLLBACK")
    assert conn.execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 0


def test_bad_error_metadata_cannot_be_persisted(queue):
    n, *_ = queue
    enqueue(queue)
    event = n.claim(now=0)
    n.finish(event["id"], event["lease_token"], {"status": "failed", "error_code": "https://fake-secret-token/raw-response"}, now=1)
    assert row(queue)["last_error_code"] is None


def test_explicit_admin_base_retains_path_but_replaces_stale_selection(queue, monkeypatch):
    n, *_ = queue
    monkeypatch.setenv("TELEGRAM_FRAME_ADMIN_URL", "https://admin.example/control?tab=old&request_id=999&lang=vi#old")
    _, keyboard = n.build_message({"request_id": 1})
    assert keyboard["inline_keyboard"][0][0]["url"] == "https://admin.example/control?lang=vi&tab=frame-requests&request_id=1"


@pytest.mark.parametrize("outcome,expected", [(429,"retry"),(500,"unclear"),(400,"failed")])
def test_telegram_body_rejections_classified_even_with_http_200(queue, monkeypatch, outcome, expected):
    from locket.frames import catalog
    n, _, _, image, _ = queue
    enqueue(queue)
    monkeypatch.setattr(catalog, "image_path", lambda sha: image)
    monkeypatch.setattr(requests, "post", Mock(return_value=Mock(status_code=200, json=lambda: {"ok": False,"error_code": outcome})))
    assert n.send_event(json.loads(row(queue)["payload_json"]))["status"] == expected


def test_matched_checksum_with_invalid_png_is_failed_without_transport(queue, monkeypatch):
    from locket.frames import catalog
    n, _, _, image, _ = queue
    image.write_bytes(b"not a PNG")
    sha = hashlib.sha256(image.read_bytes()).hexdigest()
    monkeypatch.setattr(catalog, "image_path", lambda value: image)
    assert n.send_event({"frame_sha256": sha}) == {"status": "failed", "error_code": "invalid_frame_image"}
    requests.post.assert_not_called()
