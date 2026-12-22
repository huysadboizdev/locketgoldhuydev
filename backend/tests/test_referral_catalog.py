"""Real catalog rewards use the existing durable key queue, entirely offline."""
import time
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch

import pytest
from netflix_test_support import shop
from test_referrals import configure as legacy, accrue, buyer, order


@pytest.mark.parametrize('count', [11, 12, 13, 24, 25])
def test_modern_points_do_not_automatically_close_rounds(shop, count):
    ref = catalog(shop)
    accrue(shop, ref, count)
    state = ref.dashboard(shop.user_id)
    assert (state['points'], state['progress'], state['completed_cycles']) == (count, count, 0)
    assert state['can_redeem'] == (count >= 12)
    assert ref.history(shop.user_id, 'cycles')['items'] == []


@pytest.mark.parametrize('months,code', [(1,'gold-30'), (3,'gold-90'), (6,'gold-180'), (12,'gold-365')])
def test_every_gift_consumes_all_points_only_with_successful_key_persistence(shop, months, code):
    ref = credited(shop)
    first = redeem(shop, ref, months, code)
    state = ref.dashboard(shop.user_id)
    assert (state['points'], state['progress'], state['reserved_points'], state['completed_cycles']) == (12,12,12,0)
    assert first['points_spent'] == 0
    # Further purchases before the success transaction belong to this round.
    order(shop, buyer(shop, ref, 99))
    job = shop.storage.claim_job()
    shop.storage.complete_job(job['id'], job['lease_token'], {}, 'encrypted-key')
    state = ref.dashboard(shop.user_id)
    assert (state['points'], state['progress'], state['used_points'], state['completed_cycles']) == (0,0,13,1)
    history = ref.history(shop.user_id, 'redemptions')['items'][0]
    assert (history['points_spent'], history['months']) == (13, months)
    order(shop, buyer(shop, ref, 100))
    assert ref.dashboard(shop.user_id)['points'] == 1
    # A previously counted buyer can never replenish the next round.
    uid = shop.db.get_conn().execute('SELECT user_id FROM referral_qualifications ORDER BY id LIMIT 1').fetchone()[0]
    order(shop, uid)
    assert ref.dashboard(shop.user_id)['points'] == 1


def test_existing_automatic_cycle_history_does_not_regrant_spent_points(shop):
    ref = legacy(shop)
    accrue(shop, ref, 25)
    old = ref.redeem(shop.user_id, 'recipient', 'old-cycle-gift', months=3)
    ref.transition(old['id'], 'start', 'Old processing', shop.admin_id)
    ref.transition(old['id'], 'complete', 'Old fulfilled', shop.admin_id)
    conn = shop.db.get_conn()
    # Reproduce an automatic-cycle modern gift from the previous implementation.
    conn.execute("UPDATE referral_redemptions SET reward_source='locket_gold',points_spent=NULL WHERE id=?", (old['id'],))
    ref = catalog(shop)
    assert ref.dashboard(shop.user_id)['points'] == 0
    assert ref.dashboard(shop.user_id)['used_points'] == 25
    assert ref.dashboard(shop.user_id)['completed_cycles'] == 1
    ref.migrate(conn)
    assert ref.dashboard(shop.user_id)['points'] == 0


def test_point_journal_records_earn_reserve_release_and_success_with_explicit_units(shop):
    ref = credited(shop)
    first = redeem(shop, ref)
    ref.transition(first['id'], 'reject', 'Cancelled before call', shop.admin_id)
    second = redeem(shop, ref, key='point-ledger-second')
    job = shop.storage.claim_job()
    shop.storage.complete_job(job['id'], job['lease_token'], {}, 'cipher')
    entries = ref.history(shop.user_id, 'ledger')['items']
    assert entries[0]['kind'] == 'point_spent' and entries[0]['points'] == -12
    assert {'point_earned', 'point_reserved', 'point_released', 'point_spent'} <= {e['kind'] for e in entries}
    assert all(e['unit'] == 'points' and e['months'] == 0 for e in entries)


@pytest.mark.parametrize('resume', ['expired_lease', 'admin_retry'])
def test_uncertain_attempt_never_resends_even_with_sufficient_points(shop, resume):
    ref = credited(shop)
    first = redeem(shop, ref)
    job = shop.storage.claim_job()
    if resume == 'admin_retry':
        shop.storage.fail_job(job, 'uncertain', 'Unknown delivery', disposition='reconcile')
        shop.storage.retry_order(first['key_order_id'])
    else:
        shop.db.get_conn().execute('UPDATE netflix_provider_jobs SET lease_until=0 WHERE id=?', (job['id'],))
    assert shop.storage.claim_job() is None
    assert shop.storage.get_order(first['key_order_id'])['status'] == 'awaiting_reconciliation'
    assert ref.dashboard(shop.user_id)['points'] == 12


@pytest.mark.parametrize('code,safe', [('network_error', False), ('timeout', False),
                                      ('RATE_LIMIT_EXCEEDED', True), ('INSUFFICIENT_BALANCE', True)])
def test_claim_only_retries_definitive_non_delivery_errors(shop, code, safe):
    ref = credited(shop)
    redeem(shop, ref)
    job = shop.storage.claim_job()
    shop.storage.fail_job(job, code, 'Temporary provider outcome', disposition='retry', delay=1)
    shop.db.get_conn().execute('UPDATE netflix_provider_jobs SET next_attempt_at=0 WHERE id=?', (job['id'],))
    assert (shop.storage.claim_job() is not None) == safe
    assert ref.dashboard(shop.user_id)['points'] == 12


@pytest.mark.parametrize('activity', ['unread_point', 'pending_gift', 'completed_gift', 'historical_gift'])
def test_gold_policy_cannot_return_to_legacy_and_regrant_spent_buyers(shop, activity):
    # An existing legacy plan remains configured after migrating forward.
    ref = legacy(shop)
    ref = catalog(shop)
    accrue(shop, ref, 1 if activity == 'unread_point' else 12)
    if activity != 'unread_point':
        first = redeem(shop, ref)
        if activity in ('completed_gift', 'historical_gift'):
            job = shop.storage.claim_job()
            shop.storage.complete_job(job['id'], job['lease_token'], {}, 'cipher')
        if activity == 'historical_gift':
            # Older installed Gold gifts may only have month ledger history.
            shop.db.get_conn().execute("DELETE FROM referral_ledger WHERE unit='points'")
    with pytest.raises(ref.ReferralError, match='reward_source_locked'):
        ref.configure({'reward_source':'legacy_plan'}, shop.admin_id)
    assert ref.config()['reward_source'] == 'locket_gold'


def test_old_cycle_month_bank_cannot_reappear_after_points_were_spent(shop):
    ref = legacy(shop)
    accrue(shop, ref, 12)
    assert ref.dashboard(shop.user_id)['available_months'] == 12
    ref = catalog(shop)
    redeem(shop, ref)
    job = shop.storage.claim_job()
    shop.storage.complete_job(job['id'], job['lease_token'], {}, 'cipher')
    assert ref.dashboard(shop.user_id)['points'] == 0
    with pytest.raises(ref.ReferralError, match='reward_source_locked'):
        ref.configure({'reward_source':'legacy_plan'}, shop.admin_id)
    assert ref.dashboard(shop.user_id)['points'] == 0


def catalog(shop, **changes):
    products = [dict(plan=f'gold-{days}', product='locket', days=days,
                     name=f'Actual Gold {days}', price=5000, stock=5, available=True)
                for days in (30, 90, 180, 365, 47)]
    shop.storage.sync_catalog(products)
    for p in products:
        shop.storage.set_product(p['plan'], display_name=p['name'], retail_price_vnd=10000, is_enabled=True)
    from locket import referrals
    referrals.configure(dict(enabled=True, redemption_enabled=True, reward_source='locket_gold', **changes), shop.admin_id)
    return referrals


def credited(shop):
    ref = catalog(shop)
    accrue(shop, ref, 12)
    return ref


def redeem(shop, ref, months=3, code='gold-90', key='catalog-request'):
    return ref.redeem(shop.user_id, None, key, months=months, plan_code=code)


def test_default_source_displays_exact_local_catalog_including_out_of_stock(shop):
    ref = catalog(shop)
    shop.db.get_conn().execute("UPDATE netflix_products SET provider_stock=0 WHERE plan_code='gold-90'")
    state = ref.dashboard(shop.user_id)
    assert state['reward_source'] == 'locket_gold'
    assert state['reward_plan'] is None
    products = {p['plan_code']: p for p in state['reward_products']}
    assert set(products) == {'gold-30', 'gold-90', 'gold-180', 'gold-365'}
    assert products['gold-365']['months'] == 12
    assert products['gold-90']['stock'] == 0 and not products['gold-90']['available']


def test_fresh_config_defaults_catalog_and_disabled_flags(shop):
    from locket import referrals
    assert referrals.config()['reward_source'] == 'locket_gold'
    assert not referrals.config()['enabled']


@pytest.mark.parametrize('months,code', [(1,'1m'),(1,'gold-47'),(3,'gold-30'),(1,'missing'),(True,'gold-30')])
def test_tampered_catalog_selection_does_not_hold_credit_or_stock(shop, months, code):
    ref = credited(shop)
    with pytest.raises(ref.ReferralError):
        redeem(shop, ref, months, code)
    assert ref.dashboard(shop.user_id)['points'] == 12
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM netflix_provider_jobs').fetchone()[0] == 0


def test_free_redemption_reserves_shared_stock_without_coin_qr_or_paid_notice(shop):
    ref = credited(shop)
    conn = shop.db.get_conn()
    wallet_before = conn.execute('SELECT COUNT(*) FROM wallet_transactions').fetchone()[0]
    result = redeem(shop, ref)
    order = shop.storage.get_order(result['key_order_id'])
    assert result['product_plan_code'] == 'gold-90' and result['reward_source'] == 'locket_gold'
    assert order['funding_source'] == 'referral' and order['referral_redemption_id'] == result['id']
    assert order['amount_vnd'] == order['coin_amount'] == 0 and order['payment_order_id'] is None
    assert order['duration_days_snapshot'] == 90 and order['months_snapshot'] == 3
    assert shop.storage.get_product('gold-90')['provider_stock'] == 4
    assert shop.storage.get_job_for_order(order['id'])['status'] == 'pending'
    assert conn.execute('SELECT COUNT(*) FROM wallet_transactions').fetchone()[0] == wallet_before
    assert conn.execute('SELECT COUNT(*) FROM payment_orders').fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM netflix_notification_events WHERE event_type='paid'").fetchone()[0] == 0
    assert ref.dashboard(shop.user_id)['reserved_points'] == 12
    assert ref.history(shop.user_id,'redemptions')['items'][0]['key_order_id'] == order['id']


def test_mock_worker_delivers_key_and_consumes_hold_atomically_with_owner_only_access(shop):
    ref = credited(shop)
    result = redeem(shop, ref)
    from locket.netflix.worker import NetflixWorker
    worker = NetflixWorker()
    worker.client = Mock()
    worker.client.buy.return_value = {'keys':['SECRET-GOLD-KEY'], 'order_id':12, 'trans_id':'test-tx'}
    assert worker.run_once()
    worker.client.buy.assert_called_once_with('gold-90', shop.storage.get_job_for_order(result['key_order_id'])['request_id'], product_type='locket')
    state = ref.dashboard(shop.user_id)
    assert (state['reserved_points'], state['used_points'], state['points']) == (0,12,0)
    response = shop.client.get(f"/api/netflix/orders/{result['key_order_id']}", headers=shop.headers)
    assert response.get_json()['order']['key'] == 'SECRET-GOLD-KEY'
    client, headers = shop.authenticated_client(shop.other_id)
    assert client.get(f"/api/netflix/orders/{result['key_order_id']}",headers=headers).status_code == 404
    assert 'SECRET-GOLD-KEY' not in str(ref.history(shop.user_id,'redemptions'))


def test_replay_survives_pause_and_rejects_changed_product(shop):
    ref=credited(shop)
    first=redeem(shop,ref)
    ref.configure({'enabled':False,'redemption_enabled':False},shop.admin_id)
    assert redeem(shop,ref)['id']==first['id']
    with pytest.raises(ref.ReferralError,match='idempotency_conflict'):
        redeem(shop,ref,1,'gold-30')
    assert shop.storage.get_product('gold-90')['provider_stock']==4


def test_uncertain_retains_hold_retry_and_reconcile_complete_consume_once(shop):
    ref=credited(shop)
    first=redeem(shop,ref)
    job=shop.storage.claim_job()
    shop.storage.fail_job(job,'unclear','Uncertain',disposition='reconcile')
    assert ref.dashboard(shop.user_id)['reserved_points']==12
    with pytest.raises(ref.ReferralError,match='invalid_transition'):
        ref.transition(first['id'],'release','Unverified outcome',shop.admin_id)
    shop.storage.retry_order(first['key_order_id'])
    from locket.netflix import service
    assert shop.storage.reconcile_complete(first['key_order_id'],{},service.encrypt_key('KEY'))
    assert shop.storage.reconcile_complete(first['key_order_id'],{},service.encrypt_key('KEY')) is None
    assert ref.dashboard(shop.user_id)['used_points']==12


def test_definitive_failure_returns_months_without_wallet_refund(shop):
    ref=credited(shop)
    first=redeem(shop,ref)
    order(shop,buyer(shop,ref,99))
    job=shop.storage.claim_job()
    shop.storage.fail_job(job,'OUT_OF_STOCK','None delivered',disposition='refund')
    state=ref.dashboard(shop.user_id)
    assert state['points']==13 and state['progress']==13 and state['reserved_points']==0
    assert state['used_points']==0 and state['completed_cycles']==0
    assert shop.storage.get_order(first['key_order_id'])['status']=='failed'
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM wallet_transactions WHERE type='refund'").fetchone()[0]==0


def test_only_unattempted_catalog_request_can_be_cancelled_and_no_manual_completion(shop):
    ref=credited(shop)
    first=redeem(shop,ref)
    with pytest.raises(ref.ReferralError,match='invalid_transition'):
        ref.transition(first['id'],'complete','Admin says delivered',shop.admin_id)
    ref.transition(first['id'],'reject','Cancel before execution',shop.admin_id)
    assert ref.dashboard(shop.user_id)['points']==12
    assert shop.storage.get_product('gold-90')['provider_stock']==5
    second=redeem(shop,ref,key='second')
    shop.storage.claim_job()
    with pytest.raises(ref.ReferralError,match='invalid_transition'):
        ref.transition(second['id'],'reject','Already attempted',shop.admin_id)


def test_catalog_configuration_switch_preserves_legacy_obligations(shop):
    ref=legacy(shop)
    accrue(shop,ref,12)
    old=ref.redeem(shop.user_id,'recipient','old')
    ref=catalog(shop)
    assert ref.dashboard(shop.user_id)['reserved_months']==1
    assert ref.redeem(shop.user_id,'recipient','old')['id']==old['id']
    ref.transition(old['id'],'start','Process old promise',shop.admin_id)
    ref.transition(old['id'],'complete','Old promise fulfilled',shop.admin_id)
    assert ref.dashboard(shop.user_id)['used_points']==1
    with pytest.raises(ref.ReferralError,match='insufficient_points'):
        redeem(shop,ref)
    order(shop,buyer(shop,ref,99))
    assert redeem(shop,ref)['months']==3


def test_refund_after_gold_switch_still_blocks_unfunded_legacy_delivery(shop):
    ref=legacy(shop)
    ids=accrue(shop,ref,12)
    old=ref.redeem(shop.user_id,'recipient','old-twelve',months=12)
    ref=catalog(shop)
    shop.db.get_conn().execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(ids[0],))
    for _ in range(2):
        state=ref.dashboard(shop.user_id)
        assert (state['points'],state['unlocked_months'],state['reserved_months'],state['debt_months'])==(11,11,12,1)
    with pytest.raises(ref.ReferralError,match='insufficient_months'):
        ref.transition(old['id'],'start','Cannot deliver an unfunded old promise',shop.admin_id)
    assert ref.history(shop.user_id,'redemptions')['items'][0]['status']=='pending'


def test_concurrent_replay_creates_one_job_and_hold(shop):
    ref=credited(shop)
    def run(_):
        try:
            return redeem(shop,ref)['id']
        finally:
            shop.db.close_conn()
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert len(set(pool.map(run, range(8))))==1
    assert ref.dashboard(shop.user_id)['reserved_points']==12
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM netflix_provider_jobs').fetchone()[0]==1


def test_queue_failure_rolls_back_credit_stock_and_order(shop):
    ref=credited(shop)
    with patch.object(shop.storage,'_enqueue_tx',side_effect=RuntimeError('test rollback')):
        with pytest.raises(RuntimeError,match='test rollback'):
            redeem(shop,ref)
    assert ref.dashboard(shop.user_id)['points']==12
    assert shop.storage.get_product('gold-90')['provider_stock']==5
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM netflix_orders').fetchone()[0]==0


def test_explicit_referral_funding_cannot_qualify_even_if_paid_fields_are_tampered(shop):
    ref=credited(shop)
    conn=shop.db.get_conn()
    # Bind this reward owner to a separate referrer before generating the key.
    ref.dashboard(shop.other_id)
    conn.execute('INSERT INTO referral_bindings(user_id,referrer_id,created_at) VALUES(?,?,?)',
                 (shop.user_id,shop.other_id,time.time()-1))
    first=redeem(shop,ref)
    conn.execute("UPDATE netflix_orders SET amount_vnd=10000,coin_amount=10,status='completed' WHERE id=?",(first['key_order_id'],))
    conn.execute("""INSERT INTO wallet_transactions(user_id,type,amount_coin,balance_before,balance_after,
        reference_type,reference_id,created_at) VALUES(?,'purchase',-10,10,0,'netflix_order',?,?)""",
        (shop.user_id,str(first['key_order_id']),time.time()))
    assert ref.dashboard(shop.other_id)['qualified_count']==0


def test_shared_paid_and_free_reservations_honor_synced_stock_deficit(shop):
    ref=credited(shop)
    conn=shop.db.get_conn()
    conn.execute("UPDATE netflix_products SET provider_stock=2 WHERE plan_code='gold-90'")
    first=redeem(shop,ref)
    response=shop.client.post('/api/netflix/payments',headers=shop.headers,
        json={'plan':'gold-90','idempotency_key':'paid-locket-reservation'})
    assert response.status_code==201
    paid=response.get_json()
    shop.storage.sync_catalog([dict(plan='gold-90',product='locket',days=90,price=5000,stock=1,available=True)])
    assert shop.storage.get_product('gold-90')['provider_stock_deficit']==1
    ref.transition(first['id'],'reject','No supplier call',shop.admin_id)
    assert shop.storage.get_product('gold-90')['provider_stock']==0
    shop.payments.reject_payment(paid['payment']['payment_id'])
    assert shop.storage.get_product('gold-90')['provider_stock']==1


@pytest.mark.parametrize('gate',['disabled','unavailable','no_stock','provider_paused','worker_off'])
def test_catalog_gates_prevent_free_enqueue(shop, monkeypatch, gate):
    ref=credited(shop)
    if gate=='disabled':
        shop.db.get_conn().execute("UPDATE netflix_products SET is_enabled=0 WHERE plan_code='gold-90'")
    elif gate=='unavailable':
        shop.db.get_conn().execute("UPDATE netflix_products SET provider_available=0 WHERE plan_code='gold-90'")
    elif gate=='no_stock':
        shop.db.get_conn().execute("UPDATE netflix_products SET provider_stock=0 WHERE plan_code='gold-90'")
    elif gate=='provider_paused':
        shop.storage.set_provider_paused(True)
    else:
        monkeypatch.setenv('NETFLIX_WORKER_ENABLED','0')
    with pytest.raises(ref.ReferralError):
        redeem(shop,ref)
    assert ref.dashboard(shop.user_id)['reserved_points']==0


def test_duplicate_months_require_exact_code_and_idempotency_preserves_selection(shop):
    ref=credited(shop)
    conn=shop.db.get_conn()
    conn.execute("""INSERT INTO netflix_products(plan_code,display_name,months,retail_price_vnd,is_enabled,
        provider_stock,provider_available,product_type,duration_days,created_at,updated_at)
        VALUES('other-gold','Other Gold',1,10000,1,2,1,'locket',90,?,?)""",(time.time(),time.time()))
    with pytest.raises(ref.ReferralError,match='invalid_reward_product'):
        redeem(shop,ref,code=None)
    first=redeem(shop,ref,code='other-gold')
    assert first['plan_name']=='Other Gold'
    with pytest.raises(ref.ReferralError,match='idempotency_conflict'):
        redeem(shop,ref,code='gold-90')


def test_catalog_admin_and_customer_http_contract_needs_no_manual_plan_or_recipient(shop):
    ref=credited(shop)
    from locket.referral_routes import bp
    shop.app.register_blueprint(bp)
    admin,headers=shop.authenticated_client(shop.admin_id)
    response=admin.put('/api/admin/referrals/config',headers=headers,
        json={'enabled':True,'redemption_enabled':True,'reward_source':'locket_gold'})
    body=response.get_json()
    assert response.status_code==200 and len(body['products'])==4
    assert body['config']['reward_plan_id'] is None
    response=shop.client.post('/api/referrals/redemptions',headers=shop.headers,
        json={'months':3,'plan_code':'gold-90','idempotency_key':'http-reward'})
    assert response.status_code==200
    assert response.get_json()['redemption']['key_order_id']


def test_catalog_source_can_be_selected_with_empty_catalog_but_cannot_enable(shop):
    from locket import referrals
    state=referrals.configure({'reward_source':'locket_gold'},shop.admin_id)
    assert state['reward_source']=='locket_gold' and not state['enabled']
    with pytest.raises(referrals.ReferralError):
        referrals.configure({'enabled':True},shop.admin_id)


def test_accrual_pause_preserves_existing_catalog_redemption_obligations(shop):
    ref=credited(shop)
    ref.configure({'enabled':False},shop.admin_id)
    assert ref.dashboard(shop.user_id)['can_redeem']
    assert redeem(shop,ref)['months']==3


def test_can_redeem_requires_twelve_points_regardless_of_available_duration(shop):
    ref=credited(shop)
    conn=shop.db.get_conn()
    conn.execute("UPDATE netflix_products SET is_enabled=0 WHERE plan_code IN ('gold-30','gold-90','gold-180')")
    conn.execute("UPDATE activation_orders SET status='refunded' WHERE id IN (SELECT id FROM activation_orders ORDER BY id LIMIT 11)")
    state=ref.dashboard(shop.user_id)
    assert state['points']==1
    assert not state['can_redeem'] and state['blocked_reason']=='insufficient_points'


def test_replay_cannot_remove_selected_product_from_idempotency_payload(shop):
    ref=credited(shop)
    redeem(shop,ref)
    with pytest.raises(ref.ReferralError,match='idempotency_conflict'):
        redeem(shop,ref,code=None)


def test_schema_migration_failure_keeps_original_not_null_records(shop):
    ref=legacy(shop)
    accrue(shop,ref,12)
    first=ref.redeem(shop.user_id,'recipient','migration-failure')
    conn=shop.db.get_conn()
    schema=conn.execute("SELECT sql FROM sqlite_master WHERE name='referral_redemptions'").fetchone()[0]
    conn.execute(schema.replace('referral_redemptions','old_redemptions',1).replace('plan_id INTEGER,','plan_id INTEGER NOT NULL,'))
    conn.execute('INSERT INTO old_redemptions SELECT * FROM referral_redemptions')
    conn.execute('DROP TABLE referral_redemptions')
    conn.execute('ALTER TABLE old_redemptions RENAME TO referral_redemptions')
    conn.set_authorizer(lambda action,*args: sqlite3.SQLITE_DENY if action==sqlite3.SQLITE_ALTER_TABLE else sqlite3.SQLITE_OK)
    try:
        with pytest.raises(sqlite3.DatabaseError):
            ref.migrate(conn)
    finally:
        conn.set_authorizer(None)
    assert conn.execute('SELECT id FROM referral_redemptions').fetchone()[0]==first['id']


def test_legacy_not_null_schema_migration_preserves_redemption_events_ledger_and_indexes(shop):
    ref=legacy(shop)
    accrue(shop,ref,12)
    first=ref.redeem(shop.user_id,'recipient','migration-legacy')
    conn=shop.db.get_conn()
    before_events=[tuple(r) for r in conn.execute('SELECT * FROM referral_redemption_events')]
    before_ledger=[tuple(r) for r in conn.execute('SELECT * FROM referral_ledger')]
    # Reproduce the schema installed before catalog rewards.
    schema=conn.execute("SELECT sql FROM sqlite_master WHERE name='referral_redemptions'").fetchone()[0]
    indexes=[r[0] for r in conn.execute("SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='referral_redemptions' AND sql IS NOT NULL")]
    conn.execute(schema.replace('referral_redemptions','old_redemptions',1).replace('plan_id INTEGER,','plan_id INTEGER NOT NULL,'))
    conn.execute('INSERT INTO old_redemptions SELECT * FROM referral_redemptions')
    conn.execute('DROP TABLE referral_redemptions')
    conn.execute('ALTER TABLE old_redemptions RENAME TO referral_redemptions')
    for sql in indexes:
        conn.execute(sql)
    ref.migrate(conn)
    ref.migrate(conn)
    assert [tuple(r) for r in conn.execute('SELECT * FROM referral_redemption_events')]==before_events
    assert [tuple(r) for r in conn.execute('SELECT * FROM referral_ledger')]==before_ledger
    assert ref.redeem(shop.user_id,'recipient','migration-legacy')['id']==first['id']
    assert not next(r['notnull'] for r in conn.execute('PRAGMA table_info(referral_redemptions)') if r['name']=='plan_id')
    ref=catalog(shop)
    ref.transition(first['id'],'reject','Unattempted legacy',shop.admin_id)
    assert redeem(shop,ref)['plan_name']=='Actual Gold 90'


@pytest.mark.parametrize('reconcile',[False,True])
def test_delivery_failure_rolls_back_key_job_and_redemption_in_same_transaction(shop,reconcile):
    ref=credited(shop)
    first=redeem(shop,ref)
    job=shop.storage.claim_job()
    from locket import referral_delivery
    original=referral_delivery.update
    def fail_after_credit_update(*args,**kwargs):
        original(*args,**kwargs)
        raise RuntimeError('rollback completion')
    with patch.object(referral_delivery,'update',side_effect=fail_after_credit_update):
        with pytest.raises(RuntimeError,match='rollback completion'):
            if reconcile:
                shop.storage.reconcile_complete(first['key_order_id'],{},'ciphertext')
            else:
                shop.storage.complete_job(job['id'],job['lease_token'],{},'ciphertext')
    assert shop.storage.get_ciphertext(first['key_order_id']) is None
    assert shop.storage.get_job_for_order(first['key_order_id'])['status']=='leased'
    assert shop.storage.get_order(first['key_order_id'])['status']=='processing'
    state=ref.dashboard(shop.user_id)
    assert state['reserved_points']==12 and state['used_points']==0
    assert state['points']==12 and state['progress']==12 and state['completed_cycles']==0
    assert ref.history(shop.user_id,'redemptions')['items'][0]['points_spent']==0
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM referral_ledger WHERE kind='point_spent'").fetchone()[0]==0


def refund_one_source_without_reading_dashboard(shop):
    conn=shop.db.get_conn()
    oid=conn.execute('SELECT MIN(id) FROM activation_orders').fetchone()[0]
    conn.execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(oid,))


def test_revoked_unattempted_gift_never_calls_provider_and_releases_months_and_stock(shop):
    ref=credited(shop)
    first=redeem(shop,ref,12,'gold-365')
    refund_one_source_without_reading_dashboard(shop)
    from locket.netflix.worker import NetflixWorker
    worker=NetflixWorker()
    worker.client=Mock()
    worker.run_once()
    worker.client.buy.assert_not_called()
    assert shop.storage.get_job_for_order(first['key_order_id'])['status']=='cancelled'
    assert shop.storage.get_product('gold-365')['provider_stock']==5
    state=ref.dashboard(shop.user_id)
    assert (state['points'],state['reserved_points'],state['used_points'])==(11,0,0)
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM wallet_transactions WHERE type='refund'").fetchone()[0]==0


@pytest.mark.parametrize('resume',['expired_lease','admin_retry'])
def test_revoked_attempted_gift_retains_hold_and_requires_reconciliation_without_resend(shop,resume):
    ref=credited(shop)
    first=redeem(shop,ref,12,'gold-365')
    job=shop.storage.claim_job()
    if resume=='admin_retry':
        shop.storage.fail_job(job,'unclear','Unknown outcome',disposition='reconcile')
        shop.storage.retry_order(first['key_order_id'])
    else:
        shop.db.get_conn().execute('UPDATE netflix_provider_jobs SET lease_until=0 WHERE id=?',(job['id'],))
    refund_one_source_without_reading_dashboard(shop)
    from locket.netflix.worker import NetflixWorker
    worker=NetflixWorker()
    worker.client=Mock()
    worker.run_once()
    worker.client.buy.assert_not_called()
    assert shop.storage.get_order(first['key_order_id'])['status']=='awaiting_reconciliation'
    assert shop.storage.get_job_for_order(first['key_order_id'])['status']=='awaiting_reconciliation'
    assert shop.storage.get_product('gold-365')['provider_stock']==4
    state=ref.dashboard(shop.user_id)
    assert (state['points'],state['reserved_points'],state['debt_points'])==(11,12,0)


def test_new_catalog_gift_respects_shop_maintenance_and_admin_bypass(shop):
    ref=credited(shop)
    from locket import site_settings
    site_settings._write('maintenance',{'enabled':True,'allow_admin':True,'message':'Maintenance test'})
    with pytest.raises(ref.ReferralError,match='maintenance'):
        redeem(shop,ref)
    assert ref.dashboard(shop.user_id)['reserved_points']==0
    # The normal shop policy explicitly permits administrators during maintenance.
    # Transfer this isolated fixture's qualified referrals to the admin owner.
    shop.db.get_conn().execute('UPDATE referral_qualifications SET referrer_id=? WHERE referrer_id=?',
                               (shop.admin_id,shop.user_id))
    assert ref.redeem(shop.admin_id,None,'admin-maintenance',months=1,plan_code='gold-30')['key_order_id']
