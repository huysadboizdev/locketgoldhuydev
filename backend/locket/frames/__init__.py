"""Catalog and manually handled Locket frame requests."""
from flask import Blueprint

bp = Blueprint("locket_frames", __name__, url_prefix="/api")

from . import routes  # noqa: E402,F401
