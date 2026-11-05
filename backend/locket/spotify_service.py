"""Spotify identity validation and durable, payment-based completion deadlines."""
import re
import threading
import time
from urllib.parse import urlparse, unquote

from . import db

COMPLETION_SECONDS = 3600


def normalize_account(value):
    if not isinstance(value, str):
        raise ValueError('Link hồ sơ hoặc UID Spotify không hợp lệ.')
    raw = value.strip()
    if raw.startswith('spotify:user:'):
        raw = raw[len('spotify:user:'):]
    elif '://' in raw:
        parsed = urlparse(raw)
        parts = parsed.path.strip('/').split('/')
        if (parsed.scheme != 'https' or parsed.hostname != 'open.spotify.com'
                or parsed.username or parsed.password or parsed.port
                or len(parts) != 2 or parts[0] != 'user'):
            raise ValueError('Vui lòng dùng link hồ sơ https://open.spotify.com/user/UID.')
        raw = unquote(parts[1])
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,128}', raw):
        raise ValueError('Link hồ sơ hoặc UID Spotify không hợp lệ.')
    return raw


def stamp_order(conn, order_id, plan, paid_at=None, spotify_uid=None):
    """Called inside each order-creation transaction: never infer service later."""
    service = plan.get('service_type', 'locket')
    conn.execute('UPDATE activation_orders SET service_type_snapshot=? WHERE id=?', (service, order_id))
    if service == 'spotify':
        conn.execute("UPDATE activation_orders SET spotify_uid=?,locket_username='' WHERE id=?", (spotify_uid, order_id))
    if service == 'spotify' and paid_at is not None:
        start_paid_order(conn, order_id, paid_at)


def start_paid_order(conn, order_id, paid_at):
    conn.execute("""UPDATE activation_orders
        SET status='processing', paid_at=COALESCE(paid_at, ?),
            auto_complete_at=COALESCE(auto_complete_at, ?), updated_at=?
        WHERE id=? AND service_type_snapshot='spotify'
          AND fulfillment_mode_snapshot='manual_contact' AND status IN ('paid', 'processing')""",
        (paid_at, paid_at + COMPLETION_SECONDS, paid_at, order_id))


def complete_due_orders(now=None):
    now = time.time() if now is None else now
    # One conditional SQL update is atomic across concurrent sweep/admin workers.
    # Terminal states and unpaid orders are deliberately excluded.
    result = db.get_conn().execute("""UPDATE activation_orders
        SET status='completed', completion_source='automatic', handled_at=?, updated_at=?
        WHERE service_type_snapshot='spotify' AND fulfillment_mode_snapshot='manual_contact'
          AND status IN ('paid', 'processing') AND paid_at IS NOT NULL
          AND auto_complete_at IS NOT NULL AND auto_complete_at <= ?""", (now, now, now))
    return result.rowcount


class SpotifyCompletionWorker:
    def __init__(self, app):
        self.app = app
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._run, name='spotify-completion', daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)

    def _run(self):
        while not self._stop.is_set():
            try:
                with self.app.app_context():
                    complete_due_orders()
            except Exception:
                self.app.logger.exception('Spotify completion sweep failed')
            self._stop.wait(5)
