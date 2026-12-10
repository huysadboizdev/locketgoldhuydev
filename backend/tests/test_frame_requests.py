"""Offline HTTP contract for manual Locket frame requests."""
import threading
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from netflix_test_support import shop


@pytest.fixture
def frames(shop, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCKET_FRAMES_ROOT", str(tmp_path / "frames"))
    monkeypatch.setenv("FRAME_TELEGRAM_ENABLED", "0")
    from locket.frames import bp, storage
    if bp.name not in shop.app.blueprints:
        shop.app.register_blueprint(bp)
    storage.migrate(shop.db.get_conn())
    conn = shop.db.get_conn()
    conn.execute("DELETE FROM locket_frames")
    for fid, name, category, active, checksum in (
        (1, "Purple", "Cute", 1, "a" * 64),
        (2, "Blue", "Classic", 1, "b" * 64),
        (3, "Hidden", "Old", 0, "c" * 64),
    ):
        conn.execute("""INSERT INTO locket_frames
            (id,source_key,name,category,sha256,source_url,is_active,sort_order,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,1,1)""", (fid, "source-" + str(fid), name, category, checksum,
                                           "https://example.invalid/frame.png", active, fid))
    admin, admin_headers = shop.authenticated_client(shop.admin_id)
    other, other_headers = shop.authenticated_client(shop.other_id)
    return SimpleNamespace(**(vars(shop) | dict(storage=storage, admin=admin, admin_headers=admin_headers,
                           other=other, other_headers=other_headers, root=tmp_path / "frames")))


def submit(frames, username="frame.person", key="frame-request-001", **extra):
    return frames.client.post("/api/frame-requests", headers=frames.headers,
        json=dict(username=username, frame_id=1, idempotency_key=key, **extra))


def test_catalog_only_returns_active_server_owned_fields(frames):
    response = frames.client.get("/api/frames", headers=frames.headers)
    assert response.status_code == 200
    data = response.get_json()
    assert data["success"] is True
    assert {item["id"] for item in data["items"]} == {1, 2}
    assert set(data["categories"]) == {"Cute", "Classic"}
    assert set(data["items"][0]) == {"id", "source_key", "name", "category", "image_url"}
    assert data["items"][0]["image_url"] == "/api/frames/images/" + "a" * 64 + ".png"


def test_any_logged_in_user_can_submit_without_payment_and_replay(frames):
    response = submit(frames, user_id=frames.other_id, image_url="https://evil.invalid/a", status="completed")
    assert response.status_code == 201, response.get_json()
    created = response.get_json()
    assert created["idempotent"] is False
    item = created["request"]
    assert item["request_code"] == "FRAME-000001"
    assert item["user_id"] == frames.user_id
    assert item["status"] == "pending"
    assert item["frame_name_snapshot"] == "Purple"
    assert item["image_url"].startswith("/api/frames/images/")
    assert "admin_note" not in item and "handled_by_admin_id" not in item
    replay = submit(frames)
    assert replay.status_code == 200
    assert replay.get_json()["idempotent"] is True
    assert replay.get_json()["request"]["id"] == item["id"]
    conn = frames.db.get_conn()
    assert conn.execute("SELECT COUNT(*) FROM frame_requests").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM payment_orders").fetchone()[0] == 0


@pytest.mark.parametrize("body", [None, [], {}, {"username": "x", "frame_id": True, "idempotency_key": "frame-key"},
    {"username": "https://evil.invalid/x", "frame_id": 1, "idempotency_key": "frame-key"},
    {"username": "x", "frame_id": 1, "idempotency_key": "bad key"},
    {"username": "x", "frame_id": 3, "idempotency_key": "frame-key"},
    {"username": "x", "frame_id": 999, "idempotency_key": "frame-key"}])
def test_invalid_input_and_inactive_frames_are_rejected(frames, body):
    response = frames.client.post("/api/frame-requests", headers=frames.headers, json=body)
    assert response.status_code == 400
    assert response.get_json()["msg"]
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM frame_requests").fetchone()[0] == 0


def test_auth_csrf_and_admin_authorization(frames):
    assert frames.app.test_client().get("/api/frame-requests/mine").status_code == 401
    assert frames.client.post("/api/frame-requests", headers={"Authorization": frames.headers["Authorization"]},
        json={"username": "x", "frame_id": 1, "idempotency_key": "frame-key"}).status_code == 403
    assert frames.client.get("/api/admin/frame-requests", headers=frames.headers).status_code == 403
    assert frames.admin.post("/api/admin/frame-requests/1/start",
        headers={"Authorization": frames.admin_headers["Authorization"]}, json={}).status_code == 403


def test_payload_conflict_pending_alias_and_ownership(frames):
    assert submit(frames).status_code == 201
    assert submit(frames, username="another").status_code == 409
    assert submit(frames, username="https://locket.cam/FRAME.PERSON", key="frame-request-002").status_code == 409
    response = frames.other.post("/api/frame-requests", headers=frames.other_headers,
        json={"username": "frame.person", "frame_id": 2, "idempotency_key": "frame-request-002"})
    assert response.status_code == 409
    assert frames.other.get("/api/frame-requests/mine", headers=frames.other_headers).get_json()["items"] == []


def test_replay_before_maintenance_active_and_rate_checks_and_snapshot(frames):
    created = submit(frames).get_json()["request"]
    frames.db.get_conn().execute("UPDATE locket_frames SET name='Changed',sha256=?,is_active=0 WHERE id=1", ("d" * 64,))
    from locket import site_settings
    site_settings.set_maintenance({"enabled": True, "allow_admin": False})
    replay = submit(frames)
    assert replay.status_code == 200
    assert replay.get_json()["request"]["frame_name_snapshot"] == "Purple"
    assert replay.get_json()["request"]["image_url"] == created["image_url"]
    assert submit(frames, username="another", key="frame-request-new").status_code == 503


def test_user_and_ip_rate_limits(frames):
    for i in range(3):
        assert submit(frames, username="person" + str(i), key="frame-key-" + str(i)).status_code == 201
    assert submit(frames, username="person4", key="frame-key-4").status_code == 429
    assert submit(frames, username="person0", key="frame-key-0").status_code == 200
    conn = frames.db.get_conn()
    conn.execute("UPDATE frame_requests SET created_at=0")
    # Seed requests from other website accounts so only the shared IP threshold applies.
    for i in range(20):
        conn.execute("""INSERT INTO frame_requests
            (request_code,user_id,locket_username,recipient_key,frame_id,frame_name_snapshot,frame_sha256_snapshot,
             fingerprint,idempotency_key,ip_address,status,created_at,updated_at)
            VALUES(?,?,?,?,1,'Purple',?,?,?,'127.0.0.1','completed',strftime('%s','now'),strftime('%s','now'))""",
            ("FRAME-SEED-" + str(i), frames.other_id, "seed" + str(i), "username:seed" + str(i),
             "a" * 64, "seed", "ip-seed-" + str(i)))
    assert submit(frames, username="fresh", key="frame-ip-key").status_code == 429


def test_admin_transitions_filters_and_transactional_audit(frames):
    item = submit(frames).get_json()["request"]
    path = "/api/admin/frame-requests/" + str(item["id"])
    assert frames.admin.post(path + "/complete", headers=frames.admin_headers, json={}).status_code == 409
    assert frames.admin.post(path + "/reject", headers=frames.admin_headers, json={"note": "bad"}).status_code == 400
    assert frames.admin.post(path + "/start", headers=frames.admin_headers, json={"note": "Internal note"}).status_code == 200
    assert frames.admin.post(path + "/start", headers=frames.admin_headers, json={}).status_code == 409
    response = frames.admin.post(path + "/complete", headers=frames.admin_headers, json={})
    assert response.status_code == 200
    assert response.get_json()["request"]["handled_by_admin_id"] == frames.admin_id
    assert frames.admin.post(path + "/reject", headers=frames.admin_headers, json={"note": "Cannot change"}).status_code == 409
    result = frames.admin.get("/api/admin/frame-requests?status=completed&q=FRAME-000001&request_id=1&limit=1",
                              headers=frames.admin_headers).get_json()
    assert len(result["items"]) == 1
    assert result["pagination"] == {"total": 1, "limit": 1, "offset": 0, "has_more": False}
    assert result["items"][0]["admin_note"] == "Internal note"
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs WHERE entity_type='frame_request'").fetchone()[0] == 2
    own = frames.client.get("/api/frame-requests/mine", headers=frames.headers).get_json()["items"][0]
    assert own["status"] == "completed" and "admin_note" not in own
    assert "ip_address" not in own and "recipient_key" not in own


def test_audit_or_enqueue_failure_rolls_back(frames):
    from locket.frames import notifications
    with patch.object(notifications, "enqueue", side_effect=RuntimeError("outbox unavailable")):
        with pytest.raises(RuntimeError):
            submit(frames)
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM frame_requests").fetchone()[0] == 0
    item = submit(frames).get_json()["request"]
    with patch.object(frames.db, "record_admin_audit_log", side_effect=RuntimeError("audit unavailable")):
        with pytest.raises(RuntimeError):
            frames.admin.post(f"/api/admin/frame-requests/{item['id']}/start", headers=frames.admin_headers, json={})
    assert frames.db.get_conn().execute("SELECT status FROM frame_requests WHERE id=?", (item["id"],)).fetchone()[0] == "pending"


def test_simultaneous_recipient_submissions_are_serialized(frames):
    barrier = threading.Barrier(2)
    def worker(index):
        client, headers = frames.authenticated_client(frames.user_id if index == 0 else frames.other_id)
        barrier.wait(timeout=10)
        try:
            return client.post("/api/frame-requests", headers=headers,
                json={"username": "same-recipient", "frame_id": 1, "idempotency_key": "parallel-key-" + str(index)}).status_code
        finally:
            frames.db.close_conn()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(worker, [0, 1])) == [201, 409]
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM frame_requests").fetchone()[0] == 1


def test_image_access_checksum_allowlist_and_historical_snapshot(frames):
    frames.root.mkdir(parents=True, exist_ok=True)
    (frames.root / ("a" * 64 + ".png")).write_bytes(b"test-png")
    assert frames.client.get("/api/frames/images/" + "a" * 64 + ".png").status_code == 200
    assert submit(frames).status_code == 201
    frames.db.get_conn().execute("UPDATE locket_frames SET sha256=? WHERE id=1", ("d" * 64,))
    assert frames.client.get("/api/frames/images/" + "a" * 64 + ".png").status_code == 200
    (frames.root / ("f" * 64 + ".png")).write_bytes(b"secret")
    assert frames.client.get("/api/frames/images/" + "f" * 64 + ".png").status_code == 404
    assert frames.client.get("/api/frames/images/not-a-checksum.png").status_code == 404


def test_retry_is_admin_only_and_records_audit(frames):
    item = submit(frames).get_json()["request"]
    path = f"/api/admin/frame-requests/{item['id']}/retry-notification"
    assert frames.client.post(path, headers=frames.headers, json={}).status_code == 403
    from locket.frames import notifications
    with patch.object(notifications, "retry", return_value={"status": "pending"}) as retry:
        response = frames.admin.post(path, headers=frames.admin_headers, json={"confirm_unclear": True})
    assert response.status_code == 200
    assert retry.call_args.kwargs["confirm_unclear"] is True
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs WHERE entity_type='frame_request'").fetchone()[0] == 1


def test_oversized_identifiers_are_validation_errors(frames):
    response = frames.client.post("/api/frame-requests", headers=frames.headers,
        json={"username": "valid.person", "frame_id": 2 ** 100, "idempotency_key": "oversized-key"})
    assert response.status_code == 400
    assert frames.admin.get("/api/admin/frame-requests?request_id=" + str(2 ** 100),
                            headers=frames.admin_headers).status_code == 400
    assert frames.admin.post("/api/admin/frame-requests/" + str(2 ** 100) + "/start",
        headers=frames.admin_headers, json={}).status_code == 400
    assert frames.client.get("/api/frame-requests/mine?offset=" + str(2 ** 100),
                             headers=frames.headers).status_code == 400


def test_rejection_releases_recipient_and_keeps_private_note(frames):
    created = submit(frames).get_json()["request"]
    rejected = frames.admin.post(f"/api/admin/frame-requests/{created['id']}/reject", headers=frames.admin_headers,
                                 json={"note": "Unable to apply this frame"})
    assert rejected.status_code == 200
    assert rejected.get_json()["request"]["status"] == "rejected"
    assert submit(frames, key="request-after-reject").status_code == 201
    mine = frames.client.get("/api/frame-requests/mine?limit=1", headers=frames.headers).get_json()
    assert mine["pagination"] == {"total": 2, "limit": 1, "offset": 0, "has_more": True}
    assert "admin_note" not in mine["items"][0]


def test_customer_only_receives_public_rejection_reason(frames):
    created = submit(frames).get_json()["request"]
    path = f"/api/admin/frame-requests/{created['id']}"
    assert "rejection_reason" not in created
    assert frames.admin.post(path + "/start", headers=frames.admin_headers,
                              json={"note": "Private processing detail"}).status_code == 200
    processing = frames.client.get("/api/frame-requests/mine", headers=frames.headers).get_json()["items"][0]
    assert "admin_note" not in processing
    assert "rejection_reason" not in processing
    assert frames.admin.post(path + "/reject", headers=frames.admin_headers,
                              json={"note": "This frame cannot be applied"}).status_code == 200
    rejected = frames.client.get("/api/frame-requests/mine", headers=frames.headers).get_json()["items"][0]
    assert rejected["rejection_reason"] == "This frame cannot be applied"
    assert "admin_note" not in rejected
    assert "handled_by_admin_id" not in rejected
    replay = submit(frames).get_json()["request"]
    assert replay["rejection_reason"] == rejected["rejection_reason"]
    assert frames.other.get("/api/frame-requests/mine", headers=frames.other_headers).get_json()["items"] == []


def test_submission_timestamp_is_captured_after_write_lock(frames):
    captured = []
    def locked_now():
        captured.append(frames.db.get_conn().in_transaction)
        return 2000000000.0
    with patch.object(frames.storage, "time", SimpleNamespace(time=locked_now)):
        response = submit(frames)
    assert response.status_code == 201
    assert captured == [True]
    assert response.get_json()["request"]["created_at"] == 2000000000.0


@pytest.mark.parametrize("query", ["status=unknown", "request_id=nope", "request_id=0", "limit=nope", "offset=NaN"])
def test_admin_invalid_filters_are_json_validation_errors(frames, query):
    response = frames.admin.get("/api/admin/frame-requests?" + query, headers=frames.admin_headers)
    assert response.status_code == 400
    assert response.get_json()["msg"]


def test_admin_note_limits_and_missing_request(frames):
    created = submit(frames).get_json()["request"]
    path = f"/api/admin/frame-requests/{created['id']}"
    for body in ({"note": "x" * 501}, {"note": False}, []):
        assert frames.admin.post(path + "/start", headers=frames.admin_headers, json=body).status_code == 400
    assert frames.admin.post("/api/admin/frame-requests/999/start", headers=frames.admin_headers, json={}).status_code == 404
    assert frames.admin.post(path + "/reject", headers=frames.admin_headers, json={"note": "    "}).status_code == 400


def test_retry_errors_preserve_outbox_and_audit(frames):
    created = submit(frames).get_json()["request"]
    path = f"/api/admin/frame-requests/{created['id']}/retry-notification"
    for body in ({"confirm_unclear": "true"}, []):
        assert frames.admin.post(path, headers=frames.admin_headers, json=body).status_code == 400
    from locket.frames import notifications
    with patch.object(notifications, "retry", side_effect=ValueError("notification_unclear_confirmation_required")):
        assert frames.admin.post(path, headers=frames.admin_headers, json={}).status_code == 409
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 1
    assert frames.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs WHERE entity_type='frame_request'").fetchone()[0] == 0


def test_simultaneous_idempotent_submissions_only_enqueue_once(frames):
    barrier = threading.Barrier(2)
    def worker(_):
        client, headers = frames.authenticated_client(frames.user_id)
        barrier.wait(timeout=10)
        try:
            return client.post("/api/frame-requests", headers=headers,
                json={"username": "same-recipient", "frame_id": 1, "idempotency_key": "same-parallel-key"}).status_code
        finally:
            frames.db.close_conn()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(worker, [0, 1])) == [200, 201]
    conn = frames.db.get_conn()
    assert conn.execute("SELECT COUNT(*) FROM frame_requests").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM frame_notification_events").fetchone()[0] == 1
