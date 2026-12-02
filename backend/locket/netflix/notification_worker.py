"""Independent Telegram sender; delivery failures never run in checkout transactions."""

import json
import os
import threading

from .. import db
from . import notification_outbox, telegram


def _setting(name, default, minimum, maximum):
    try:
        value = int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        value = default
    return max(minimum, min(value, maximum))


class NetflixNotificationWorker:
    def __init__(self, app=None):
        self.app = app
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        if os.getenv("NETFLIX_TELEGRAM_WORKER_ENABLED", "1").strip().lower() not in ("1", "true", "yes", "on"):
            return
        if self.app is not None:
            with self.app.app_context():
                ready = telegram.can_deliver()
        else:
            ready = telegram.can_deliver()
        if not ready:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="netflix-telegram-worker", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _run(self):
        try:
            while not self._stop.is_set():
                try:
                    worked = self.run_once()
                except Exception as exc:
                    if self.app is not None:
                        self.app.logger.warning("Netflix Telegram worker failed (%s)", type(exc).__name__)
                    worked = False
                self._stop.wait(0.1 if worked else _setting("NETFLIX_TELEGRAM_POLL_SECONDS", 2, 1, 60))
        finally:
            db.close_conn()

    def run_once(self):
        if self.app is not None:
            with self.app.app_context():
                return self._deliver_once()
        return self._deliver_once()

    def _deliver_once(self):
        if not telegram.can_deliver():
            return False
        max_attempts = _setting("NETFLIX_TELEGRAM_MAX_ATTEMPTS", 5, 1, 100)
        event = notification_outbox.claim(
            lease_seconds=_setting("NETFLIX_TELEGRAM_LEASE_SECONDS", 30, 15, 300),
            max_attempts=max_attempts,
        )
        if event is None:
            return False
        try:
            payload = json.loads(event["payload_json"])
            if not isinstance(payload, dict) or payload.get("event_type") != event["event_type"]:
                raise ValueError("invalid_payload")
        except (TypeError, ValueError):
            result = {"status": "failed", "error_code": "invalid_payload"}
        else:
            try:
                result = telegram.send_event(payload)
            except Exception:
                # An exception after POST may hide an accepted message. Never blind-retry.
                result = {"status": "unclear", "error_code": "unexpected_sender_error"}
        notification_outbox.finish(event["id"], event["lease_token"], result, max_attempts=max_attempts)
        if self.app is not None and isinstance(result, dict) and result.get("status") in ("unclear", "failed"):
            self.app.logger.warning("Netflix Telegram event %s needs review", event["id"])
        return True
