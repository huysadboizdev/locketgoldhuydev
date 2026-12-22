"""Flask app factory.

The app is composed in `create_app()`:

1. Load .env, build Flask config, ProxyFix when behind HTTPS.
2. Initialize the SQLite schema (idempotent; runs JSON→DB migrations on first
   call).
3. Build the AccountRotator. If the DB has zero accounts and EMAIL/PASSWORD
   env vars are unset, the rotator boots empty — public endpoints will return
   503 until an account is added through the admin panel, but admin login
   still works.
4. Build the QueueManager. It spawns one daemon worker thread per rotator
   slot at construction time; subsequent admin add/remove calls hot-mutate
   the pool via `add_worker(slot_id)` / `remove_worker(slot_id)`.
5. Register the public + admin blueprints.

Singletons (rotator, queue_manager) are attached to the Flask `app` object
so request handlers can reach them via `current_app.rotator` /
`current_app.queue_manager`. Worker threads receive their reference at
construction time (`QueueManager(rotator, app=app)`).
"""

from . import env  # Load environment variables early before other modules evaluate
from flask import Flask, request

from . import config, db
from .admin import bp as admin_bp
from .admin_api import admin_api_bp
from .admin_provision import provision_admin_user
from .public import bp as public_bp
from .user_auth import auth_bp
from .reviews import reviews_bp
from .creators import creators_bp
from .sepay_webhook import sepay_webhook_bp
from .queue_manager import QueueManager
from .provider_worker import ProviderWorker
from .rotator import AccountRotator


def create_app():
    env.init_env()

    app = Flask(__name__, instance_relative_config=False)
    config.configure(app)
    db.init()
    provision_admin_user(app)

    try:
        app.rotator = AccountRotator()
    except Exception as e:
        # Rotator now boots with 0 accounts gracefully, so this only fires on
        # truly unexpected init errors (e.g. corrupted DB). Keep the app alive
        # so admin can still log in and see logs.
        print(f"Error initializing AccountRotator: {e}")
        app.rotator = None

    app.queue_manager = QueueManager(app.rotator, app=app)

    # LunaKey provider worker: independent of the Locket account rotator. It
    # only performs network I/O when it claims a durable provider job, so tests
    # and fresh installs stay offline. Disable explicitly with
    # LUNAKEY_WORKER_ENABLED=0.
    app.provider_worker = ProviderWorker(app=app)
    app.provider_worker.start()

    # Teardown SQLite connection per thread context
    @app.teardown_appcontext
    def shutdown_session(exception=None):
        db.close_conn()

    # Uniform JSON error handler for HTTP 413 Request Entity Too Large
    @app.errorhandler(413)
    def handle_request_too_large(e):
        from flask import jsonify
        return jsonify({
            "success": False,
            "error": "request_too_large",
            "msg": "Dung lượng yêu cầu vượt quá giới hạn cho phép (tối đa 26MB).",
        }), 413

    app.register_blueprint(public_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(admin_api_bp)
    app.register_blueprint(auth_bp)
    from .referral_routes import bp as referral_bp
    app.register_blueprint(referral_bp)
    app.register_blueprint(reviews_bp)
    app.register_blueprint(creators_bp)
    app.register_blueprint(sepay_webhook_bp)
    from .checkout_review import bp as checkout_review_bp
    app.register_blueprint(checkout_review_bp)
    from .order_activity_routes import ACTIVITY_PATHS, bp as order_activity_bp
    app.register_blueprint(order_activity_bp)
    from .spotify import bp as spotify_bp
    app.register_blueprint(spotify_bp)
    from .netflix import bp as netflix_bp
    app.register_blueprint(netflix_bp)
    from .frames import bp as frames_bp
    app.register_blueprint(frames_bp)
    from .frames.bootstrap import seed_default_catalog
    seed_default_catalog(db.get_conn())

    from .spotify_service import SpotifyCompletionWorker, complete_due_orders
    import os
    # Request reconciliation also makes deadlines visible immediately after restart.
    @app.before_request
    def reconcile_spotify_orders():
        # Exempt activity paths even when a wrong method prevents route matching.
        if request.path in ACTIVITY_PATHS:
            return None
        complete_due_orders()

    app.spotify_completion_worker = SpotifyCompletionWorker(app)
    if os.getenv("SPOTIFY_COMPLETION_WORKER_ENABLED", "1") == "1":
        app.spotify_completion_worker.start()

    from .netflix.worker import NetflixWorker
    app.netflix_worker = NetflixWorker(app=app)
    app.netflix_worker.start()

    from .netflix.notification_worker import NetflixNotificationWorker
    app.netflix_notification_worker = NetflixNotificationWorker(app=app)
    app.netflix_notification_worker.start()
    from .frames.notification_worker import FrameNotificationWorker
    app.frame_notification_worker = FrameNotificationWorker(app=app)
    app.frame_notification_worker.start()

    return app

