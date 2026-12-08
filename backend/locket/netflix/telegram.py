"""Synchronous, secret-free Netflix messages for the durable Telegram outbox.

Only a confirmed Telegram message ID means delivery succeeded. Ambiguous
responses must be reconciled rather than automatically sent a second time.
"""

from __future__ import annotations

from datetime import datetime
import math
import os
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from flask import current_app, has_app_context
import requests

from ..notifications import (
    LOCAL_TIMEZONE,
    TELEGRAM_API_ROOT,
    _escape,
    _is_truthy_env,
    _telegram_config,
)


_EVENT_FLAGS = {
    "paid": "TELEGRAM_NOTIFY_NETFLIX_PAID",
    "delivered": "TELEGRAM_NOTIFY_NETFLIX_DELIVERED",
}
_REJECTION_CODES = {
    400: "telegram_bad_request",
    401: "telegram_unauthorized",
    403: "telegram_forbidden",
}


def event_enabled(event_type: str) -> bool:
    flag = _EVENT_FLAGS.get(event_type) if isinstance(event_type, str) else None
    return bool(
        flag
        and _is_truthy_env("TELEGRAM_NOTIFICATIONS_ENABLED")
        and _is_truthy_env(flag)
    )


def settings() -> dict[str, bool]:
    """Expose configuration presence and switches without exposing credentials."""
    return {
        "enabled": _is_truthy_env("TELEGRAM_NOTIFICATIONS_ENABLED"),
        "paid_enabled": _is_truthy_env(_EVENT_FLAGS["paid"]),
        "delivered_enabled": _is_truthy_env(_EVENT_FLAGS["delivered"]),
        "configured": bool(
            (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
            and (os.getenv("TELEGRAM_CHAT_ID") or "").strip()
        ),
    }


def can_deliver() -> bool:
    return _telegram_config() is not None


def _admin_url() -> str | None:
    explicit = (os.getenv("TELEGRAM_NETFLIX_ADMIN_URL") or "").strip()
    value = explicit or (os.getenv("TELEGRAM_ADMIN_ORDERS_URL") or "").strip()
    if not value or len(value) > 2048 or "\\" in value:
        return None
    if any(char.isspace() or ord(char) < 32 or ord(char) == 127 for char in value):
        return None
    try:
        parts = urlsplit(value)
        if (
            parts.scheme != "https"
            or not parts.hostname
            or parts.username is not None
            or parts.password is not None
        ):
            return None
        # Accessing port validates malformed and out-of-range ports.
        parts.port
        if explicit:
            return value
        query = [(key, item) for key, item in parse_qsl(parts.query, keep_blank_values=True) if key != "tab"]
        query.append(("tab", "netflix"))
        return urlunsplit(parts._replace(query=urlencode(query)))
    except ValueError:
        return None


def _amount(value: Any) -> str:
    try:
        # Outbox amounts are integers. Bound malformed legacy input as well.
        amount = max(0, min(int(value or 0), 999_999_999_999_999))
    except (ValueError, TypeError, OverflowError):
        amount = 0
    return f"{amount:,}".replace(",", ".")


def _time(timestamp: Any) -> str:
    try:
        moment = (
            datetime.now(tz=LOCAL_TIMEZONE)
            if timestamp is None
            else datetime.fromtimestamp(float(timestamp), tz=LOCAL_TIMEZONE)
        )
        return moment.strftime("%d/%m/%Y · %H:%M:%S")
    except (TypeError, ValueError, OverflowError, OSError):
        return "Không xác định"


def build_message(payload: dict[str, Any]) -> tuple[str, dict[str, Any] | None]:
    """Read only approved snapshots; provider responses and keys are never read.

    Field limits are applied before HTML escaping. Their combined worst-case
    escaped size stays below 4096 characters without cutting tags or entities.
    """
    delivered = payload.get("event_type") == "delivered"
    product_name = "LOCKET" if payload.get("product_type") == "locket" else "NETFLIX"
    title = product_name + (" · ĐÃ GIAO KEY" if delivered else " · ĐÃ THANH TOÁN")
    state = "Đã giao key" if delivered else "Đã thanh toán"
    coin = payload.get("payment_method") == "coin"
    paid = _amount(payload.get("coin_amount")) + " Coin" if coin else _amount(payload.get("amount_vnd")) + " đ"
    method = "Ví Coin" if coin else "Chuyển khoản VietQR"
    username = str(payload.get("customer_username") or "").strip().lstrip("@")
    lines = []
    if payload.get("is_test") is True:
        lines.extend(["<b>TIN KIỂM TRA · KHÔNG PHẢI ĐƠN HÀNG</b>", ""])
    lines.extend([
        f"<b>{title}</b>",
        "",
        f"<b>Mã đơn:</b> <code>{_escape(payload.get('order_code'), 80)}</code>",
        f"<b>Khách hàng:</b> {_escape(payload.get('customer_name') or 'Khách hàng', 80)}",
        f"<b>Tài khoản:</b> {'@' + _escape(username, 80) if username else 'Chưa cung cấp'}",
        f"<b>Gói:</b> {_escape(payload.get('plan_name'), 120)}",
        f"<b>Giá trị:</b> {_amount(payload.get('amount_vnd'))} đ",
        f"<b>Thanh toán:</b> {method} · <b>{paid}</b>",
        f"<b>Trạng thái:</b> {state}",
    ])
    if payload.get("transfer_code"):
        lines.append(f"<b>Mã chuyển khoản:</b> <code>{_escape(payload['transfer_code'], 80)}</code>")
    if payload.get("provider_trans_id"):
        lines.append(f"<b>Mã giao dịch nhà cung cấp:</b> <code>{_escape(payload['provider_trans_id'], 80)}</code>")
    lines.extend(["", f"<b>Thời gian:</b> {_time(payload.get('occurred_at'))} <b>(Asia/Bangkok)</b>"])
    url = _admin_url()
    keyboard = (
        {"inline_keyboard": [[{"text": "Mở đơn " + ("Locket" if product_name == "LOCKET" else "Netflix") + " trong Admin", "url": url}]]}
        if url else None
    )
    return "\n".join(lines), keyboard


def _result(
    status: str,
    error_code: str | None = None,
    *,
    message_id: int | None = None,
    retry_after: int | None = None,
) -> dict[str, Any]:
    return {"status": status, "message_id": message_id, "error_code": error_code, "retry_after": retry_after}


def _retry_after(body: Any) -> int | None:
    parameters = body.get("parameters") if isinstance(body, dict) else None
    value = parameters.get("retry_after") if isinstance(parameters, dict) else None
    if type(value) not in (int, float) or value <= 0:
        return None
    if type(value) is float and not math.isfinite(value):
        return None
    return math.ceil(min(value, 3600))


def send_event(payload: dict[str, Any]) -> dict[str, Any]:
    """Make exactly one bounded attempt and return only safe delivery metadata."""
    if not event_enabled(payload.get("event_type")):
        return _result("disabled", "event_disabled")
    if (
        has_app_context()
        and current_app.config.get("TESTING")
        and not _is_truthy_env("TELEGRAM_ALLOW_TEST_DELIVERY", "0")
    ):
        return _result("disabled", "test_mode")
    config = _telegram_config()
    if config is None:
        return _result("retry", "configuration_missing")
    token, chat_id = config
    message, keyboard = build_message(payload)
    request_payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": message,
        "parse_mode": "HTML",
        "link_preview_options": {"is_disabled": True},
    }
    if keyboard:
        request_payload["reply_markup"] = keyboard
    try:
        response = requests.post(
            f"{TELEGRAM_API_ROOT}/bot{token}/sendMessage",
            json=request_payload,
            timeout=(3.05, 5),
            allow_redirects=False,
        )
    except requests.ConnectTimeout:
        return _result("retry", "connect_timeout")
    except requests.ReadTimeout:
        return _result("unclear", "read_timeout")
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
    if status in _REJECTION_CODES:
        return _result("failed", _REJECTION_CODES[status])
    if 400 <= status < 500 and status != 429:
        return _result("failed", "telegram_http_error")
    try:
        body = response.json()
    except (ValueError, requests.RequestException):
        body = None
    if status == 429:
        return _result("retry", "rate_limited", retry_after=_retry_after(body))
    if not 200 <= status < 300:
        return _result("unclear", "telegram_http_error")
    if not isinstance(body, dict):
        return _result("unclear", "invalid_response")
    if body.get("ok") is False:
        code = body.get("error_code")
        if type(code) is int:
            if code == 429:
                return _result("retry", "rate_limited", retry_after=_retry_after(body))
            if code >= 500:
                return _result("unclear", "telegram_server_error")
            if code in _REJECTION_CODES:
                return _result("failed", _REJECTION_CODES[code])
        return _result("failed", "telegram_rejected")
    if body.get("ok") is not True:
        return _result("unclear", "invalid_response")
    result = body.get("result")
    message_id = result.get("message_id") if isinstance(result, dict) else None
    if type(message_id) is not int or message_id <= 0:
        return _result("unclear", "message_id_missing")
    return _result("sent", message_id=message_id)
