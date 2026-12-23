"""SQLite persistence for Netflix products, orders, encrypted keys and jobs."""

import hashlib
import json
import secrets
import time

from .. import db, payment_service
from .catalog import NETFLIX_PLANS, normalize_product


PLANS = NETFLIX_PLANS  # legacy callers; additional codes come from synced catalog


def migrate(conn):
    """Idempotently create Netflix tables; this never seeds sellable products."""
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS netflix_products (
        plan_code TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        months INTEGER NOT NULL CHECK (months IN (1, 3, 6, 12)),
        retail_price_vnd INTEGER NOT NULL DEFAULT 0 CHECK (retail_price_vnd >= 0 AND retail_price_vnd % 1000 = 0),
        is_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_enabled IN (0, 1)),
        provider_price_vnd INTEGER,
        provider_stock INTEGER NOT NULL DEFAULT 0 CHECK (provider_stock >= 0),
        provider_available INTEGER NOT NULL DEFAULT 0 CHECK (provider_available IN (0, 1)),
        catalog_synced_at REAL,
        created_at REAL NOT NULL,
        updated_at REAL NOT NULL,
        CHECK (is_enabled = 0 OR retail_price_vnd > 0)
    );
    CREATE TABLE IF NOT EXISTS netflix_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_code TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        plan_code TEXT NOT NULL,
        plan_name_snapshot TEXT NOT NULL,
        months_snapshot INTEGER NOT NULL,
        unit_price_vnd INTEGER NOT NULL,
        amount_vnd INTEGER NOT NULL,
        coin_amount INTEGER NOT NULL,
        payment_method TEXT NOT NULL CHECK (payment_method IN ('coin', 'qr')),
        stock_reserved INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved IN (0, 1)),
        payment_order_id INTEGER UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('awaiting_payment','queued','processing','completed','failed','awaiting_reconciliation','refund_pending','refunded','cancelled')),
        idempotency_key TEXT NOT NULL,
        idempotency_hash TEXT NOT NULL,
        provider_request_id TEXT NOT NULL UNIQUE,
        provider_order_id INTEGER,
        provider_trans_id TEXT,
        error_code TEXT,
        error_message TEXT,
        refund_transaction_id INTEGER,
        created_at REAL NOT NULL,
        updated_at REAL NOT NULL,
        completed_at REAL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (plan_code) REFERENCES netflix_products(plan_code),
        FOREIGN KEY (payment_order_id) REFERENCES payment_orders(id) ON DELETE SET NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_netflix_user_idempotency
      ON netflix_orders(user_id, idempotency_key);
    CREATE INDEX IF NOT EXISTS idx_netflix_orders_user_created
      ON netflix_orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_netflix_orders_status_created
      ON netflix_orders(status, created_at DESC);
    CREATE TABLE IF NOT EXISTS netflix_order_keys (
        order_id INTEGER PRIMARY KEY,
        key_ciphertext TEXT NOT NULL,
        created_at REAL NOT NULL,
        FOREIGN KEY (order_id) REFERENCES netflix_orders(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS netflix_provider_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL UNIQUE,
        request_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('pending','leased','succeeded','failed','awaiting_reconciliation','cancelled')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at REAL NOT NULL,
        lease_token TEXT,
        lease_until REAL,
        last_error_code TEXT,
        last_error_message TEXT,
        created_at REAL NOT NULL,
        updated_at REAL NOT NULL,
        FOREIGN KEY (order_id) REFERENCES netflix_orders(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_netflix_jobs_due
      ON netflix_provider_jobs(status, next_attempt_at, lease_until);
    CREATE TABLE IF NOT EXISTS netflix_provider_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        paused INTEGER NOT NULL DEFAULT 0,
        pause_reason TEXT,
        updated_at REAL NOT NULL
    );
    INSERT OR IGNORE INTO netflix_provider_state(id, paused, updated_at) VALUES (1, 0, strftime('%s','now'));
    """)
    db._add_columns_if_missing(conn, "netflix_orders", {
        "stock_reserved": "INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved IN (0, 1))",
        "settled_payment_order_id": "INTEGER REFERENCES payment_orders(id) ON DELETE SET NULL",
        "product_type": "TEXT NOT NULL DEFAULT 'netflix' CHECK (product_type IN ('netflix','locket'))",
        "duration_days_snapshot": "INTEGER CHECK (duration_days_snapshot IS NULL OR duration_days_snapshot > 0)",
        "funding_source": "TEXT NOT NULL DEFAULT 'purchase' CHECK (funding_source IN ('purchase','referral'))",
        "referral_redemption_id": "INTEGER",
    })
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_netflix_referral_redemption ON netflix_orders(referral_redemption_id) WHERE referral_redemption_id IS NOT NULL")
    db._add_columns_if_missing(conn, "netflix_products", {
        "provider_stock_deficit": "INTEGER NOT NULL DEFAULT 0 CHECK (provider_stock_deficit >= 0)",
        "product_type": "TEXT NOT NULL DEFAULT 'netflix' CHECK (product_type IN ('netflix','locket'))",
        "duration_days": "INTEGER CHECK (duration_days IS NULL OR duration_days > 0)",
    })
    # Identify previously imported Locket rows without changing sale switches,
    # stock or historical durations. New records get their type from the catalog.
    conn.execute("UPDATE netflix_products SET product_type='locket' WHERE plan_code LIKE 'locket-%' AND product_type='netflix'")
    conn.execute("UPDATE netflix_orders SET product_type='locket' WHERE plan_code LIKE 'locket-%' AND product_type='netflix'")
    from . import notification_outbox
    notification_outbox.migrate(conn)
    for row in conn.execute("SELECT * FROM netflix_orders WHERE payment_method='qr' AND settled_payment_order_id IS NULL").fetchall():
        paid = _paid_payments_for_order_tx(conn, row)
        if paid:
            conn.execute("UPDATE netflix_orders SET settled_payment_order_id=? WHERE id=? AND settled_payment_order_id IS NULL",
                         (paid[0]["id"], row["id"]))


def list_products(*, sellable_only=False):
    conn = db.get_conn()
    where = "WHERE (product_type='locket' OR plan_code IN ('1m','3m','6m','12m'))"
    if sellable_only:
        where += " AND is_enabled=1 AND provider_available=1 AND provider_stock>0 AND retail_price_vnd>0"
    return [dict(row) for row in conn.execute(
        f"SELECT * FROM netflix_products {where} ORDER BY product_type DESC, CASE plan_code WHEN '1m' THEN 1 WHEN '3m' THEN 2 WHEN '6m' THEN 3 ELSE 4 END,plan_code"
    ).fetchall()]


def get_product(plan_code):
    row = db.get_conn().execute("SELECT * FROM netflix_products WHERE plan_code=?", (plan_code,)).fetchone()
    return dict(row) if row else None


def sync_catalog(provider_products):
    now = time.time()
    conn = db.get_conn()
    seen = set()
    conn.execute("BEGIN IMMEDIATE")
    try:
        for item in provider_products:
            descriptor = normalize_product(item)
            if descriptor is None:
                continue
            code = descriptor["plan_code"]
            previous = conn.execute("SELECT product_type FROM netflix_products WHERE plan_code=?", (code,)).fetchone()
            if previous and previous["product_type"] != descriptor["product_type"]:
                continue
            stock = descriptor["stock"]
            conn.execute("""INSERT INTO netflix_products
                (plan_code,display_name,months,provider_price_vnd,provider_stock,provider_available,catalog_synced_at,created_at,updated_at,product_type,duration_days)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(plan_code) DO UPDATE SET months=excluded.months,
                duration_days=excluded.duration_days,
                provider_price_vnd=excluded.provider_price_vnd, provider_stock=excluded.provider_stock,
                provider_available=excluded.provider_available, catalog_synced_at=excluded.catalog_synced_at, updated_at=excluded.updated_at""",
                (code, descriptor["display_name"], descriptor["months"], descriptor["price"], stock,
                 int(descriptor["available"]), now, now, now, descriptor["product_type"], descriptor["duration_days"]))
            seen.add(code)
            reserved = conn.execute("""SELECT COUNT(*) FROM netflix_orders o
                WHERE o.plan_code=? AND o.stock_reserved=1
                  AND o.status IN ('awaiting_payment','queued','processing','awaiting_reconciliation')""", (code,)).fetchone()[0]
            effective_stock = max(0, stock - reserved)
            # Preserve the shortage lost by clamping effective stock to zero.
            # Cancelling a reservation must absorb this shortage before selling again.
            conn.execute("UPDATE netflix_products SET provider_stock=?,provider_stock_deficit=? WHERE plan_code=?",
                         (effective_stock, max(0, reserved - stock), code))
        if seen:
            placeholders = ",".join("?" for _ in seen)
            conn.execute(f"UPDATE netflix_products SET provider_available=0, provider_stock=0, catalog_synced_at=?, updated_at=? WHERE plan_code NOT IN ({placeholders})", (now, now, *sorted(seen)))
        else:
            conn.execute("UPDATE netflix_products SET provider_available=0,provider_stock=0,catalog_synced_at=?,updated_at=?", (now,now))
        conn.execute("COMMIT")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    return list_products()


def set_product(plan_code, *, display_name, retail_price_vnd, is_enabled):
    existing = get_product(plan_code)
    if plan_code not in PLANS and not existing:
        raise ValueError("invalid_plan")
    if type(retail_price_vnd) is not int or retail_price_vnd < 0 or retail_price_vnd % 1000:
        raise ValueError("invalid_price")
    if type(is_enabled) is not bool or (is_enabled and retail_price_vnd == 0):
        raise ValueError("invalid_enabled")
    fallback = existing["display_name"] if existing else PLANS[plan_code][0]
    name = str(display_name or fallback).strip()[:120]
    if not name:
        raise ValueError("invalid_name")
    months = existing["months"] if existing else PLANS[plan_code][1]
    now = time.time()
    conn = db.get_conn()
    conn.execute("""INSERT INTO netflix_products(plan_code,display_name,months,retail_price_vnd,is_enabled,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(plan_code) DO UPDATE SET display_name=excluded.display_name,
        retail_price_vnd=excluded.retail_price_vnd,is_enabled=excluded.is_enabled,updated_at=excluded.updated_at""",
        (plan_code, name, months, retail_price_vnd, int(is_enabled), now, now))
    return get_product(plan_code)


def checkout(user_id, plan_code, method, idempotency_key, *, before_create, review_token=None, coupon_code=None):
    """Replay first, then check new-sale policy and atomically debit/reserve stock.

    before_create must only read local policy; it runs under the write lock.
    """
    conn = db.get_conn()
    now = time.time()
    from .. import coupon_service
    normalized_coupon = coupon_service.normalize_code(coupon_code) if coupon_code and str(coupon_code).strip() else None
    fingerprint_payload = {"plan": plan_code, "method": method}
    if normalized_coupon:
        fingerprint_payload['coupon_code'] = normalized_coupon
    fingerprint = hashlib.sha256(json.dumps(fingerprint_payload, sort_keys=True).encode()).hexdigest()
    try:
        conn.execute("BEGIN IMMEDIATE")
        old = conn.execute("SELECT * FROM netflix_orders WHERE user_id=? AND idempotency_key=?", (user_id, idempotency_key)).fetchone()
        if old:
            if old["idempotency_hash"] != fingerprint:
                conn.execute("ROLLBACK")
                return "idempotency_conflict", None
            order = dict(old)
            payment = db.get_payment_order_by_id(order.get("settled_payment_order_id") or order.get("payment_order_id"))
            wallet = conn.execute("SELECT balance_coin FROM wallets WHERE user_id=?", (user_id,)).fetchone()
            conn.execute("COMMIT")
            return "idempotent", {"order": order, "payment": payment, "balance_coin": wallet["balance_coin"] if wallet else 0}
        block = before_create()
        if block is not None:
            conn.execute("ROLLBACK")
            return block
        product = conn.execute("SELECT * FROM netflix_products WHERE plan_code=?", (plan_code,)).fetchone()
        if not product or not product["is_enabled"] or not product["provider_available"] or product["provider_stock"] < 1 or product["retail_price_vnd"] < 1000:
            conn.execute("ROLLBACK")
            return "product_unavailable", None
        price = int(product["retail_price_vnd"])
        original_price = price
        coupon = quote = None
        if normalized_coupon:
            valid, coupon, quote, error, _ = coupon_service.validate_and_quote_coupon(conn, normalized_coupon, None, user_id, product_code=plan_code)
            if not valid:
                conn.execute("ROLLBACK")
                return error, None
            price = quote['final_vnd']
        coins = price // 1000
        from ..checkout_review import key_terms, review_enabled, verify_review
        if review_enabled(review_token):
            user = dict(conn.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone())
            verify_review(review_token, user_id, key_terms(product, user, method, quote=quote, coupon_code=normalized_coupon))
        order_code = ("LK-" if product["product_type"] == "locket" else "NF-") + secrets.token_hex(8).upper()
        request_id = "LKH-NF-" + secrets.token_hex(12).upper()
        payment_id = None
        if method == "coin":
            wallet = conn.execute("SELECT * FROM wallets WHERE user_id=?", (user_id,)).fetchone()
            if not wallet:
                conn.execute("INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,0,?)", (user_id, now))
                before = 0
            else:
                before = wallet["balance_coin"]
            if before < coins:
                conn.execute("ROLLBACK")
                return "insufficient_balance", {"required": coins, "balance": before}
            conn.execute("UPDATE wallets SET balance_coin=?,updated_at=? WHERE user_id=?", (before-coins, now, user_id))
            status = "queued"
        elif method == "qr":
            transfer_code = payment_service.allocate_transfer_code(conn, now)
            qr_payload = payment_service.build_vietqr_url(price, transfer_code)
            payment_id = db.create_payment_order(payment_service.generate_internal_payment_code("NETFLIX"),
                user_id, "plan_purchase", price, plan_id=None, qr_payload=qr_payload,
                transfer_code=transfer_code, idempotency_key=f"netflix:{user_id}:{idempotency_key}",
                idempotency_hash=fingerprint, expires_in=payment_service.get_payment_ttl_seconds())
            conn.execute("UPDATE payment_orders SET service_type='netflix' WHERE id=?", (payment_id,))
            status = "awaiting_payment"
        else:
            conn.execute("ROLLBACK")
            return "invalid_method", None
        cur = conn.execute("""INSERT INTO netflix_orders(order_code,user_id,plan_code,plan_name_snapshot,months_snapshot,
            unit_price_vnd,amount_vnd,coin_amount,payment_method,payment_order_id,status,idempotency_key,idempotency_hash,
            provider_request_id,created_at,updated_at,product_type,duration_days_snapshot)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (order_code,user_id,plan_code,product["display_name"],product["months"],original_price,price,coins,method,payment_id,status,
             idempotency_key,fingerprint,request_id,now,now,product["product_type"],product["duration_days"]))
        order_id = cur.lastrowid
        conn.execute("UPDATE netflix_orders SET original_price_vnd_snapshot=?,discount_vnd_snapshot=?,coupon_id=?,coupon_code_snapshot=? WHERE id=?",
            (original_price, quote['discount_vnd'] if quote else 0, coupon['id'] if coupon else None, normalized_coupon, order_id))
        if coupon:
            if method == 'qr':
                conn.execute("UPDATE payment_orders SET original_price_vnd_snapshot=?,discount_vnd_snapshot=?,coupon_id=?,coupon_code_snapshot=? WHERE id=?",
                    (original_price,quote['discount_vnd'],coupon['id'],normalized_coupon,payment_id))
                redemption_id = coupon_service.reserve_coupon_for_payment(conn,coupon['id'],user_id,payment_id,None,
                    original_price,quote['discount_vnd'],price,ttl_seconds=payment_service.get_payment_ttl_seconds())
            else:
                redemption_id = coupon_service.record_coin_redemption(conn,coupon['id'],user_id,None,original_price,quote['discount_vnd'],price)
            conn.execute('UPDATE coupon_redemptions SET key_order_id=? WHERE id=?',(order_id,redemption_id))
        if method == "qr":
            conn.execute("UPDATE netflix_products SET provider_stock=MAX(0,provider_stock-1),updated_at=? WHERE plan_code=?", (now,plan_code))
            conn.execute("UPDATE netflix_orders SET stock_reserved=1 WHERE id=?", (order_id,))
        if method == "coin":
            conn.execute("""INSERT INTO wallet_transactions(user_id,type,amount_coin,balance_before,balance_after,reference_type,
                reference_id,description,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (user_id,"purchase",-coins,before,before-coins,"netflix_order",str(order_id),f"Mua {product['display_name']}",f"netflix:{user_id}:{idempotency_key}",now))
            _enqueue_tx(conn, order_id, request_id, now)
        if method == "qr":
            conn.execute("UPDATE payment_orders SET idempotency_hash=? WHERE id=?", (fingerprint, payment_id))
        order = dict(conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone())
        payment = db.get_payment_order_by_id(payment_id) if payment_id else None
        balance = before-coins if method == "coin" else None
        conn.execute("COMMIT")
        return "ok", {"order": order, "payment": payment, "balance_coin": balance}
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def _enqueue_tx(conn, order_id, request_id, now):
    conn.execute("INSERT OR IGNORE INTO netflix_provider_jobs(order_id,request_id,status,next_attempt_at,created_at,updated_at) VALUES(?,?,'pending',?,?,?)", (order_id, request_id, now, now, now))
    conn.execute("UPDATE netflix_orders SET status='queued',updated_at=? WHERE id=? AND status NOT IN ('completed','refunded')", (now, order_id))
    order = conn.execute("SELECT plan_code,stock_reserved,payment_method,funding_source FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
    if order and not order["stock_reserved"]:
        conn.execute("""UPDATE netflix_products SET
            provider_stock_deficit=provider_stock_deficit+CASE WHEN provider_stock>0 THEN 0 ELSE 1 END,
            provider_stock=MAX(0,provider_stock-1),updated_at=? WHERE plan_code=?""", (now,order["plan_code"]))
        conn.execute("UPDATE netflix_orders SET stock_reserved=1 WHERE id=?", (order_id,))
    if order and order["payment_method"] == "coin" and order['funding_source']=='purchase':
        from . import notification_outbox
        notification_outbox.enqueue(conn, order_id, "paid", now)


def _order_for_payment_tx(conn, payment_id, user_id):
    """Resolve an owned Netflix payment through every later QR renewal."""
    row = conn.execute("""WITH RECURSIVE lineage(id) AS (
        SELECT id FROM payment_orders WHERE id=? AND user_id=? AND service_type='netflix'
        UNION
        SELECT p.id FROM payment_orders p JOIN lineage l ON p.renewed_from_payment_id=l.id
        WHERE p.user_id=? AND p.service_type='netflix'
    ) SELECT o.* FROM netflix_orders o
      WHERE o.user_id=? AND o.payment_method='qr'
        AND o.payment_order_id IN (SELECT id FROM lineage) LIMIT 1""",
        (payment_id, user_id, user_id, user_id)).fetchone()
    return dict(row) if row else None


def _paid_payments_for_order_tx(conn, order):
    rows = conn.execute("""WITH RECURSIVE lineage(id,parent_id) AS (
        SELECT id,renewed_from_payment_id FROM payment_orders
          WHERE id=? AND user_id=? AND service_type='netflix'
        UNION
        SELECT p.id,p.renewed_from_payment_id FROM payment_orders p
          JOIN lineage l ON p.id=l.parent_id
          WHERE p.user_id=? AND p.service_type='netflix'
    ) SELECT p.* FROM payment_orders p JOIN lineage l ON p.id=l.id
      WHERE p.status='paid' AND p.purpose='plan_purchase' AND p.amount_vnd=?
      ORDER BY p.paid_at,p.id""",
        (order["payment_order_id"], order["user_id"], order["user_id"], order["amount_vnd"])).fetchall()
    return [dict(row) for row in rows]


def payment_review(order):
    """Admin-only projection; separate extra receipts from fulfillment errors."""
    paid = _paid_payments_for_order_tx(db.get_conn(), order)
    if len(paid) < 2:
        return None
    fields = ("id", "payment_code", "amount_vnd", "bank_transaction_id", "paid_at")
    return {"reason": "multiple_paid_payments", "payments": [{key: row[key] for key in fields} for row in paid]}


def enqueue_paid_payment(payment_id):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        payment = conn.execute("SELECT * FROM payment_orders WHERE id=? AND service_type='netflix' AND purpose='plan_purchase'", (payment_id,)).fetchone()
        if not payment or payment["status"] != "paid":
            conn.execute("COMMIT")
            return None
        row = _order_for_payment_tx(conn, payment_id, payment["user_id"])
        if not row or payment["amount_vnd"] != row["amount_vnd"]:
            conn.execute("COMMIT")
            return None
        if not row["settled_payment_order_id"]:
            paid = _paid_payments_for_order_tx(conn, row)
            conn.execute("UPDATE netflix_orders SET settled_payment_order_id=? WHERE id=? AND settled_payment_order_id IS NULL",
                         (paid[0]["id"], row["id"]))
        if row["status"] in ("awaiting_payment", "cancelled"):
            _enqueue_tx(conn, row["id"], row["provider_request_id"], now)
        order = dict(conn.execute("SELECT * FROM netflix_orders WHERE id=?", (row["id"],)).fetchone())
        conn.execute("COMMIT")
        return order
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def _release_unpaid_order_tx(conn, order, now):
    """Caller holds the write lock and has verified no paid QR in the lineage."""
    from ..coupon_service import release_reserved_coupon
    release_reserved_coupon(conn, order["payment_order_id"], now)
    if order["stock_reserved"]:
        conn.execute("""UPDATE netflix_products SET
            provider_stock=provider_stock+CASE WHEN provider_stock_deficit>0 THEN 0 ELSE 1 END,
            provider_stock_deficit=MAX(0,provider_stock_deficit-1),updated_at=? WHERE plan_code=?""",
                     (now, order["plan_code"]))
    conn.execute("UPDATE netflix_orders SET status='cancelled',stock_reserved=0,updated_at=? WHERE id=?",
                 (now, order["id"]))


def cancel_payment(payment_id):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        order = conn.execute("""SELECT o.* FROM netflix_orders o JOIN payment_orders p ON p.id=o.payment_order_id
            WHERE p.id=? AND p.status IN ('expired','cancelled') AND o.status='awaiting_payment'
              AND o.settled_payment_order_id IS NULL""", (payment_id,)).fetchone()
        if order and not _paid_payments_for_order_tx(conn, order):
            _release_unpaid_order_tx(conn, order, now)
        conn.execute("COMMIT")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def expire_pending_payments():
    """Expire stale unpaid Netflix QR orders and release their stock reservation."""
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        rows = conn.execute("""SELECT o.*,p.id AS payment_id
            FROM netflix_orders o JOIN payment_orders p ON p.id=o.payment_order_id
            WHERE o.payment_method='qr' AND o.status='awaiting_payment' AND o.settled_payment_order_id IS NULL
              AND ((p.status='pending' AND p.expires_at<?) OR p.status IN ('expired','cancelled'))""", (now,)).fetchall()
        released = 0
        for row in rows:
            if _paid_payments_for_order_tx(conn, row):
                continue
            conn.execute("UPDATE payment_orders SET status='expired',updated_at=? WHERE id=? AND status='pending'", (now,row["payment_id"]))
            _release_unpaid_order_tx(conn, row, now)
            released += 1
        conn.execute("COMMIT")
        return released
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def recover_paid_payments():
    """Heal a process crash after a QR payment commit but before outbox enqueue."""
    rows = db.get_conn().execute("""WITH RECURSIVE lineage(order_id,user_id,amount_vnd,id,parent_id) AS (
        SELECT o.id,o.user_id,o.amount_vnd,p.id,p.renewed_from_payment_id
        FROM netflix_orders o JOIN payment_orders p ON p.id=o.payment_order_id
        WHERE o.payment_method='qr' AND o.status IN ('awaiting_payment','cancelled')
          AND p.user_id=o.user_id AND p.service_type='netflix'
        UNION
        SELECT l.order_id,l.user_id,l.amount_vnd,p.id,p.renewed_from_payment_id
        FROM payment_orders p JOIN lineage l ON p.id=l.parent_id
        WHERE p.user_id=l.user_id AND p.service_type='netflix'
    ) SELECT l.order_id,p.id FROM lineage l JOIN payment_orders p ON p.id=l.id
      WHERE p.status='paid' AND p.purpose='plan_purchase' AND p.amount_vnd=l.amount_vnd
      ORDER BY p.paid_at,p.id""").fetchall()
    ids = {}
    for row in rows:
        ids.setdefault(row["order_id"], row["id"])
    for payment_id in ids.values():
        enqueue_paid_payment(payment_id)
    return len(ids)


def claim_job(lease_seconds=120):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        row = conn.execute("""SELECT j.*,o.plan_code,o.product_type,o.status AS order_status FROM netflix_provider_jobs j
            JOIN netflix_orders o ON o.id=j.order_id
            WHERE ((j.status='pending' AND j.next_attempt_at<=?) OR (j.status='leased' AND j.lease_until<=?))
            AND o.status IN ('queued','processing') ORDER BY j.next_attempt_at,j.id LIMIT 1""", (now,now)).fetchone()
        if not row:
            conn.execute("COMMIT")
            return None
        from .. import referral_delivery
        if not referral_delivery.authorize_claim(conn,row,now):
            conn.execute('COMMIT')
            return None
        token = secrets.token_urlsafe(24)
        conn.execute("UPDATE netflix_provider_jobs SET status='leased',lease_token=?,lease_until=?,attempt_count=attempt_count+1,updated_at=? WHERE id=?", (token,now+lease_seconds,now,row["id"]))
        conn.execute("UPDATE netflix_orders SET status='processing',updated_at=? WHERE id=?", (now,row["order_id"]))
        referral_delivery.update(conn,row['order_id'],'processing',now)
        result = dict(row)
        result["lease_token"] = token
        result["attempt_count"] = int(result.get("attempt_count") or 0) + 1
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def complete_job(job_id, lease_token, provider_result, key_ciphertext):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        job = conn.execute("SELECT * FROM netflix_provider_jobs WHERE id=? AND status='leased' AND lease_token=?", (job_id,lease_token)).fetchone()
        if not job:
            conn.execute("ROLLBACK")
            return False
        conn.execute("INSERT OR REPLACE INTO netflix_order_keys(order_id,key_ciphertext,created_at) VALUES(?,?,?)", (job["order_id"],key_ciphertext,now))
        conn.execute("UPDATE netflix_orders SET status='completed',provider_order_id=?,provider_trans_id=?,error_code=NULL,error_message=NULL,completed_at=?,updated_at=? WHERE id=?",
            (provider_result.get("order_id"),provider_result.get("trans_id"),now,now,job["order_id"]))
        conn.execute("UPDATE netflix_orders SET stock_reserved=0 WHERE id=?", (job["order_id"],))
        conn.execute("UPDATE netflix_provider_jobs SET status='succeeded',lease_token=NULL,lease_until=NULL,last_error_code=NULL,last_error_message=NULL,updated_at=? WHERE id=?", (now,job_id))
        from . import notification_outbox
        notification_outbox.enqueue(conn, job["order_id"], "delivered", now)
        from .. import referral_delivery
        referral_delivery.update(conn,job['order_id'],'completed',now)
        conn.execute("COMMIT")
        return True
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def fail_job(job, code, message, *, disposition="retry", delay=30):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        current = conn.execute("SELECT * FROM netflix_provider_jobs WHERE id=? AND status='leased' AND lease_token=?", (job["id"],job["lease_token"])).fetchone()
        if not current:
            conn.execute("ROLLBACK")
            return False
        order_id = current["order_id"]
        if disposition == "retry":
            conn.execute("UPDATE netflix_provider_jobs SET status='pending',next_attempt_at=?,lease_token=NULL,lease_until=NULL,last_error_code=?,last_error_message=?,updated_at=? WHERE id=?", (now+max(1,delay),code,str(message)[:240],now,job["id"]))
            conn.execute("UPDATE netflix_orders SET status='queued',error_code=?,error_message=?,updated_at=? WHERE id=?", (code,str(message)[:240],now,order_id))
        elif disposition == "reconcile":
            conn.execute("UPDATE netflix_provider_jobs SET status='awaiting_reconciliation',lease_token=NULL,lease_until=NULL,last_error_code=?,last_error_message=?,updated_at=? WHERE id=?", (code,str(message)[:240],now,job["id"]))
            conn.execute("UPDATE netflix_orders SET status='awaiting_reconciliation',error_code=?,error_message=?,updated_at=? WHERE id=?", (code,str(message)[:240],now,order_id))
            from .. import referral_delivery
            referral_delivery.update(conn,order_id,'review',now,str(message)[:240])
        else:
            conn.execute("UPDATE netflix_provider_jobs SET status=?,lease_token=NULL,lease_until=NULL,last_error_code=?,last_error_message=?,updated_at=? WHERE id=?", ("failed",code,str(message)[:240],now,job["id"]))
            order = conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
            if order['funding_source']=='referral':
                # A definitive rejection consumed no supplier key. Return the
                # shared reservation with the same sync-deficit accounting.
                _release_unpaid_order_tx(conn,order,now)
                from .. import referral_delivery
                referral_delivery.update(conn,order_id,'released',now,str(message)[:240])
                status='failed'
            elif order["payment_method"] == "coin":
                _refund_coin_tx(conn, order, now)
                status = "refunded"
            else:
                status = "refund_pending"
            conn.execute("UPDATE netflix_orders SET status=?,stock_reserved=0,error_code=?,error_message=?,updated_at=? WHERE id=?", (status,code,str(message)[:240],now,order_id))
        conn.execute("COMMIT")
        return True
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def _refund_coin_tx(conn, order, now):
    if order['funding_source']!='purchase':
        return
    key = f"netflix-refund:{order['id']}"
    if conn.execute("SELECT 1 FROM wallet_transactions WHERE idempotency_key=?", (key,)).fetchone():
        return
    wallet = conn.execute("SELECT balance_coin FROM wallets WHERE user_id=?", (order["user_id"],)).fetchone()
    before = wallet["balance_coin"] if wallet else 0
    after = before + order["coin_amount"]
    if wallet:
        conn.execute("UPDATE wallets SET balance_coin=?,updated_at=? WHERE user_id=?", (after,now,order["user_id"]))
    else:
        conn.execute("INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,?,?)", (order["user_id"],after,now))
    cursor = conn.execute("""INSERT INTO wallet_transactions(user_id,type,amount_coin,balance_before,balance_after,reference_type,reference_id,description,idempotency_key,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)""", (order["user_id"],"refund",order["coin_amount"],before,after,"netflix_order",str(order["id"]),"Hoàn Coin đơn Netflix",key,now))
    conn.execute("UPDATE netflix_orders SET refund_transaction_id=? WHERE id=?", (cursor.lastrowid,order["id"]))


def retry_order(order_id):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        order = conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
        if not order or order["status"] != "awaiting_reconciliation":
            conn.execute("ROLLBACK")
            return None
        conn.execute("UPDATE netflix_provider_jobs SET status='pending',attempt_count=0,next_attempt_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE order_id=?", (now,now,order_id))
        conn.execute("UPDATE netflix_orders SET status='queued',error_code=NULL,error_message=NULL,updated_at=? WHERE id=?", (now,order_id))
        result = dict(conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone())
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def reconcile_complete(order_id, provider_result, key_ciphertext):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        order = conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
        if not order or order["status"] not in ("awaiting_reconciliation", "queued", "processing"):
            conn.execute("ROLLBACK")
            return None
        conn.execute("INSERT OR REPLACE INTO netflix_order_keys(order_id,key_ciphertext,created_at) VALUES(?,?,?)", (order_id,key_ciphertext,now))
        conn.execute("UPDATE netflix_orders SET status='completed',stock_reserved=0,provider_order_id=?,provider_trans_id=?,error_code=NULL,error_message=NULL,completed_at=?,updated_at=? WHERE id=?",
            (provider_result.get("order_id"),provider_result.get("trans_id"),now,now,order_id))
        conn.execute("UPDATE netflix_provider_jobs SET status='succeeded',lease_token=NULL,lease_until=NULL,last_error_code=NULL,last_error_message=NULL,updated_at=? WHERE order_id=?", (now,order_id))
        from . import notification_outbox
        notification_outbox.enqueue(conn, order_id, "delivered", now)
        from .. import referral_delivery
        referral_delivery.update(conn,order_id,'completed',now)
        result = dict(conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone())
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


def mark_out_of_stock(plan_code):
    db.get_conn().execute("UPDATE netflix_products SET provider_stock=0,provider_available=0,updated_at=? WHERE plan_code=?", (time.time(),plan_code))


def list_orders(*, user_id=None, status=None, product_type=None, limit=30, offset=0):
    conn = db.get_conn()
    where, params = [], []
    if user_id is not None:
        where.append("o.user_id=?")
        params.append(user_id)
    if status and status != "all":
        where.append("o.status=?")
        params.append(status)
    if product_type is not None:
        if product_type not in ("netflix", "locket"):
            raise ValueError("invalid_product_type")
        where.append("o.product_type=?")
        params.append(product_type)
    sql = "FROM netflix_orders o JOIN users u ON u.id=o.user_id"
    clause = (" WHERE " + " AND ".join(where)) if where else ""
    total = conn.execute("SELECT COUNT(*) " + sql + clause, params).fetchone()[0]
    rows = conn.execute("SELECT o.*,u.username,u.display_name,u.email " + sql + clause + " ORDER BY o.created_at DESC LIMIT ? OFFSET ?", (*params,limit,offset)).fetchall()
    return {"items": [dict(r) for r in rows], "total": total}


def get_order(order_id, *, user_id=None):
    sql = "SELECT o.* FROM netflix_orders o WHERE o.id=?"
    params = [order_id]
    if user_id is not None:
        sql += " AND o.user_id=?"
        params.append(user_id)
    row = db.get_conn().execute(sql, params).fetchone()
    return dict(row) if row else None


def get_order_by_payment(payment_id, *, user_id=None):
    sql = "SELECT o.* FROM netflix_orders o WHERE o.payment_order_id=?"
    params = [payment_id]
    if user_id is not None:
        sql += " AND o.user_id=?"
        params.append(user_id)
    row = db.get_conn().execute(sql, params).fetchone()
    return dict(row) if row else None


def get_order_by_payment_lineage(payment_id, user_id):
    return _order_for_payment_tx(db.get_conn(), payment_id, user_id)


def get_job_for_order(order_id):
    row = db.get_conn().execute("SELECT * FROM netflix_provider_jobs WHERE order_id=?", (order_id,)).fetchone()
    return dict(row) if row else None


def get_ciphertext(order_id):
    row = db.get_conn().execute("SELECT key_ciphertext FROM netflix_order_keys WHERE order_id=?", (order_id,)).fetchone()
    return row["key_ciphertext"] if row else None


def set_provider_paused(paused, reason=None):
    db.get_conn().execute("UPDATE netflix_provider_state SET paused=?,pause_reason=?,updated_at=? WHERE id=1", (int(bool(paused)),(reason or "")[:200] or None,time.time()))


def provider_state():
    row = db.get_conn().execute("SELECT * FROM netflix_provider_state WHERE id=1").fetchone()
    return dict(row) if row else {"paused": 0, "pause_reason": None}


def admin_mark_refunded(order_id, *, refund_reference=None):
    conn = db.get_conn()
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    try:
        row = conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone()
        if not row or row["status"] != "refund_pending":
            conn.execute("ROLLBACK")
            return None
        conn.execute("UPDATE netflix_orders SET status='refunded',error_message=?,updated_at=? WHERE id=?", (("Hoàn VietQR: " + str(refund_reference or "đã xác nhận"))[:240],now,order_id))
        result = dict(conn.execute("SELECT * FROM netflix_orders WHERE id=?", (order_id,)).fetchone())
        conn.execute("COMMIT")
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
