"""Netflix key shop, isolated from Locket activation orders."""

from flask import Blueprint

bp = Blueprint("netflix", __name__, url_prefix="/api/netflix")

from . import routes  # noqa: E402,F401
