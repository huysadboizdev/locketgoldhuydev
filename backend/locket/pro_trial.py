"""Once-per-account Pro trial and two free claims per Vietnam calendar day.

All mutating helpers run inside the caller's BEGIN IMMEDIATE transaction.
Recipient keys only join locally known aliases; share tokens are not verified UIDs.
"""
import time
from datetime import datetime, timedelta, timezone

from .checkout_review import PurchaseReviewError

VIETNAM = timezone(timedelta(hours=7))
LIMIT = 2
USED_MESSAGE = 'Bạn đã sử dụng lượt dùng thử duy nhất (miễn phí hoặc 5.000đ). Vui lòng chọn gói Pro chính thức.'
PENDING_MESSAGE = 'Bạn đang có đơn dùng thử chờ thanh toán. Vui lòng thanh toán, hủy hoặc chờ mã hết hạn trước khi đăng ký lại.'
RULE = 'Mỗi tài khoản chỉ được dùng thử một lần duy nhất, kể cả miễn phí hoặc trả phí 5.000đ.'


def is_trial(plan):
    return bool(plan and plan.get('activation_provider') == 'manual_locket_pro'
                and plan.get('service_type', 'locket') == 'locket' and plan.get('price_vnd') == 5000)


def recipient_key(value):
    from .manual_locket_service import normalize_pro_recipient
    canonical = normalize_pro_recipient(value)
    if canonical.startswith('https://locket.camera/links/'):
        return 'share:' + canonical.removeprefix('https://locket.camera/links/')
    return 'username:' + canonical.removeprefix('https://locket.cam/').lower()


def day_window(now):
    start = datetime.fromtimestamp(now, VIETNAM).replace(hour=0, minute=0, second=0, microsecond=0)
    return start.date().isoformat(), start.timestamp(), (start + timedelta(days=1)).timestamp()


def migrate(conn):
    from .db import _add_columns_if_missing
    from .manual_locket_service import ManualLookupError
    _add_columns_if_missing(conn, 'activation_orders', {
        'is_pro_trial': 'INTEGER NOT NULL DEFAULT 0',
        'is_free_trial': 'INTEGER NOT NULL DEFAULT 0',
        'trial_recipient_key': 'TEXT',
    })
    # Claims deliberately survive order/user deletion. No cascading foreign keys.
    conn.execute('''CREATE TABLE IF NOT EXISTS pro_trial_claims (
        order_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
        recipient_key TEXT NOT NULL, claimed_at REAL NOT NULL,
        is_free INTEGER NOT NULL DEFAULT 0)''')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_trial_user ON pro_trial_claims(user_id)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_trial_recipient ON pro_trial_claims(recipient_key)')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_trial_day ON pro_trial_claims(is_free,claimed_at)')
    # Classify by immutable original price, never by the current name or plan price.
    rows = conn.execute('''SELECT a.* FROM activation_orders a
        WHERE a.activation_provider_snapshot='manual_locket_pro'
        AND a.service_type_snapshot='locket'
        AND (a.is_pro_trial=1 OR COALESCE(a.original_price_vnd_snapshot,a.price_vnd_snapshot)=5000)''').fetchall()
    for raw in rows:
        row = dict(raw)
        key = row.get('trial_recipient_key')
        if not key:
            try:
                key = recipient_key(row['locket_username'])
            except (ValueError, ManualLookupError):
                # Preserve historical malformed input without guessing its identity.
                key = 'historical:' + str(row['id'])
        conn.execute('UPDATE activation_orders SET is_pro_trial=1,trial_recipient_key=? WHERE id=?', (key,row['id']))
        paid = conn.execute("SELECT paid_at FROM payment_orders WHERE id=? AND status='paid'", (row['payment_order_id'],)).fetchone()
        debit = conn.execute("SELECT created_at FROM wallet_transactions WHERE reference_type='activation_order' AND reference_id=? AND type='purchase'", (str(row['id']),)).fetchone()
        if paid or debit or row['status'] in ('paid','processing','completed','queued','awaiting_queue'):
            at = (paid['paid_at'] if paid else None) or (debit['created_at'] if debit else None) or row.get('paid_at') or row['created_at']
            conn.execute('INSERT OR IGNORE INTO pro_trial_claims VALUES(?,?,?,?,?)',
                         (row['id'],row['user_id'],key,at,row['is_free_trial']))


def status(conn, user_id, recipient=None, now=None, exclude_order=None):
    now = time.time() if now is None else now
    day, start, reset = day_window(now)
    key = recipient_key(recipient) if recipient else None
    used = conn.execute('''SELECT 1 FROM pro_trial_claims
        WHERE (user_id=? OR recipient_key=?) AND order_id!=? LIMIT 1''',
        (user_id, key, exclude_order or -1)).fetchone() is not None
    pending = conn.execute('''SELECT 1 FROM activation_orders a JOIN payment_orders p ON p.id=a.payment_order_id
        WHERE a.is_pro_trial=1 AND (a.user_id=? OR a.trial_recipient_key=?) AND a.id!=?
        AND (p.status IN ('underpaid','review_needed') OR (p.status='pending' AND p.expires_at>?)) LIMIT 1''',
        (user_id,key,exclude_order or -1,now)).fetchone() is not None
    taken = conn.execute('SELECT COUNT(*) FROM pro_trial_claims WHERE is_free=1 AND claimed_at>=? AND claimed_at<?',
                         (start,reset)).fetchone()[0]
    remaining = max(0,LIMIT-taken)
    message = (USED_MESSAGE if used else PENDING_MESSAGE if pending else
               f'Hôm nay còn {remaining}/2 suất dùng thử miễn phí. ' + RULE if remaining else
               'Hôm nay đã đủ 2 suất dùng thử miễn phí. Bạn có thể dùng thử với giá 5.000đ hoặc quay lại sau 00:00 ngày mai (giờ Việt Nam). ' + RULE)
    return dict(day=day, free_remaining=remaining, daily_limit=LIMIT, resets_at=reset,
                server_time=now, used=used, pending=pending, eligible=not used and not pending,
                message=message, price_vnd=0 if remaining and not used and not pending else 5000)


def ensure_eligible(conn, user_id, recipient, *, now=None, exclude_order=None):
    result = status(conn,user_id,recipient,now,exclude_order)
    if result['used']:
        raise PurchaseReviewError('TRIAL_ALREADY_USED',409,USED_MESSAGE)
    if result['pending']:
        raise PurchaseReviewError('TRIAL_PAYMENT_PENDING',409,PENDING_MESSAGE)
    return result


def offer(conn, plan, user_id, recipient, method, *, coupon_code=None, now=None):
    if not is_trial(plan):
        return None
    result = ensure_eligible(conn,user_id,recipient,now=now)
    if coupon_code:
        raise PurchaseReviewError('TRIAL_COUPON_NOT_ALLOWED',400,'Gói dùng thử không áp dụng thêm mã giảm giá.')
    # Free delivery is fulfilled through the atomic zero-debit order path, not bank QR.
    free = result['free_remaining'] > 0
    if free and method == 'qr':
        raise PurchaseReviewError('TRIAL_FREE_AVAILABLE',409,'Bạn còn lượt nhận miễn phí. Vui lòng chọn Nhận dùng thử miễn phí, không cần chuyển khoản.')
    return {**result, 'is_free': free}


def stamp(conn, order_id, offer):
    if offer is None:
        return
    row = conn.execute('SELECT * FROM activation_orders WHERE id=?',(order_id,)).fetchone()
    conn.execute('UPDATE activation_orders SET is_pro_trial=1,is_free_trial=?,trial_recipient_key=? WHERE id=?',
                 (int(offer['is_free']),recipient_key(row['locket_username']),order_id))


def claim(conn, order_id, now):
    row = conn.execute('SELECT * FROM activation_orders WHERE id=?',(order_id,)).fetchone()
    if not row or not row['is_pro_trial']:
        return
    if conn.execute('SELECT 1 FROM pro_trial_claims WHERE order_id=?',(order_id,)).fetchone():
        return
    result = ensure_eligible(conn,row['user_id'],row['locket_username'],now=now,exclude_order=order_id)
    if row['is_free_trial'] and result['free_remaining'] <= 0:
        raise PurchaseReviewError('PURCHASE_REVIEW_CHANGED',409)
    conn.execute('INSERT INTO pro_trial_claims VALUES(?,?,?,?,?)',
                 (order_id,row['user_id'],row['trial_recipient_key'],now,row['is_free_trial']))


def verify_trial_review(token, trial_offer):
    if trial_offer is not None and not token:
        raise PurchaseReviewError('PURCHASE_REVIEW_REQUIRED')
