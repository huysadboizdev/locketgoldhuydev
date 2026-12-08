"""HTTPS client for the separate LunaKey Netflix catalog API."""

import json
import os
import threading
import time

import requests
from .catalog import NETFLIX_PLANS, valid_plan_code


ORIGIN = "https://lunakey.net"
PROVIDER_ERROR_CODES = {
    "INVALID_API_KEY", "INVALID_API_SECRET", "NOT_PARTNER", "INSUFFICIENT_BALANCE",
    "OUT_OF_STOCK", "REQUEST_ID_CONFLICT", "INVALID_PLAN", "INVALID_QUANTITY",
    "RATE_LIMIT_EXCEEDED", "SERVICE_DISABLED", "SERVER_ERROR", "NOT_FOUND", "ORDER_NOT_FOUND",
}
_rate_lock = threading.Lock()
_next_request_at = 0.0


class ProviderError(Exception):
    def __init__(self, code, *, http_status=None, retry_after=None, unclear=False):
        super().__init__(code)
        self.code = code
        self.http_status = http_status
        self.retry_after = retry_after
        self.unclear = unclear


def credentials_configured():
    return bool((os.getenv("LUNAKEY_NETFLIX_API_KEY") or "").strip() and
                (os.getenv("LUNAKEY_NETFLIX_API_SECRET") or "").strip())


def _pace():
    global _next_request_at
    with _rate_lock:
        wait = _next_request_at - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _next_request_at = time.monotonic() + 1.1


class NetflixClient:
    def __init__(self, *, transport=None, timeout=None):
        self.transport = transport or requests.Session()
        self.timeout = timeout or (3.05, 20)
        self.api_key = (os.getenv("LUNAKEY_NETFLIX_API_KEY") or "").strip()
        self.api_secret = (os.getenv("LUNAKEY_NETFLIX_API_SECRET") or "").strip()
        if not self.api_key or not self.api_secret:
            raise ProviderError("credentials_missing")

    def _request(self, method, path, *, payload=None):
        _pace()
        headers = {"X-API-Key": self.api_key, "X-API-Secret": self.api_secret,
                   "Accept": "application/json"}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        try:
            response = self.transport.request(method, ORIGIN + path, json=payload,
                headers=headers, timeout=self.timeout, allow_redirects=False, verify=True)
        except requests.Timeout as exc:
            raise ProviderError("timeout", unclear=True) from exc
        except requests.RequestException as exc:
            raise ProviderError("network_error", unclear=(method == "POST")) from exc
        if 300 <= response.status_code < 400:
            raise ProviderError("redirect_rejected", http_status=response.status_code, unclear=(method == "POST"))
        try:
            data = response.json()
        except (ValueError, json.JSONDecodeError) as exc:
            raise ProviderError("invalid_provider_response", http_status=response.status_code,
                                unclear=(method == "POST" or response.status_code >= 500)) from exc
        if not isinstance(data, dict):
            raise ProviderError("invalid_provider_response", http_status=response.status_code,
                                unclear=(method == "POST" or response.status_code >= 500))
        if response.status_code >= 400 or data.get("success") is False:
            raw_code = str(data.get("error_code") or "")
            code = raw_code if raw_code in PROVIDER_ERROR_CODES else "PROVIDER_ERROR"
            retry_after = None
            try:
                retry_after = int(response.headers.get("Retry-After", ""))
            except (TypeError, ValueError):
                pass
            raise ProviderError(code, http_status=response.status_code, retry_after=retry_after,
                                unclear=response.status_code >= 500 or method == "POST" and response.status_code >= 500)
        return data

    @staticmethod
    def _response_data(response, error_code, *, unclear=False):
        data = response.get("data")
        if data is None:
            return {}
        if not isinstance(data, dict):
            raise ProviderError(error_code, unclear=unclear)
        return data

    def products(self):
        data = self._request("GET", "/api/netflix/products")
        products = self._response_data(data, "invalid_products_response").get("products")
        if not isinstance(products, list):
            raise ProviderError("invalid_products_response")
        return products

    def balance(self):
        return self._request("GET", "/api/netflix/balance")

    def buy(self, plan_code, request_id, *, product_type="netflix"):
        data = self._request("POST", "/api/netflix/buy", payload={
            "plan": plan_code, "quantity": 1, "request_id": request_id,
        })
        order = self._response_data(data, "invalid_buy_response", unclear=True).get("order")
        if not isinstance(order, dict):
            raise ProviderError("invalid_buy_response", unclear=True)
        return self._validate_order(order, plan_code, request_id, product_type=product_type)

    def get_order(self, request_id, plan_code, *, product_type="netflix"):
        from urllib.parse import quote
        try:
            data = self._request("GET", "/api/netflix/order?request_id=" + quote(request_id, safe=""))
        except ProviderError as exc:
            if exc.http_status == 404 or exc.code in ("NOT_FOUND", "ORDER_NOT_FOUND"):
                return None
            raise
        order = self._response_data(data, "invalid_order_response", unclear=True).get("order")
        if order is None:
            return None
        if not isinstance(order, dict):
            raise ProviderError("invalid_order_response", unclear=True)
        return self._validate_order(order, plan_code, request_id, product_type=product_type)

    @staticmethod
    def _validate_order(order, plan_code, request_id, *, product_type="netflix"):
        if (not valid_plan_code(plan_code) or product_type not in ("netflix", "locket") or
                (product_type == "netflix" and plan_code not in NETFLIX_PLANS) or
                (product_type == "locket" and plan_code in NETFLIX_PLANS)):
            raise ProviderError("invalid_plan")
        keys = order.get("keys")
        if (order.get("plan") != plan_code or order.get("request_id") != request_id or
                order.get("quantity") != 1 or not isinstance(keys, list) or len(keys) != 1 or
                not isinstance(keys[0], str) or not keys[0].strip()):
            raise ProviderError("provider_order_mismatch", unclear=True)
        if order.get("product") != product_type:
            raise ProviderError("provider_product_mismatch", unclear=True)
        return {"order_id": order.get("order_id"), "trans_id": order.get("trans_id"),
                "keys": [keys[0].strip()]}
