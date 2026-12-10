"""Durable frame Telegram delivery, independent from request transactions."""

import json
import threading

from .. import db
from ..notifications import _is_truthy_env
from . import notifications


class FrameNotificationWorker:
    def __init__(self, app=None):
        self.app = app
        self._stop = threading.Event()
        self._thread = None
        self._lifecycle_lock = threading.Lock()

    def start(self):
        with self._lifecycle_lock:
            if self._thread and self._thread.is_alive():
                return
            if self.app is not None and self.app.config.get("TESTING"):
                return
            if not _is_truthy_env("FRAME_NOTIFICATION_WORKER_ENABLED"):
                return
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="frame-telegram-worker", daemon=True)
            self._thread.start()

    def stop(self):
        with self._lifecycle_lock:
            self._stop.set()
            thread = self._thread
            if thread and thread is not threading.current_thread():
                thread.join(timeout=10)

    def _run(self):
        try:
            while not self._stop.is_set():
                try:
                    worked = self.process_once()
                except Exception:
                    # Do not print transport exceptions: they may contain bot URLs.
                    if self.app is not None:
                        self.app.logger.warning("Frame notification worker needs review")
                    worked = False
                self._stop.wait(0.25 if worked else 2)
        finally:
            db.close_conn()

    def process_once(self):
        if not _is_truthy_env("FRAME_NOTIFICATION_WORKER_ENABLED"):
            return False
        if self.app is not None:
            with self.app.app_context():
                return self._deliver_once()
        return self._deliver_once()

    run_once = process_once

    def _deliver_once(self):
        if not notifications.can_deliver():
            return False
        event = notifications.claim()
        if event is None:
            return False
        try:
            payload = json.loads(event["payload_json"])
            if not isinstance(payload, dict) or payload.get("request_id") != event["request_id"]:
                raise ValueError("invalid_payload")
        except (TypeError, ValueError):
            result = {"status": "failed", "error_code": "invalid_payload"}
        else:
            try:
                result = notifications.send_event(payload)
            except Exception:
                result = {"status": "unclear", "error_code": "unexpected_sender_error"}
        notifications.finish(event["id"], event["lease_token"], result)
        return True
