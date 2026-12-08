"""Replacing sale modules must never seed plans or rewrite historical data."""

import importlib.util
from pathlib import Path
import sqlite3


def load_retirement():
    spec = importlib.util.spec_from_file_location('retire_replaced_modules',
        Path(__file__).resolve().parents[1] / 'retire_replaced_modules.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def database():
    conn = sqlite3.connect(':memory:', isolation_level=None)
    conn.executescript('''
        CREATE TABLE plans(id INTEGER PRIMARY KEY,name TEXT,activation_provider TEXT,
            service_type TEXT,is_active INTEGER,price_vnd INTEGER,updated_at REAL);
        CREATE TABLE activation_orders(id INTEGER PRIMARY KEY,plan_id INTEGER,status TEXT,plan_name_snapshot TEXT);
        CREATE TABLE coupon_plan_rules(coupon_id INTEGER,plan_id INTEGER);
        INSERT INTO plans VALUES(1,'Old Photobooth','manual_locket','locket',1,5000,0);
        INSERT INTO plans VALUES(2,'Old Spotify','legacy_locket','spotify',1,9000,0);
        INSERT INTO plans VALUES(3,'Existing legacy','legacy_locket','locket',1,10000,0);
        INSERT INTO activation_orders VALUES(1,1,'paid','Old Photobooth');
        INSERT INTO activation_orders VALUES(2,2,'processing','Old Spotify');
        INSERT INTO coupon_plan_rules VALUES(1,1);
    ''')
    return conn


def test_dry_run_leaves_everything_unchanged():
    module = load_retirement()
    conn = database()
    before = list(conn.iterdump())
    report = module.retire(conn)
    assert report['plan_ids'] == [1, 2]
    assert report['applied'] is False
    assert list(conn.iterdump()) == before


def test_apply_archives_only_replaced_modules_without_new_plans_or_lost_history():
    module = load_retirement()
    conn = database()
    orders = conn.execute('SELECT * FROM activation_orders').fetchall()
    rules = conn.execute('SELECT * FROM coupon_plan_rules').fetchall()
    assert module.retire(conn, apply=True)['applied'] is True
    assert conn.execute('SELECT id,is_active,price_vnd FROM plans ORDER BY id').fetchall() == [
        (1, 0, 5000), (2, 0, 9000), (3, 1, 10000)]
    assert conn.execute('SELECT * FROM activation_orders').fetchall() == orders
    assert conn.execute('SELECT * FROM coupon_plan_rules').fetchall() == rules
    assert conn.execute("SELECT COUNT(*) FROM plans WHERE activation_provider='manual_locket_pro'").fetchone()[0] == 0
    assert module.retire(conn, apply=True)['plan_ids'] == []


def test_operator_created_pro_plan_is_not_changed():
    module = load_retirement()
    conn = database()
    conn.execute("INSERT INTO plans VALUES(4,'Operator plan','manual_locket_pro','locket',1,42000,0)")
    original = conn.execute('SELECT * FROM plans WHERE id=4').fetchone()
    module.retire(conn, apply=True)
    assert conn.execute('SELECT * FROM plans WHERE id=4').fetchone() == original
