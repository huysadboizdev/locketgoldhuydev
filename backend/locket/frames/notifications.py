"""Transactional frame notification outbox and one-attempt Telegram transport.

Delivery is deliberately conservative: an expired lease or ambiguous response
requires an administrator to reconcile it before authorizing another attempt.
"""

from __future__ import annotations

from datetime import datetime
import hashlib
import html
import io
import json
import math
import os
import re
import secrets
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests
from PIL import Image

from .. import db
from ..notifications import LOCAL_TIMEZONE, TELEGRAM_API_ROOT, _is_truthy_env, _telegram_config


_SAFE_ERROR = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_SHA256 = re.compile(r"^[a-f0-9]{64}$")
_MAX_ATTEMPTS = 5


def migrate(conn):
    """Idempotent schema creation; historical requests are never backfilled."""
    conn.execute("""CREATE TABLE IF NOT EXISTS frame_notification_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL UNIQUE REFERENCES frame_requests(id),
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
            CHECK(status IN ('pending','sending','sent','failed','unclear','skipped')),
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
        next_attempt_at REAL NOT NULL,
        lease_token TEXT, lease_expires_at REAL,
        telegram_message_id INTEGER, last_error_code TEXT,
        created_at REAL NOT NULL, updated_at REAL NOT NULL, sent_at REAL
    )""")
    conn.execute("""CREATE INDEX IF NOT EXISTS idx_frame_notifications_due
        ON frame_notification_events(status,next_attempt_at)""")


def settings():
    """Safe configuration presence for admin UI; no secrets or destination IDs."""
    return {
        "enabled": _is_truthy_env("TELEGRAM_NOTIFICATIONS_ENABLED"),
        "frame_requests_enabled": _is_truthy_env("TELEGRAM_NOTIFY_FRAME_REQUESTS"),
        "worker_enabled": _is_truthy_env("FRAME_NOTIFICATION_WORKER_ENABLED"),
        "configured": bool((os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
                           and (os.getenv("TELEGRAM_CHAT_ID") or "").strip()),
    }


def can_deliver():
    return _is_truthy_env("TELEGRAM_NOTIFY_FRAME_REQUESTS") and _telegram_config() is not None


def enqueue(conn, request_id, now=None):
    """Snapshot inside the caller's business transaction; never performs I/O."""
    if not conn.in_transaction:
        raise ValueError("notification_requires_business_transaction")
    now = time.time() if now is None else now
    request = conn.execute("SELECT * FROM frame_requests WHERE id=?", (request_id,)).fetchone()
    if request is None:
        raise ValueError("notification_request_not_found")
    user = conn.execute("SELECT username FROM users WHERE id=?", (request["user_id"],)).fetchone()
    frame = conn.execute("SELECT source_key FROM locket_frames WHERE id=?", (request["frame_id"],)).fetchone()
    payload = {
        "request_id": request["id"], "request_code": request["request_code"],
        "customer_username": user["username"] if user else "",
        "locket_username": request["locket_username"],
        "frame_name": request["frame_name_snapshot"],
        "frame_sha256": request["frame_sha256_snapshot"],
        "frame_source_key": frame["source_key"] if frame else "",
        "occurred_at": request["created_at"],
    }
    # Disabled or unconfigured delivery must preserve the event for later startup.
    conn.execute("""INSERT INTO frame_notification_events
        (request_id,payload_json,status,next_attempt_at,created_at,updated_at)
        VALUES(?,?,'pending',?,?,?) ON CONFLICT(request_id) DO NOTHING""",
        (request_id, json.dumps(payload, ensure_ascii=False), now, now, now))
    return dict(conn.execute("SELECT * FROM frame_notification_events WHERE request_id=?", (request_id,)).fetchone())


def retry(conn, request_id, *, confirm_unclear=False, now=None):
    """Explicit administrator action; caller owns its audit/business transaction."""
    if not conn.in_transaction:
        raise ValueError("notification_requires_business_transaction")
    event = conn.execute("SELECT * FROM frame_notification_events WHERE request_id=?", (request_id,)).fetchone()
    if event is None:
        raise ValueError("notification_not_found")
    if event["status"] in ("sent", "sending"):
        raise ValueError("notification_retry_not_allowed")
    if event["status"] == "unclear" and confirm_unclear is not True:
        raise ValueError("notification_unclear_confirmation_required")
    if not can_deliver() or not _is_truthy_env("FRAME_NOTIFICATION_WORKER_ENABLED"):
        raise ValueError("notification_retry_not_configured")
    now = time.time() if now is None else now
    conn.execute("""UPDATE frame_notification_events SET status='pending',attempt_count=0,
        next_attempt_at=?,lease_token=NULL,lease_expires_at=NULL,telegram_message_id=NULL,
        last_error_code=NULL,sent_at=NULL,updated_at=? WHERE request_id=?""", (now, now, request_id))
    return dict(conn.execute("SELECT * FROM frame_notification_events WHERE request_id=?", (request_id,)).fetchone())


def _expire(conn, now):
    conn.execute("""UPDATE frame_notification_events SET status='unclear',
        last_error_code='delivery_unknown_after_restart',lease_token=NULL,
        lease_expires_at=NULL,updated_at=? WHERE status='sending' AND lease_expires_at<=?""", (now, now))


def claim(*, conn=None, lease_seconds=30, now=None):
    conn = conn if conn is not None else db.get_conn()
    now = time.time() if now is None else now
    lease_seconds = max(15, min(int(lease_seconds), 300))
    conn.execute("BEGIN IMMEDIATE")
    try:
        _expire(conn, now)
        conn.execute("""UPDATE frame_notification_events SET status='failed',
            last_error_code='attempt_limit_reached',updated_at=?
            WHERE status='pending' AND attempt_count>=?""", (now, _MAX_ATTEMPTS))
        event = conn.execute("""SELECT * FROM frame_notification_events
            WHERE status='pending' AND next_attempt_at<=? ORDER BY created_at,id LIMIT 1""", (now,)).fetchone()
        if event is None:
            conn.execute("COMMIT")
            return None
        conn.execute("""UPDATE frame_notification_events SET status='sending',attempt_count=attempt_count+1,
            lease_token=?,lease_expires_at=?,updated_at=? WHERE id=?""",
            (secrets.token_urlsafe(24), now + lease_seconds, now, event["id"]))
        result = dict(conn.execute("SELECT * FROM frame_notification_events WHERE id=?", (event["id"],)).fetchone())
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def finish(event_id, lease_token, result, *, now=None):
    conn = db.get_conn()
    now = time.time() if now is None else now
    conn.execute("BEGIN IMMEDIATE")
    try:
        _expire(conn, now)
        event = conn.execute("""SELECT * FROM frame_notification_events
            WHERE id=? AND status='sending' AND lease_token=?""", (event_id, lease_token)).fetchone()
        if event is None:
            conn.execute("COMMIT")
            return False
        result = result if isinstance(result, dict) else {}
        status, error = result.get("status"), result.get("error_code")
        error = error if isinstance(error, str) and _SAFE_ERROR.fullmatch(error) else None
        message_id = result.get("message_id")
        due = now
        attempts = event["attempt_count"]
        if status == "sent":
            if type(message_id) is not int or message_id <= 0:
                status, error = "unclear", "message_id_missing"
        elif status == "retry":
            status = "pending" if attempts < _MAX_ATTEMPTS else "failed"
            delay = result.get("retry_after")
            due = now + (max(1, min(delay, 3600)) if type(delay) is int else 15)
        elif status == "disabled":
            # A switch changed after claim but before POST: no attempt was made.
            status, due, attempts = "pending", now + 60, max(0, attempts - 1)
        elif status not in ("failed", "unclear"):
            status, error = "unclear", "invalid_delivery_result"
        conn.execute("""UPDATE frame_notification_events SET status=?,attempt_count=?,
            next_attempt_at=?,lease_token=NULL,lease_expires_at=NULL,telegram_message_id=?,
            last_error_code=?,updated_at=?,sent_at=? WHERE id=? AND lease_token=?""",
            (status, attempts, due, message_id if status == "sent" else None,
             None if status == "sent" else error, now, now if status == "sent" else None, event_id, lease_token))
        conn.execute("COMMIT")
        return True
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def _admin_url(request_id):
    explicit = (os.getenv("TELEGRAM_FRAME_ADMIN_URL") or "").strip()
    value = explicit or (os.getenv("TELEGRAM_ADMIN_ORDERS_URL") or "").strip()
    if not value or len(value) > 2048 or "\\" in value:
        return None
    if any(char.isspace() or ord(char) < 32 or ord(char) == 127 for char in value):
        return None
    try:
        parts = urlsplit(value)
        if parts.scheme != "https" or not parts.hostname or parts.username is not None or parts.password is not None:
            return None
        parts.port
        if type(request_id) is not int or request_id <= 0:
            return None
        query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in ("tab", "request_id")]
        query.extend((("tab", "frame-requests"), ("request_id", str(request_id))))
        return urlunsplit(parts._replace(path=parts.path if explicit else "/admin", query=urlencode(query), fragment=""))
    except ValueError:
        return None


def _field(value, budget):
    """Bound escaped text without cutting HTML entities or Unicode characters."""
    pieces = []
    for char in str(value or "").strip()[:500]:
        escaped = html.escape(char, quote=True)
        if len(escaped) > budget:
            break
        pieces.append(escaped)
        budget -= len(escaped)
    return "".join(pieces)


def build_message(payload):
    try:
        moment = datetime.fromtimestamp(float(payload.get("occurred_at", time.time())), tz=LOCAL_TIMEZONE)
        when = moment.strftime("%d/%m/%Y %H:%M:%S")
    except (ValueError, TypeError, OverflowError, OSError):
        when = "Không xác định"
    caption = "\n".join([
        "<b>YÊU CẦU ĐỔI KHUNG LOCKET</b>",
        f"<b>Mã yêu cầu:</b> <code>{_field(payload.get('request_code'), 48)}</code>",
        f"<b>Tài khoản website:</b> {_field(payload.get('customer_username'), 90)}",
        f"<b>Locket:</b> {_field(payload.get('locket_username'), 130)}",
        f"<b>Khung:</b> {_field(payload.get('frame_name'), 160)}",
        f"<b>Mã nguồn:</b> {_field(payload.get('frame_source_key'), 80)}",
        "<b>Trạng thái:</b> Chờ admin xử lý thủ công",
        f"<b>Thời gian:</b> {when} (giờ Việt Nam)",
    ])
    url = _admin_url(payload.get("request_id"))
    keyboard = {"inline_keyboard": [[{"text": "Mở yêu cầu trong Admin", "url": url}]]} if url else None
    return caption, keyboard


def _result(status, error_code=None, **kwargs):
    return {"status": status, "error_code": error_code, **kwargs}


def _retry_after(body):
    params = body.get("parameters") if isinstance(body, dict) else None
    delay = params.get("retry_after") if isinstance(params, dict) else None
    if type(delay) not in (int, float) or not math.isfinite(delay) or delay <= 0:
        return 15
    return math.ceil(min(delay, 3600))


def _photo(payload):
    from . import catalog

    sha = payload.get("frame_sha256")
    if not isinstance(sha, str) or not _SHA256.fullmatch(sha):
        raise ValueError("invalid_frame_image")
    path = catalog.resolve_image_path(sha)
    # Read one stable byte snapshot and send these exact verified bytes.
    with open(path, "rb") as handle:
        data = handle.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024 or hashlib.sha256(data).hexdigest() != sha:
        raise ValueError("invalid_frame_image")
    with Image.open(io.BytesIO(data)) as image:
        if image.format != "PNG" or image.width * image.height > 25_000_000:
            raise ValueError("invalid_frame_image")
        image.verify()
    return data


def send_event(payload):
    """One bounded attempt, never returning provider bodies or credential URLs."""
    if not can_deliver():
        return _result("disabled", "delivery_disabled")
    token, chat_id = _telegram_config() or (None, None)
    if not token:
        return _result("disabled", "delivery_disabled")
    try:
        photo = _photo(payload)
        caption, keyboard = build_message(payload)
    except Exception:
        return _result("failed", "invalid_frame_image")
    data = {"chat_id": chat_id, "caption": caption, "parse_mode": "HTML"}
    if keyboard:
        data["reply_markup"] = json.dumps(keyboard, ensure_ascii=False)
    try:
        response = requests.post(f"{TELEGRAM_API_ROOT}/bot{token}/sendPhoto", data=data,
            files={"photo": (payload["frame_sha256"] + ".png", photo, "image/png")},
            timeout=(3.05, 5), allow_redirects=False)
    except requests.Timeout:
        return _result("unclear", "request_timeout")
    except requests.ConnectionError:
        return _result("unclear", "connection_error")
    except requests.RequestException:
        return _result("unclear", "request_error")
    status = response.status_code
    if type(status) is not int:
        return _result("unclear", "invalid_response")
    if status >= 500:
        return _result("unclear", "telegram_server_error")
    rejection = {400: "telegram_bad_request", 401: "telegram_unauthorized", 403: "telegram_forbidden"}
    if 400 <= status < 500 and status != 429:
        return _result("failed", rejection.get(status, "telegram_http_error"))
    try:
        body = response.json()
    except (ValueError, requests.RequestException):
        body = None
    if status == 429:
        return _result("retry", "rate_limited", retry_after=_retry_after(body))
    if not 200 <= status < 300 or not isinstance(body, dict):
        return _result("unclear", "invalid_response")
    if body.get("ok") is False:
        code = body.get("error_code")
        if type(code) is int and code == 429:
            return _result("retry", "rate_limited", retry_after=_retry_after(body))
        if type(code) is int and code >= 500:
            return _result("unclear", "telegram_server_error")
        return _result("failed", rejection.get(code, "telegram_rejected") if type(code) is int else "telegram_rejected")
    if body.get("ok") is not True:
        return _result("unclear", "invalid_response")
    result = body.get("result")
    message_id = result.get("message_id") if isinstance(result, dict) else None
    if type(message_id) is not int or message_id <= 0:
        return _result("unclear", "message_id_missing")
    return _result("sent", message_id=message_id)
