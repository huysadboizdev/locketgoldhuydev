"""SQLite transactions for immutable frame snapshots and manual processing."""
import time

from .. import db
from . import service


def migrate(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS locket_frames (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL, category TEXT NOT NULL, sha256 TEXT NOT NULL,
        source_url TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0, created_at REAL NOT NULL, updated_at REAL NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS frame_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT, request_code TEXT UNIQUE,
        user_id INTEGER NOT NULL, locket_username TEXT NOT NULL, recipient_key TEXT NOT NULL,
        frame_id INTEGER NOT NULL, frame_name_snapshot TEXT NOT NULL, frame_sha256_snapshot TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','rejected')),
        admin_note TEXT, handled_by_admin_id INTEGER, fingerprint TEXT NOT NULL,
        idempotency_key TEXT NOT NULL, ip_address TEXT NOT NULL,
        created_at REAL NOT NULL, updated_at REAL NOT NULL, UNIQUE(user_id,idempotency_key))""")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_frame_active_recipient ON frame_requests(recipient_key) WHERE status IN ('pending','processing')")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_frame_user_created ON frame_requests(user_id,created_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_frame_ip_created ON frame_requests(ip_address,created_at)")
    from . import notifications
    notifications.migrate(conn)


def list_frames():
    return [dict(row) for row in db.get_conn().execute(
        "SELECT * FROM locket_frames WHERE is_active=1 ORDER BY sort_order,id")]


def _select():
    return """SELECT r.*,u.username AS website_username,e.status AS notification_status
        FROM frame_requests r LEFT JOIN users u ON u.id=r.user_id
        LEFT JOIN frame_notification_events e ON e.request_id=r.id"""


def get_request(request_id, conn=None):
    if type(request_id) is not int or not 1 <= request_id <= service.MAX_SQLITE_ID:
        raise service.FrameError("invalid_request_id", "Mã yêu cầu không hợp lệ.")
    row = (conn or db.get_conn()).execute(_select() + " WHERE r.id=?", (request_id,)).fetchone()
    return dict(row) if row else None


def create_request(user, username, recipient, frame_id, key, fingerprint, ip_address):
    from . import notifications
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        now = time.time()
        previous = conn.execute("SELECT id,fingerprint FROM frame_requests WHERE user_id=? AND idempotency_key=?",
                                (user["id"], key)).fetchone()
        if previous:
            if previous["fingerprint"] != fingerprint:
                raise service.FrameError("idempotency_conflict", "Mã yêu cầu đã được dùng với thông tin khác.", 409)
            result = get_request(previous["id"], conn)
            conn.commit()
            return result, True
        service.creation_allowed(user)
        frame = conn.execute("SELECT * FROM locket_frames WHERE id=? AND is_active=1", (frame_id,)).fetchone()
        if not frame:
            raise service.FrameError("invalid_frame", "Khung không tồn tại hoặc đã ngừng nhận yêu cầu.")
        if conn.execute("SELECT 1 FROM frame_requests WHERE recipient_key=? AND status IN ('pending','processing')",
                        (recipient,)).fetchone():
            raise service.FrameError("recipient_pending", "Tài khoản Locket đang có yêu cầu chờ admin xử lý.", 409)
        user_count = conn.execute("SELECT COUNT(*) FROM frame_requests WHERE user_id=? AND created_at>=?",
                                  (user["id"], now - 600)).fetchone()[0]
        ip_count = conn.execute("SELECT COUNT(*) FROM frame_requests WHERE ip_address=? AND created_at>=?",
                                (ip_address, now - 600)).fetchone()[0]
        if user_count >= 3 or ip_count >= 20:
            raise service.FrameError("rate_limited", "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau 10 phút.", 429)
        cursor = conn.execute("""INSERT INTO frame_requests
            (user_id,locket_username,recipient_key,frame_id,frame_name_snapshot,frame_sha256_snapshot,
             fingerprint,idempotency_key,ip_address,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (user["id"], username, recipient, frame_id, frame["name"], frame["sha256"],
                                               fingerprint, key, ip_address, now, now))
        request_id = cursor.lastrowid
        conn.execute("UPDATE frame_requests SET request_code=? WHERE id=?", (f"FRAME-{request_id:06d}", request_id))
        notifications.enqueue(conn, request_id, now=now)
        result = get_request(request_id, conn)
        conn.commit()
        return result, False
    except BaseException:
        conn.rollback()
        raise


def list_requests(*, user_id=None, status=None, q=None, request_id=None, limit=20, offset=0):
    where, params = [], []
    if user_id is not None:
        where.append("r.user_id=?")
        params.append(user_id)
    if status:
        where.append("r.status=?")
        params.append(status)
    if request_id is not None:
        where.append("r.id=?")
        params.append(request_id)
    if q:
        where.append("(r.request_code LIKE ? ESCAPE '\\' OR r.locket_username LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')")
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        params.extend(["%" + escaped + "%"] * 3)
    suffix = " WHERE " + " AND ".join(where) if where else ""
    conn = db.get_conn()
    total = conn.execute("SELECT COUNT(*) FROM frame_requests r LEFT JOIN users u ON u.id=r.user_id" + suffix, params).fetchone()[0]
    items = [dict(row) for row in conn.execute(_select() + suffix + " ORDER BY r.id DESC LIMIT ? OFFSET ?", params + [limit, offset])]
    return items, {"total": total, "limit": limit, "offset": offset, "has_more": offset + len(items) < total}


def transition(request_id, action, admin_id, note, *, ip_address=None, user_agent=None):
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        before = get_request(request_id, conn)
        if before is None:
            raise service.FrameError("not_found", "Không tìm thấy yêu cầu.", 404)
        allowed, target = {"start": ({"pending"}, "processing"), "complete": ({"processing"}, "completed"),
                           "reject": ({"pending", "processing"}, "rejected")}[action]
        if before["status"] not in allowed:
            raise service.FrameError("invalid_transition", "Trạng thái yêu cầu đã thay đổi hoặc không cho phép thao tác này.", 409)
        conn.execute("UPDATE frame_requests SET status=?,admin_note=COALESCE(?,admin_note),handled_by_admin_id=?,updated_at=? WHERE id=?",
                     (target, note, admin_id, time.time(), request_id))
        result = get_request(request_id, conn)
        db.record_admin_audit_log(admin_id, "frame_request_" + action, "frame_request", request_id,
            before_data={"status": before["status"], "admin_note": before["admin_note"]},
            after_data={"status": target, "admin_note": result["admin_note"]}, ip_address=ip_address, user_agent=user_agent)
        conn.commit()
        return result
    except BaseException:
        conn.rollback()
        raise


def retry_notification(request_id, admin_id, *, confirm_unclear=False, ip_address=None, user_agent=None):
    from . import notifications
    conn = db.get_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        before = get_request(request_id, conn)
        if not before:
            raise service.FrameError("not_found", "Không tìm thấy yêu cầu.", 404)
        try:
            notifications.retry(conn, request_id, confirm_unclear=confirm_unclear)
        except ValueError as exc:
            raise service.FrameError(str(exc), "Chưa thể gửi lại thông báo. Vui lòng kiểm tra trạng thái và xác nhận nếu chưa rõ kết quả gửi.", 409) from exc
        result = get_request(request_id, conn)
        db.record_admin_audit_log(admin_id, "frame_request_retry_notification", "frame_request", request_id,
            before_data={"notification_status": before["notification_status"]},
            after_data={"notification_status": result["notification_status"], "confirm_unclear": confirm_unclear},
            ip_address=ip_address, user_agent=user_agent)
        conn.commit()
        return result
    except BaseException:
        conn.rollback()
        raise


def checksum_referenced(checksum):
    conn = db.get_conn()
    return conn.execute("""SELECT 1 FROM locket_frames WHERE sha256=? UNION ALL
        SELECT 1 FROM frame_requests WHERE frame_sha256_snapshot=? LIMIT 1""", (checksum, checksum)).fetchone() is not None
