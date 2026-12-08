"""Retire old automatic LunaKey products without losing order snapshots.

Run from backend: python retire_lunakey.py [--database path] [--apply].
Dry-run is read-only. Apply refuses unsettled jobs/orders, deletes unreferenced
old products and archives referenced ones. Manual/legacy products are untouched.
This utility never starts the app, makes network calls or changes credentials.
"""

import argparse
import json
import os
from pathlib import Path
import sqlite3
import time


def _report(conn):
    ids = [row[0] for row in conn.execute(
        "SELECT id FROM plans WHERE activation_provider='lunakey' ORDER BY id")]
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    references = []
    # Include historical references even on older schemas without an FK clause.
    for table in ("activation_orders", "payment_orders", "queue_requests", "download_tickets", "coupon_plan_rules"):
        if table in tables and "plan_id" in {row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')}:
            references.append(table)
    archived, deletable = [], []
    for plan_id in ids:
        linked = any(conn.execute(f'SELECT 1 FROM "{table}" WHERE plan_id=? LIMIT 1', (plan_id,)).fetchone()
                     for table in references)
        (archived if linked else deletable).append(plan_id)
    blocking_orders = [row[0] for row in conn.execute("""SELECT o.id FROM activation_orders o
        LEFT JOIN payment_orders p ON p.id=o.payment_order_id
        WHERE o.activation_provider_snapshot='lunakey'
          AND (o.status IN ('paid','awaiting_queue','queued','processing')
            OR (o.status='awaiting_payment' AND (p.id IS NULL OR p.status NOT IN ('expired','cancelled','rejected'))))
        ORDER BY o.id""")]
    blocking_jobs = [row[0] for row in conn.execute("""SELECT j.id FROM provider_jobs j
        JOIN activation_orders o ON o.id=j.order_id
        WHERE o.activation_provider_snapshot='lunakey'
          AND j.status IN ('pending','leased','awaiting_reconciliation') ORDER BY j.id""")]
    return {"deletable_ids": deletable, "archived_ids": archived,
            "blocking_order_ids": blocking_orders, "blocking_job_ids": blocking_jobs,
            "applied": False}


def retire(conn, *, apply=False):
    """Preview or atomically retire exactly the old automatic provider's plans."""
    if not apply:
        return _report(conn)
    conn.execute("BEGIN IMMEDIATE")
    try:
        report = _report(conn)
        if report["blocking_order_ids"] or report["blocking_job_ids"]:
            conn.rollback()
            return report
        for plan_id in report["archived_ids"]:
            conn.execute("UPDATE plans SET is_active=0,updated_at=? WHERE id=? AND activation_provider='lunakey'",
                         (time.time(), plan_id))
        for plan_id in report["deletable_ids"]:
            conn.execute("DELETE FROM plans WHERE id=? AND activation_provider='lunakey'", (plan_id,))
        conn.commit()
        report["applied"] = True
        return report
    except Exception:
        conn.rollback()
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", help="Existing SQLite path (default: LOCKET_DB or backend/.env)")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.database:
        path = Path(args.database)
    else:
        from dotenv import dotenv_values
        values = dotenv_values(Path(__file__).with_name(".env"))
        path = Path(os.getenv("LOCKET_DB") or values.get("LOCKET_DB") or "locket.db")
    # mode=rw/ro must never silently create a new empty production database.
    conn = sqlite3.connect(path.resolve().as_uri() + ("?mode=rw" if args.apply else "?mode=ro"), uri=True)
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        report = retire(conn, apply=args.apply)
        print(json.dumps(report))
        return 2 if args.apply and not report["applied"] else 0
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
