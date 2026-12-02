"""Offline tests: no app factory, database, provider, or live Telegram calls."""

import importlib
import math
import os
from pathlib import Path
import sys
from unittest.mock import Mock

from flask import Flask
import pytest
import requests


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def transport():
    path = Path(__file__).resolve().parents[1] / "locket" / "netflix" / "telegram.py"
    assert path.exists(), "Netflix Telegram transport module has not been implemented"
    return importlib.import_module("locket.netflix.telegram")


@pytest.fixture(autouse=True)
def offline_environment(monkeypatch):
    for name in list(os.environ):
        if name.startswith("TELEGRAM_"):
            monkeypatch.delenv(name)
    monkeypatch.setenv("PYTHON_DOTENV_DISABLED", "1")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123456:transport-test-token")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "-100123456789")
    post = Mock(side_effect=AssertionError("Live Telegram calls are forbidden"))
    monkeypatch.setattr(requests, "post", post)
    return post


@pytest.fixture
def payload():
    return {
        "event_type": "paid", "order_code": "NF-001", "customer_name": "Khách <A> & B",
        "customer_username": "buyer", "plan_name": "Netflix <1 tháng>",
        "amount_vnd": 50000, "coin_amount": 50, "payment_method": "qr", "occurred_at": 0,
        "transfer_code": "NF001", "provider_trans_id": "provider-17",
    }


def response(status=200, body=None):
    result = Mock(status_code=status)
    result.json.return_value = body if body is not None else {"ok": True, "result": {"message_id": 17}}
    return result


def allow_http(post, result):
    post.side_effect = None
    post.return_value = result


def test_flags_default_to_both_supported_events_enabled():
    module = transport()
    assert module.event_enabled("paid") is True
    assert module.event_enabled("delivered") is True
    assert module.event_enabled("unknown") is False
    assert module.event_enabled(None) is False
    assert module.settings() == {"enabled": True, "paid_enabled": True, "delivered_enabled": True, "configured": True}
    assert module.can_deliver() is True


@pytest.mark.parametrize("name,event,other", [
    ("TELEGRAM_NOTIFY_NETFLIX_PAID", "paid", "delivered"),
    ("TELEGRAM_NOTIFY_NETFLIX_DELIVERED", "delivered", "paid"),
])
def test_independent_event_flags_do_not_disable_other_event(monkeypatch, name, event, other):
    monkeypatch.setenv(name, "0")
    module = transport()
    assert module.event_enabled(event) is False
    assert module.event_enabled(other) is True
    assert module.settings()[event + "_enabled"] is False
    assert module.settings()[other + "_enabled"] is True


@pytest.mark.parametrize("value", ["0", "false", "off", "no"])
def test_global_flag_disables_both_events(monkeypatch, value):
    monkeypatch.setenv("TELEGRAM_NOTIFICATIONS_ENABLED", value)
    module = transport()
    assert module.event_enabled("paid") is False
    assert module.event_enabled("delivered") is False
    assert module.can_deliver() is False
    assert module.settings()["enabled"] is False


@pytest.mark.parametrize("name", ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"])
def test_missing_credentials_are_reported_without_exposing_values(monkeypatch, name):
    monkeypatch.setenv(name, "  ")
    module = transport()
    assert module.can_deliver() is False
    assert module.settings()["configured"] is False
    assert all(type(value) is bool for value in module.settings().values())


def test_paid_message_escapes_whitelisted_fields_and_ignores_secrets(payload):
    payload.update({
        "raw_key": "DO-NOT-SEND-RAW-KEY", "key_ciphertext": "DO-NOT-SEND-CIPHERTEXT",
        "token": "DO-NOT-SEND-TOKEN", "APIsecret": "DO-NOT-SEND-APISECRET",
        "arbitrary": "DO-NOT-SEND-ARBITRARY", "provider_response": {"key": "DO-NOT-SEND-PROVIDER"},
    })
    message, keyboard = transport().build_message(payload)
    assert "NETFLIX · ĐÃ THANH TOÁN" in message
    assert "Khách &lt;A&gt; &amp; B" in message
    assert "Netflix &lt;1 tháng&gt;" in message
    assert "<A>" not in message and "<1 tháng>" not in message
    assert "DO-NOT-SEND" not in message
    for value in ["NF-001", "@buyer", "50.000 đ", "VietQR", "Đã thanh toán", "NF001", "provider-17"]:
        assert value in message
    assert "01/01/1970 · 07:00:00" in message
    assert "Asia/Bangkok" in message
    assert keyboard is None


def test_delivered_coin_message_includes_delivery_state(payload):
    message, _ = transport().build_message({**payload, "event_type": "delivered", "payment_method": "coin"})
    assert "NETFLIX · ĐÃ GIAO KEY" in message
    assert "Đã giao key" in message
    assert "50 Coin" in message and "Ví Coin" in message


def test_smoke_message_is_prominently_marked_as_test(payload):
    message, _ = transport().build_message({**payload, "is_test": True})
    assert message.splitlines()[0] == "<b>TIN KIỂM TRA · KHÔNG PHẢI ĐƠN HÀNG</b>"
    assert "NETFLIX · ĐÃ THANH TOÁN" in message


def test_message_caps_fields_without_truncating_html_entities(payload):
    hostile = "'" * 10000
    payload.update({name: hostile for name in ["order_code", "customer_name", "customer_username", "plan_name", "transfer_code", "provider_trans_id"]})
    message, _ = transport().build_message(payload)
    assert len(message) <= 4096
    assert message.count("&#x27;") <= 520
    assert message.endswith("</b>")


@pytest.mark.parametrize("timestamp", ["not-a-timestamp", math.inf, -math.inf, math.nan, 10**100])
def test_invalid_timestamps_are_safe(payload, timestamp):
    message, _ = transport().build_message({**payload, "occurred_at": timestamp})
    assert "Asia/Bangkok" in message and len(message) <= 4096


def test_explicit_admin_url_wins(monkeypatch, payload):
    monkeypatch.setenv("TELEGRAM_NETFLIX_ADMIN_URL", "https://admin.example/netflix?filter=paid#top")
    monkeypatch.setenv("TELEGRAM_ADMIN_ORDERS_URL", "https://admin.example/admin?tab=orders")
    _, keyboard = transport().build_message(payload)
    assert keyboard == {"inline_keyboard": [[{"text": "Mở đơn Netflix trong Admin", "url": "https://admin.example/netflix?filter=paid#top"}]]}


def test_fallback_admin_url_replaces_tab_and_preserves_query_and_fragment(monkeypatch, payload):
    monkeypatch.setenv("TELEGRAM_ADMIN_ORDERS_URL", "https://admin.example/admin?tab=orders&x=a%26b&tab=old#top")
    _, keyboard = transport().build_message(payload)
    assert keyboard["inline_keyboard"][0][0]["url"] == "https://admin.example/admin?x=a%26b&tab=netflix#top"


@pytest.mark.parametrize("url", [
    "http://unsafe.example/admin", "javascript:alert(1)", "https:///missing-host",
    "https://user:secret@admin.example/admin", "https://admin.example:bad/admin",
    "https://admin.example/\nadmin", "https://admin.example\\@evil.example/admin",
])
def test_unsafe_admin_urls_are_omitted(monkeypatch, payload, url):
    monkeypatch.setenv("TELEGRAM_NETFLIX_ADMIN_URL", url)
    _, keyboard = transport().build_message(payload)
    assert keyboard is None


def test_success_requires_positive_integer_message_id(offline_environment, payload):
    allow_http(offline_environment, response())
    result = transport().send_event(payload)
    assert result == {"status": "sent", "message_id": 17, "error_code": None, "retry_after": None}
    offline_environment.assert_called_once()
    args, kwargs = offline_environment.call_args
    assert args == ("https://api.telegram.org/bot123456:transport-test-token/sendMessage",)
    assert kwargs["timeout"] == (3.05, 5)
    assert kwargs["json"]["parse_mode"] == "HTML"
    assert kwargs["json"]["chat_id"] == "-100123456789"
    assert kwargs["json"]["link_preview_options"] == {"is_disabled": True}
    assert "reply_markup" not in kwargs["json"]


def test_admin_button_is_sent(monkeypatch, offline_environment, payload):
    monkeypatch.setenv("TELEGRAM_NETFLIX_ADMIN_URL", "https://admin.example/netflix")
    allow_http(offline_environment, response())
    transport().send_event(payload)
    assert offline_environment.call_args.kwargs["json"]["reply_markup"]["inline_keyboard"][0][0]["url"] == "https://admin.example/netflix"


@pytest.mark.parametrize("message_id", [None, True, False, 0, -1, 1.5, "17"])
def test_success_without_confirmed_message_id_is_unclear(offline_environment, payload, message_id):
    allow_http(offline_environment, response(body={"ok": True, "result": {"message_id": message_id}}))
    result = transport().send_event(payload)
    assert result == {"status": "unclear", "message_id": None, "error_code": "message_id_missing", "retry_after": None}


@pytest.mark.parametrize("delay,expected", [(25, 25), (99999, 3600), (1.5, 2), (0, None), (-1, None), (True, None), ("30", None), (math.inf, None)])
def test_rate_limit_is_retryable_with_validated_delay(offline_environment, payload, delay, expected):
    allow_http(offline_environment, response(429, {"ok": False, "error_code": 429, "parameters": {"retry_after": delay}}))
    assert transport().send_event(payload) == {"status": "retry", "message_id": None, "error_code": "rate_limited", "retry_after": expected}


def test_rate_limit_survives_invalid_json(offline_environment, payload):
    result = response(429)
    result.json.side_effect = ValueError("sensitive-token-from-response")
    allow_http(offline_environment, result)
    assert transport().send_event(payload) == {"status": "retry", "message_id": None, "error_code": "rate_limited", "retry_after": None}


def test_enormous_integer_retry_after_is_capped_without_float_overflow(offline_environment, payload):
    allow_http(offline_environment, response(429, {"ok": False, "parameters": {"retry_after": 10**1000}}))
    assert transport().send_event(payload)["retry_after"] == 3600


@pytest.mark.parametrize("exception,status,error_code", [
    (requests.ConnectTimeout("SECRET URL token"), "retry", "connect_timeout"),
    (requests.ReadTimeout("SECRET URL token"), "unclear", "read_timeout"),
    (requests.Timeout("SECRET URL token"), "unclear", "request_timeout"),
    (requests.ConnectionError("SECRET URL token"), "unclear", "connection_error"),
    (requests.RequestException("SECRET URL token"), "unclear", "request_error"),
])
def test_transport_errors_have_safe_delivery_classification(offline_environment, payload, caplog, exception, status, error_code):
    offline_environment.side_effect = exception
    result = transport().send_event(payload)
    assert result == {"status": status, "message_id": None, "error_code": error_code, "retry_after": None}
    offline_environment.assert_called_once()
    assert "SECRET" not in repr(result) + caplog.text
    assert "transport-test-token" not in repr(result) + caplog.text


@pytest.mark.parametrize("status,error_code", [(400, "telegram_bad_request"), (401, "telegram_unauthorized"), (403, "telegram_forbidden"), (404, "telegram_http_error")])
def test_client_rejections_are_failed(offline_environment, payload, status, error_code):
    allow_http(offline_environment, response(status, {"ok": False, "error_code": status, "description": "SECRET"}))
    assert transport().send_event(payload) == {"status": "failed", "message_id": None, "error_code": error_code, "retry_after": None}


@pytest.mark.parametrize("status", [500, 502, 503])
def test_server_failure_is_unclear(offline_environment, payload, status):
    allow_http(offline_environment, response(status))
    assert transport().send_event(payload) == {"status": "unclear", "message_id": None, "error_code": "telegram_server_error", "retry_after": None}


@pytest.mark.parametrize("body,error_code", [(None, "invalid_response"), ([], "invalid_response"), ({}, "invalid_response"), ({"ok": True}, "message_id_missing"), ({"ok": False, "description": "SECRET"}, "telegram_rejected")])
def test_ambiguous_or_rejected_api_body(offline_environment, payload, body, error_code):
    result = response()
    result.json.return_value = body
    allow_http(offline_environment, result)
    expected_status = "failed" if error_code == "telegram_rejected" else "unclear"
    assert transport().send_event(payload) == {"status": expected_status, "message_id": None, "error_code": error_code, "retry_after": None}


def test_invalid_json_is_unclear(offline_environment, payload):
    result = response()
    result.json.side_effect = ValueError("SECRET response body")
    allow_http(offline_environment, result)
    assert transport().send_event(payload) == {"status": "unclear", "message_id": None, "error_code": "invalid_response", "retry_after": None}


@pytest.mark.parametrize("event", ["paid", "delivered", "unknown"])
def test_disabled_event_never_attempts_http(monkeypatch, offline_environment, payload, event):
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_PAID", "0")
    monkeypatch.setenv("TELEGRAM_NOTIFY_NETFLIX_DELIVERED", "0")
    assert transport().send_event({**payload, "event_type": event}) == {"status": "disabled", "message_id": None, "error_code": "event_disabled", "retry_after": None}
    offline_environment.assert_not_called()


def test_global_disable_never_attempts_http(monkeypatch, offline_environment, payload):
    monkeypatch.setenv("TELEGRAM_NOTIFICATIONS_ENABLED", "0")
    assert transport().send_event(payload)["status"] == "disabled"
    offline_environment.assert_not_called()


def test_missing_configuration_is_retryable_without_http(monkeypatch, offline_environment, payload):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert transport().send_event(payload) == {"status": "retry", "message_id": None, "error_code": "configuration_missing", "retry_after": None}
    offline_environment.assert_not_called()


def test_flask_testing_blocks_delivery_without_opt_in(offline_environment, payload):
    app = Flask("telegram-transport-tests")
    app.config["TESTING"] = True
    with app.app_context():
        assert transport().can_deliver() is False
        assert transport().send_event(payload) == {"status": "disabled", "message_id": None, "error_code": "test_mode", "retry_after": None}
    offline_environment.assert_not_called()


def test_flask_testing_can_explicitly_allow_mocked_delivery(monkeypatch, offline_environment, payload):
    app = Flask("telegram-transport-opt-in-tests")
    app.config["TESTING"] = True
    monkeypatch.setenv("TELEGRAM_ALLOW_TEST_DELIVERY", "1")
    allow_http(offline_environment, response())
    with app.app_context():
        assert transport().can_deliver() is True
        assert transport().send_event(payload)["status"] == "sent"
    offline_environment.assert_called_once()
