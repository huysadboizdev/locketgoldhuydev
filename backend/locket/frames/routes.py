"""Authenticated frame requests and admin queue; image assets are checksum allowlisted."""
from flask import g, jsonify, request, send_file

from ..admin_api import admin_token_required
from ..token_auth import access_required
from ..user_auth import get_client_ip, validate_csrf
from . import bp, service, storage


@bp.errorhandler(service.FrameError)
def frame_error(exc):
    return jsonify(success=False, error=exc.code, msg=exc.message, message=exc.message), exc.status


@bp.after_request
def protect_private_responses(response):
    if request.path.startswith(("/api/frame-requests", "/api/admin/frame-requests")):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@bp.get("/frames")
def catalog():
    from .catalog import image_url
    rows = storage.list_frames()
    items = [{key: row[key] for key in ("id", "source_key", "name", "category")} | {"image_url": image_url(row["sha256"])} for row in rows]
    return jsonify(success=True, items=items, categories=sorted({row["category"] for row in rows}))


@bp.get("/frames/images/<checksum>.png")
def frame_image(checksum):
    from .catalog import resolve_image_path
    try:
        path = resolve_image_path(checksum)
    except ValueError:
        raise service.FrameError("not_found", "Không tìm thấy ảnh khung.", 404)
    if not storage.checksum_referenced(checksum) or not path.is_file():
        raise service.FrameError("not_found", "Không tìm thấy ảnh khung.", 404)
    return send_file(path, mimetype="image/png", conditional=True, max_age=86400)


@bp.post("/frame-requests")
@access_required
def create_request():
    if not validate_csrf():
        raise service.FrameError("invalid_csrf_token", "Mã CSRF không hợp lệ. Vui lòng tải lại trang.", 403)
    values = service.validate_submission(request.get_json(silent=True))
    result, replay = storage.create_request(g.current_user, *values, get_client_ip())
    return jsonify(success=True, request=service.public_request(result), idempotent=replay), 200 if replay else 201


def pagination_args():
    try:
        limit = min(100, max(1, int(request.args.get("limit", 20))))
        offset = max(0, int(request.args.get("offset", 0)))
        if offset > service.MAX_SQLITE_ID:
            raise ValueError
    except (TypeError, ValueError):
        raise service.FrameError("invalid_pagination", "Thông tin phân trang không hợp lệ.")
    return limit, offset


@bp.get("/frame-requests/mine")
@access_required
def mine():
    limit, offset = pagination_args()
    items, pagination = storage.list_requests(user_id=g.current_user["id"], limit=limit, offset=offset)
    return jsonify(success=True, items=[service.public_request(item) for item in items], pagination=pagination)


@bp.get("/admin/frame-requests")
@admin_token_required
def admin_list():
    limit, offset = pagination_args()
    status = request.args.get("status") or None
    if status and status not in ("pending", "processing", "completed", "rejected"):
        raise service.FrameError("invalid_status", "Trạng thái không hợp lệ.")
    request_id = request.args.get("request_id")
    if request_id is not None:
        try:
            request_id = int(request_id)
            if not 1 <= request_id <= service.MAX_SQLITE_ID:
                raise ValueError
        except ValueError:
            raise service.FrameError("invalid_request_id", "Mã yêu cầu không hợp lệ.")
    items, pagination = storage.list_requests(status=status, q=(request.args.get("q") or "").strip()[:200],
                                               request_id=request_id, limit=limit, offset=offset)
    return jsonify(success=True, items=[service.public_request(item, admin=True) for item in items], pagination=pagination)


def update_status(request_id, action):
    note = service.validate_note(request.get_json(silent=True), required=action == "reject")
    result = storage.transition(request_id, action, g.current_user["id"], note,
        ip_address=get_client_ip(), user_agent=request.headers.get("User-Agent"))
    return jsonify(success=True, request=service.public_request(result, admin=True))


@bp.post("/admin/frame-requests/<int:request_id>/start")
@admin_token_required
def start(request_id):
    return update_status(request_id, "start")


@bp.post("/admin/frame-requests/<int:request_id>/complete")
@admin_token_required
def complete(request_id):
    return update_status(request_id, "complete")


@bp.post("/admin/frame-requests/<int:request_id>/reject")
@admin_token_required
def reject(request_id):
    return update_status(request_id, "reject")


@bp.post("/admin/frame-requests/<int:request_id>/retry-notification")
@admin_token_required
def retry_notification(request_id):
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or type(body.get("confirm_unclear", False)) is not bool:
        raise service.FrameError("invalid_payload", "Thông tin xác nhận gửi lại không hợp lệ.")
    result = storage.retry_notification(request_id, g.current_user["id"], confirm_unclear=body.get("confirm_unclear", False),
        ip_address=get_client_ip(), user_agent=request.headers.get("User-Agent"))
    return jsonify(success=True, request=service.public_request(result, admin=True))
