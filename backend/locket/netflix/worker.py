"""Durable, serialized fulfillment for paid Netflix orders."""

import os
import threading
import time

from . import client as provider
from . import service, storage


class NetflixWorker:
    def __init__(self, app=None):
        self.app = app
        self._stop = threading.Event()
        self._thread = None
        self.client = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        if not service.flag("NETFLIX_WORKER_ENABLED"):
            return
        self._thread = threading.Thread(target=self._run, name="netflix-provider-worker", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _run(self):
        while not self._stop.is_set():
            try:
                storage.expire_pending_payments()
                storage.recover_paid_payments()
                if service.is_ready(require_worker=True):
                    self.run_once()
            except Exception:
                if self.app:
                    self.app.logger.exception("Netflix worker iteration failed")
            self._stop.wait(float(os.getenv("NETFLIX_WORKER_POLL_SECONDS", "2")))

    def run_once(self):
        job = storage.claim_job(int(os.getenv("NETFLIX_LEASE_SECONDS", "120")))
        if not job:
            return False
        try:
            max_attempts = max(1, min(int(os.getenv("NETFLIX_MAX_ATTEMPTS", "5")), 100))
            # An expired lease can be reclaimed after a crash, even when all
            # purchase attempts were already sent. Do not send one more buy.
            if job["attempt_count"] > max_attempts:
                storage.fail_job(job, "attempt_limit_reached",
                    "Đã vượt số lần thử tự động; đơn cần đối soát.", disposition="reconcile")
                return True
            if self.client is None:
                self.client = provider.NetflixClient()
            # Product comes from the immutable order snapshot, never the mutable
            # catalog or the supplier response being validated.
            options = {"product_type": "locket"} if job.get("product_type") == "locket" else {}
            try:
                result = self.client.buy(job["plan_code"], job["request_id"], **options)
            except provider.ProviderError as exc:
                result = None
                if exc.unclear:
                    try:
                        result = self.client.get_order(job["request_id"], job["plan_code"], **options)
                    except provider.ProviderError:
                        storage.fail_job(job, "awaiting_reconciliation", "Chưa xác minh được kết quả từ nhà cung cấp.", disposition="reconcile")
                        return True
                if result is None:
                    self._handle_error(job, exc)
                    return True
            ciphertext = service.encrypt_key(result["keys"][0])
            storage.complete_job(job["id"], job["lease_token"], result, ciphertext)
            return True
        except provider.ProviderError as exc:
            self._handle_error(job, exc)
            return True
        except Exception as exc:
            # The purchase may already have succeeded upstream. Keep the
            # reservation and require reconciliation instead of buying again.
            if self.app:
                self.app.logger.warning("Netflix fulfillment failed (%s)", type(exc).__name__)
            storage.fail_job(job, "unexpected_error",
                "Chưa xác minh được kết quả giao key; đơn cần đối soát.", disposition="reconcile")
            return True

    def _handle_error(self, job, exc):
        code = exc.code
        max_attempts = max(1, min(int(os.getenv("NETFLIX_MAX_ATTEMPTS", "5")), 100))
        if code == "OUT_OF_STOCK":
            storage.mark_out_of_stock(job["plan_code"])
            storage.fail_job(job, code, "Nhà cung cấp đã hết key gói này.", disposition="refund")
        elif code == "RATE_LIMIT_EXCEEDED":
            if job["attempt_count"] >= max_attempts:
                storage.fail_job(job, code, "Đã vượt số lần thử tự động; đơn cần đối soát.", disposition="reconcile")
            else:
                storage.fail_job(job, code, "Nhà cung cấp đang giới hạn yêu cầu.", delay=max(5, exc.retry_after or 15))
        elif exc.http_status in (401, 403) or exc.http_status == 503 or code in ("INVALID_API_KEY", "INVALID_API_SECRET", "NOT_PARTNER", "SERVICE_DISABLED"):
            safe_code = code if code in ("INVALID_API_KEY", "INVALID_API_SECRET", "NOT_PARTNER", "SERVICE_DISABLED") else ("PROVIDER_SERVICE_DISABLED" if exc.http_status == 503 else "PROVIDER_AUTH_ERROR")
            storage.set_provider_paused(True, safe_code)
            storage.fail_job(job, safe_code, "Nguồn cung cấp đang tạm dừng để kiểm tra.", disposition="reconcile")
        elif exc.http_status == 402 or code == "INSUFFICIENT_BALANCE":
            safe_code = code if code == "INSUFFICIENT_BALANCE" else "PROVIDER_INSUFFICIENT_BALANCE"
            storage.set_provider_paused(True, safe_code)
            storage.fail_job(job, safe_code, "Ví nhà cung cấp không đủ số dư.", delay=300)
        elif code in ("INVALID_PLAN", "INVALID_QUANTITY", "REQUEST_ID_CONFLICT", "provider_order_mismatch", "provider_product_mismatch"):
            storage.fail_job(job, code, "Đơn cần được quản trị viên đối soát.", disposition="reconcile")
        elif (exc.http_status and 500 <= exc.http_status <= 599) or code in ("timeout", "network_error"):
            if job["attempt_count"] >= max_attempts:
                storage.fail_job(job, code, "Đã vượt số lần thử tự động; đơn cần đối soát.", disposition="reconcile")
            else:
                delay = min(30 * (2 ** max(0, job["attempt_count"] - 1)), 900)
                storage.fail_job(job, code, "Nhà cung cấp chưa xác nhận được kết quả; hệ thống sẽ kiểm tra lại.", delay=delay)
        else:
            storage.fail_job(job, code, "Không thể giao key tự động; đơn đang chờ đối soát.", disposition="reconcile")
