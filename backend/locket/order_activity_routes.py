"""Public and admin activity APIs, independent of maintenance-gated blueprints."""
from flask import Blueprint, current_app, g, jsonify, request
from werkzeug.exceptions import HTTPException

from . import order_activity
from .admin_api import admin_token_required
from .user_auth import get_client_ip


bp = Blueprint("order_activity", __name__)
_PUBLIC_PATH = "/api/activity-notifications"
_ADMIN_PATH = "/api/admin/activity-notifications"
_PREVIEW_PATH = _ADMIN_PATH + "/preview"
ACTIVITY_PATHS = frozenset((_PUBLIC_PATH, _ADMIN_PATH, _PREVIEW_PATH))


@bp.after_app_request
def no_store_activity_responses(response):
    # App-level so routing errors (for example, a wrong method) are covered too.
    if request.path in ACTIVITY_PATHS:
        response.headers["Cache-Control"] = "private, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
    return response


@bp.errorhandler(order_activity.RevisionConflict)
def revision_conflict(error):
    return jsonify({"success": False, "error": "revision_conflict", "msg": str(error)}), 409


@bp.errorhandler(ValueError)
def invalid_config(error):
    return jsonify({"success": False, "error": "validation_error", "msg": str(error)}), 400


@bp.errorhandler(Exception)
def activity_error(error):
    if isinstance(error, HTTPException):
        return error
    current_app.logger.exception("Order activity request failed")
    return jsonify({"success": False, "error": "internal_error", "msg": "Order activity request could not be completed."}), 500


@bp.get(_PUBLIC_PATH)
def public_feed():
    if request.args:
        raise ValueError("Order activity notifications do not accept listing or search parameters.")
    return jsonify(order_activity.get_feed())


@bp.get(_ADMIN_PATH)
@admin_token_required
def admin_config():
    return jsonify({"success": True, "config": order_activity.get_config()})


@bp.put(_ADMIN_PATH)
@admin_token_required
def save_admin_config():
    saved = order_activity.save_config(
        request.get_json(silent=True),
        admin_user_id=g.current_user["id"],
        ip_address=get_client_ip(),
        user_agent=request.headers.get("User-Agent", "")[:255],
    )
    return jsonify({"success": True, "config": saved})


@bp.post(_PREVIEW_PATH)
@admin_token_required
def admin_preview():
    config = order_activity.validate_config(request.get_json(silent=True))
    return jsonify(order_activity.get_feed(config=config, preview=True))
