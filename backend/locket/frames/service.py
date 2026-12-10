"""Local validation and safe API projections; never resolves Locket identities."""
import hashlib
import json
import re

from ..manual_locket_service import ManualLookupError, normalize_pro_recipient
from ..pro_trial import recipient_key

MAX_SQLITE_ID = 2 ** 63 - 1


class FrameError(Exception):
    def __init__(self, code, message, status=400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def validate_submission(body):
    if not isinstance(body, dict):
        raise FrameError("invalid_payload", "Dữ liệu yêu cầu không hợp lệ.")
    try:
        username = normalize_pro_recipient(body.get("username"))
        recipient = recipient_key(username)
    except ManualLookupError as exc:
        raise FrameError(exc.code, exc.message) from exc
    frame_id = body.get("frame_id")
    if type(frame_id) is not int or not 1 <= frame_id <= MAX_SQLITE_ID:
        raise FrameError("invalid_frame", "Vui lòng chọn khung hợp lệ.")
    key = body.get("idempotency_key")
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{8,100}", key):
        raise FrameError("invalid_idempotency_key", "Mã gửi yêu cầu không hợp lệ. Vui lòng tải lại trang.")
    fingerprint = hashlib.sha256(json.dumps([recipient, frame_id], separators=(",", ":")).encode()).hexdigest()
    return username, recipient, frame_id, key, fingerprint


def creation_allowed(user):
    from .. import site_settings
    settings = site_settings.get_maintenance()
    if settings.get("enabled") and not (settings.get("allow_admin", True) and user.get("role") == "admin"):
        raise FrameError("maintenance", settings.get("message") or "Hệ thống đang bảo trì. Vui lòng thử lại sau.", 503)


def public_request(row, *, admin=False):
    from .catalog import image_url
    fields = ("id", "request_code", "user_id", "website_username", "locket_username", "frame_id",
              "frame_name_snapshot", "frame_sha256_snapshot", "status", "created_at", "updated_at", "notification_status")
    result = {key: row.get(key) for key in fields}
    result["image_url"] = image_url(row["frame_sha256_snapshot"])
    if row["status"] == "rejected":
        result["rejection_reason"] = row.get("admin_note")
    if admin:
        result.update({key: row.get(key) for key in ("admin_note", "handled_by_admin_id")})
    return result


def validate_note(body, *, required=False):
    if not isinstance(body, dict):
        raise FrameError("invalid_payload", "Dữ liệu yêu cầu không hợp lệ.")
    note = body.get("note")
    if note is None and not required:
        return None
    if not isinstance(note, str) or len(note.strip()) > 500 or (required and len(note.strip()) < 5):
        raise FrameError("invalid_note", "Lý do từ chối cần từ 5 đến 500 ký tự." if required else "Ghi chú tối đa 500 ký tự.")
    return note.strip()
