"""Archive Photobooth and standalone Spotify sale plans; never create Pro plans.

From backend: python retire_replaced_modules.py [--database path] [--apply].
Dry-run is read-only. Existing orders, coupons and payment state are untouched.
No app imports, schema initialization, workers, credentials or network calls.
"""

import argparse
import json
import os
from pathlib import Path
import sqlite3
import time


def _plan_ids(conn):
    return [row[0] for row in conn.execute("""SELECT id FROM plans WHERE is_active=1
        AND (activation_provider='manual_locket' OR service_type='spotify') ORDER BY id""")]


def retire(conn, *, apply=False):
    if not apply:
        return {'plan_ids': _plan_ids(conn), 'applied': False}
    conn.execute('BEGIN IMMEDIATE')
    try:
        ids = _plan_ids(conn)
        conn.execute("""UPDATE plans SET is_active=0,updated_at=? WHERE is_active=1
            AND (activation_provider='manual_locket' OR service_type='spotify')""", (time.time(),))
        conn.commit()
        return {'plan_ids': ids, 'applied': True}
    except Exception:
        conn.rollback()
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if args.database:
        path = Path(args.database)
    else:
        from dotenv import dotenv_values
        config = dotenv_values(Path(__file__).with_name('.env'))
        path = Path(os.getenv('LOCKET_DB') or config.get('LOCKET_DB') or 'locket.db')
    conn = sqlite3.connect(path.resolve().as_uri() + ('?mode=rw' if args.apply else '?mode=ro'),
                           uri=True, isolation_level=None)
    conn.execute('PRAGMA foreign_keys=ON')
    try:
        print(json.dumps(retire(conn, apply=args.apply)))
    finally:
        conn.close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
