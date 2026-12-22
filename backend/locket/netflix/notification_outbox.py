"""Transactional Netflix notification events and fenced Telegram delivery state."""

import json
import os
import re
import secrets
import time

from .. import db


STATUSES = ("pending", "sending", "sent", "failed", "unclear", "skipped")
_SAFE_ERROR = re.compile(r"^[a-z][a-z0-9_]{0,63}$")


def migrate(conn):
    # No backfill: historical orders must not produce a flood of old messages.
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS netflix_notification_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL REFERENCES netflix_orders(id) ON DELETE CASCADE,
            event_type TEXT NOT NULL CHECK (event_type IN ('paid','delivered')),
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','sending','sent','failed','unclear','skipped')),
            attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
            next_attempt_at REAL NOT NULL,
            lease_token TEXT,
            lease_expires_at REAL,
            telegram_message_id INTEGER,
            last_error_code TEXT,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL,
            sent_at REAL,
            UNIQUE (order_id, event_type)
        );
        CREATE INDEX IF NOT EXISTS idx_netflix_notifications_due
            ON netflix_notification_events(status,next_attempt_at);
    """)


def enqueue(conn, order_id, event_type, now=None, *, payment_id=None):
    """Caller owns the business transaction; this function performs no network I/O."""
    from . import telegram

    if event_type not in ("paid", "delivered"):
        raise ValueError("invalid_notification_event")
    if not conn.in_transaction:
        raise ValueError("notification_requires_business_transaction")
    now = time.time() if now is None else now
    order = conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
    if not order:
        raise ValueError("notification_order_not_found")
    if event_type == 'paid' and order['funding_source'] == 'referral':
        return
    if event_type == "delivered" and order["status"] != "completed":
        raise ValueError("notification_order_not_completed")
    user = conn.execute("SELECT username,display_name FROM users WHERE id=?", (order["user_id"],)).fetchone()
    payment_id = payment_id or order["settled_payment_order_id"] or order["payment_order_id"]
    payment = conn.execute("SELECT transfer_code FROM payment_orders WHERE id=?", (payment_id,)).fetchone() if payment_id else None
    # The snapshot deliberately excludes keys, email, credentials and raw provider responses.
    payload = {
        "product_type": order["product_type"],
        "event_type": event_type, "order_code": order["order_code"],
        "customer_name": user["display_name"] if user else "",
        "customer_username": user["username"] if user else "",
        "plan_name": order["plan_name_snapshot"], "amount_vnd": order["amount_vnd"],
        "coin_amount": order["coin_amount"], "payment_method": order["payment_method"],
        "occurred_at": now, "transfer_code": payment["transfer_code"] if payment else None,
        "provider_trans_id": order["provider_trans_id"] if event_type == "delivered" else None,
    }
    status = "pending" if telegram.event_enabled(event_type) else "skipped"
    conn.execute("""INSERT INTO netflix_notification_events
        (order_id,event_type,payload_json,status,next_attempt_at,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(order_id,event_type) DO NOTHING""",
        (order_id, event_type, json.dumps(payload, ensure_ascii=False), status, now, now, now))


def claim(*, lease_seconds=30, max_attempts=5, now=None):
    now = time.time() if now is None else now
    lease_seconds = max(15, min(int(lease_seconds), 300))
    max_attempts = max(1, min(int(max_attempts), 100))
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        # A crashed sender may have reached Telegram. Never automatically replay its lease.
        conn.execute("""UPDATE netflix_notification_events SET status='unclear',
            last_error_code='delivery_unknown_after_restart',lease_token=NULL,lease_expires_at=NULL,updated_at=?
            WHERE status='sending' AND lease_expires_at<=?""", (now, now))
        conn.execute("""UPDATE netflix_notification_events SET status='failed',
            last_error_code='attempt_limit_reached',updated_at=?
            WHERE status='pending' AND attempt_count>=?""", (now, max_attempts))
        row = conn.execute("""SELECT e.* FROM netflix_notification_events e
            WHERE e.status='pending' AND e.next_attempt_at<=?
            AND (e.event_type='paid' OR NOT EXISTS (
                SELECT 1 FROM netflix_notification_events p WHERE p.order_id=e.order_id
                AND p.event_type='paid' AND p.status IN ('pending','sending')))
            ORDER BY e.created_at,e.id LIMIT 1""", (now,)).fetchone()
        if row is None:
            conn.execute("COMMIT")
            return None
        token = secrets.token_urlsafe(24)
        conn.execute("""UPDATE netflix_notification_events SET status='sending',attempt_count=attempt_count+1,
            lease_token=?,lease_expires_at=?,updated_at=? WHERE id=?""",
            (token, now + lease_seconds, now, row["id"]))
        event = dict(conn.execute("SELECT * FROM netflix_notification_events WHERE id=?", (row["id"],)).fetchone())
        conn.execute("COMMIT")
        return event
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def finish(event_id, lease_token, result, *, now=None, max_attempts=5):
    now = time.time() if now is None else now
    max_attempts = max(1, min(int(max_attempts), 100))
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        row = conn.execute("""SELECT * FROM netflix_notification_events
            WHERE id=? AND status='sending' AND lease_token=?""", (event_id, lease_token)).fetchone()
        if row is None:
            conn.execute("ROLLBACK")
            return False
        result = result if isinstance(result, dict) else {}
        status = result.get("status")
        message_id = result.get("message_id")
        error = result.get("error_code")
        error = error if isinstance(error, str) and _SAFE_ERROR.fullmatch(error) else None
        next_attempt_at = now
        if status == "sent":
            if type(message_id) is not int or message_id <= 0:
                status, error = "unclear", "message_id_missing"
        elif status == "retry":
            status = "pending" if row["attempt_count"] < max_attempts else "failed"
            delay = result.get("retry_after")
            delay = max(1, min(delay, 3600)) if type(delay) is int else 15
            next_attempt_at = now + delay
        elif status == "disabled":
            status = "skipped"
        elif status not in ("failed", "unclear"):
            status, error = "unclear", "invalid_delivery_result"
        conn.execute("""UPDATE netflix_notification_events SET status=?,next_attempt_at=?,
            lease_token=NULL,lease_expires_at=NULL,telegram_message_id=?,last_error_code=?,updated_at=?,sent_at=?
            WHERE id=?""", (status, next_attempt_at, message_id if status == "sent" else None,
                            None if status == "sent" else error, now, now if status == "sent" else None, event_id))
        conn.execute("COMMIT")
        return True
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def summary():
    from . import telegram

    conn = db.get_conn()
    counts = dict.fromkeys(STATUSES, 0)
    counts.update({row["status"]: row["count"] for row in conn.execute(
        "SELECT status,COUNT(*) AS count FROM netflix_notification_events GROUP BY status")})
    recent = [dict(row) for row in conn.execute("""SELECT e.id,o.order_code,e.event_type,e.status,
        e.attempt_count,e.telegram_message_id,e.last_error_code,e.updated_at
        FROM netflix_notification_events e JOIN netflix_orders o ON o.id=e.order_id
        ORDER BY e.updated_at DESC,e.id DESC LIMIT 10""")]
    worker_enabled = os.getenv("NETFLIX_TELEGRAM_WORKER_ENABLED", "1").strip().lower() in ("1", "true", "yes", "on")
    return {**telegram.settings(), "worker_enabled": worker_enabled, "counts": counts, "recent": recent}
