"""Referral rewards use real persisted orders, isolated databases and no suppliers."""
import importlib.util
import time
import secrets
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import pytest
from netflix_test_support import shop


def service():
    assert importlib.util.find_spec('locket.referrals') is not None, 'Referral service is missing'
    from locket import referrals
    return referrals


def configure(shop):
    ref = service()
    plan = shop.db.create_plan(name='Locket one month', slug='referral-one', duration_days=30,
                              price_vnd=30000, activation_provider='manual_locket_pro')
    ref.configure({'enabled': True, 'redemption_enabled': True, 'reward_plan_id': plan}, shop.admin_id)
    return ref


def buyer(shop, ref, index=0):
    return shop.db.create_user(f'b{index}@example.invalid', f'buyer_{index}', f'Buyer {index}', 'unused',
                              referral_code=ref.dashboard(shop.user_id)['code'])


def order(shop, uid, source='activation', method='coin', proof=True, **updates):
    conn = shop.db.get_conn()
    now = time.time()
    if source == 'activation':
        fields = dict(user_id=uid, plan_name_snapshot='A purchase', product_id_snapshot='p',
                      duration_days_snapshot=30, price_vnd_snapshot=10000, price_coin_snapshot=10,
                      payment_method=method, platform='ios', locket_username='recipient',
                      status='completed', created_at=now, updated_at=now)
        table, reference = 'activation_orders', 'activation_order'
    else:
        fields = dict(user_id=uid, order_code=f'KEY-{secrets.token_hex(12)}', plan_code='1m',
                      plan_name_snapshot='Key', months_snapshot=1, unit_price_vnd=10000,
                      amount_vnd=10000, coin_amount=10, payment_method=method, status='completed',
                      idempotency_key=secrets.token_hex(12), idempotency_hash='h',
                      provider_request_id=secrets.token_hex(12), created_at=now, updated_at=now)
        table, reference = 'netflix_orders', 'netflix_order'
    fields.update(updates)
    if method == 'qr' and proof:
        payment = conn.execute("""INSERT INTO payment_orders(payment_code,user_id,purpose,amount_vnd,coin_amount,
            status,paid_at,expires_at,created_at,updated_at,service_type) VALUES(?,?,'plan_purchase',10000,10,'paid',?,?,?,?,?)""",
            (secrets.token_hex(12), uid, now, now+100, now, now,'netflix' if source=='key' else fields.get('service_type_snapshot','locket'))).lastrowid
        fields['payment_order_id'] = payment
    oid = conn.execute(f"INSERT INTO {table}({','.join(fields)}) VALUES({','.join('?' for _ in fields)})", tuple(fields.values())).lastrowid
    if method == 'coin' and proof:
        conn.execute("""INSERT INTO wallet_transactions(user_id,type,amount_coin,balance_before,balance_after,
            reference_type,reference_id,created_at) VALUES(?,'purchase',-10,10,0,?,?,?)""", (uid,reference,str(oid),now))
    return oid


def accrue(shop, ref, count):
    ids = []
    for i in range(count):
        ids.append(order(shop, buyer(shop,ref,i)))
    return ids


def test_stable_random_code_and_atomic_binding(shop):
    ref = configure(shop)
    first = ref.dashboard(shop.user_id)
    assert len(first['code']) >= 12 and str(shop.user_id) != first['code']
    assert first['code'] == ref.dashboard(shop.user_id)['code']
    uid = buyer(shop,ref)
    assert ref.dashboard(shop.user_id)['registered_count'] == 1
    with pytest.raises(ref.ReferralError, match='invalid_referral_code'):
        shop.db.create_user('invalid@example.invalid','invalid_buyer','Invalid','unused',referral_code='bad')
    assert not shop.db.get_user_by_username('invalid_buyer')
    assert shop.db.get_conn().execute('SELECT referrer_id FROM referral_bindings WHERE user_id=?',(uid,)).fetchone()[0] == shop.user_id


@pytest.mark.parametrize('count,progress,unlocked,cycles',[(11,11,0,0),(12,0,12,1),(13,1,12,1),(24,0,24,2)])
def test_cycles_keep_carry_and_prior_unlocked_months(shop,count,progress,unlocked,cycles):
    ref=configure(shop)
    accrue(shop,ref,count)
    state=ref.dashboard(shop.user_id)
    assert (state['progress'],state['unlocked_months'],state['completed_cycles']) == (progress,unlocked,cycles)
    assert state['pending_months'] == progress
    assert state['qualified_count'] == count
    assert ref.dashboard(shop.user_id) == state


@pytest.mark.parametrize('source',['activation','key'])
@pytest.mark.parametrize('method',['coin','qr'])
def test_all_paid_sources_qualify_once_per_buyer(shop,source,method):
    ref=configure(shop)
    uid=buyer(shop,ref)
    order(shop,uid,source,method)
    assert ref.dashboard(shop.user_id)['progress'] == 1
    order(shop,uid,'key' if source=='activation' else 'activation',method)
    assert ref.dashboard(shop.user_id)['progress'] == 1


@pytest.mark.parametrize('change',[{'proof':False},{'status':'paid'},{'is_pro_trial':1},{'is_free_trial':1},
    {'price_vnd_snapshot':0},{'created_at':1},{'activation_provider_snapshot':'manual_locket_pro','original_price_vnd_snapshot':5000}])
def test_unpaid_unfinished_trial_free_and_preprogram_orders_excluded(shop,change):
    ref=configure(shop)
    order(shop,buyer(shop,ref),**change)
    assert ref.dashboard(shop.user_id)['qualified_count'] == 0


def test_refund_pending_is_void_forever_without_substitute(shop):
    ref=configure(shop)
    uid=buyer(shop,ref)
    oid=order(shop,uid)
    assert ref.dashboard(shop.user_id)['progress']==1
    shop.db.get_conn().execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(oid,))
    order(shop,uid)
    state=ref.dashboard(shop.user_id)
    assert state['progress']==0 and state['qualified_count']==0
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM referral_qualifications').fetchone()[0]==1


def test_refund_after_close_reverses_one_without_reopening_cycle(shop):
    ref=configure(shop)
    ids=accrue(shop,ref,13)
    assert ref.dashboard(shop.user_id)['available_months']==12
    shop.db.get_conn().execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(ids[0],))
    state=ref.dashboard(shop.user_id)
    assert (state['available_months'],state['progress'],state['completed_cycles'])==(11,1,1)


def test_concurrent_reconciliation_is_idempotent(shop):
    ref=configure(shop)
    accrue(shop,ref,24)
    def read(_):
        try:
            return ref.dashboard(shop.user_id)['available_months']
        finally:
            shop.db.close_conn()
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(read,range(12))) == [24]*12
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM referral_cycles').fetchone()[0]==2


def test_redemption_holds_one_and_payload_replay_survives_disabled_settings(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    created=ref.redeem(shop.user_id,'recipient','request-one')
    assert created['recipient'] != 'recipient'
    assert ref.dashboard(shop.user_id)['reserved_months']==1
    with pytest.raises(ref.ReferralError,match='redemption_in_progress'):
        ref.redeem(shop.user_id,'recipient','request-two')
    with pytest.raises(ref.ReferralError,match='idempotency_conflict'):
        ref.redeem(shop.user_id,'different','request-one')
    ref.configure({'redemption_enabled':False},shop.admin_id)
    assert ref.redeem(shop.user_id,'recipient','request-one')['id']==created['id']
    with pytest.raises(ref.ReferralError):
        ref.redeem(shop.other_id,'recipient','request-one')


def test_redemption_transitions_uncertainty_and_recipient_lock(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    first=ref.redeem(shop.user_id,'recipient','one')
    ref.transition(first['id'],'start','Work started',shop.admin_id)
    with pytest.raises(ref.ReferralError,match='invalid_transition'):
        ref.transition(first['id'],'reject','Cannot confirm outcome',shop.admin_id)
    ref.transition(first['id'],'review','Outcome uncertain',shop.admin_id)
    with pytest.raises(ref.ReferralError,match='evidence_required'):
        ref.transition(first['id'],'release','',shop.admin_id)
    ref.transition(first['id'],'release','Supplier confirms no upgrade',shop.admin_id)
    assert ref.dashboard(shop.user_id)['reserved_months']==0
    with pytest.raises(ref.ReferralError,match='recipient_locked'):
        ref.redeem(shop.user_id,'another','two')
    second=ref.redeem(shop.user_id,'recipient','two')
    ref.transition(second['id'],'start','Begin',shop.admin_id)
    with pytest.raises(ref.ReferralError,match='evidence_required'):
        ref.transition(second['id'],'complete','',shop.admin_id)
    ref.transition(second['id'],'complete','Receipt number ABC',shop.admin_id)
    assert ref.dashboard(shop.user_id)['used_months']==1


def test_refund_after_used_rewards_records_debt_and_never_debits_coins(shop):
    ref=configure(shop)
    ids=accrue(shop,ref,12)
    for i in range(12):
        row=ref.redeem(shop.user_id,'recipient',str(i))
        ref.transition(row['id'],'start','Begin',shop.admin_id)
        ref.transition(row['id'],'complete','Completed receipt',shop.admin_id)
    before=shop.db.get_or_create_wallet(shop.user_id)['balance_coin']
    shop.db.get_conn().execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(ids[0],))
    state=ref.dashboard(shop.user_id)
    assert state['available_months']==0 and state['debt_months']==1 and state['used_months']==12
    assert shop.db.get_or_create_wallet(shop.user_id)['balance_coin']==before


def test_configuration_validates_plan_and_locks_reward_after_accrual(shop):
    ref=service()
    assert ref.config()['enabled'] is False
    with pytest.raises(ref.ReferralError,match='invalid_reward_plan'):
        ref.configure({'enabled':True,'reward_source':'legacy_plan'},shop.admin_id)
    for days,price in [(47,30000),(30,5000)]:
        pid=shop.db.create_plan(name='Wrong',slug=f'wrong-{days}-{price}',duration_days=days,
            price_vnd=price,activation_provider='manual_locket_pro')
        with pytest.raises(ref.ReferralError,match='invalid_reward_plan'):
            ref.configure({'enabled':True,'reward_plan_id':pid},shop.admin_id)
    ref=configure(shop)
    order(shop,buyer(shop,ref))
    ref.dashboard(shop.user_id)
    with pytest.raises(ref.ReferralError,match='reward_plan_locked'):
        ref.configure({'reward_plan_id':None,'enabled':False},shop.admin_id)


def test_routes_protect_auth_csrf_privacy_and_admin_audit(shop):
    ref=configure(shop)
    from locket.referral_routes import bp
    shop.app.register_blueprint(bp)
    assert shop.app.test_client().get('/api/referrals/me').status_code==401
    response=shop.client.get('/api/referrals/me',headers=shop.headers)
    assert response.status_code==200 and 'no-store' in response.headers['Cache-Control']
    assert response.json['referral']['link_path'].startswith('/register?ref=')
    assert shop.client.get('/admin/api/referrals/config',headers=shop.headers).status_code==403
    admin,headers=shop.authenticated_client(shop.admin_id)
    assert admin.put('/admin/api/referrals/config',headers={'Authorization':headers['Authorization']},json={}).status_code==403
    assert admin.put('/admin/api/referrals/config',headers=headers,json={'redemption_enabled':False}).status_code==200
    assert shop.db.get_conn().execute("SELECT COUNT(*) FROM admin_audit_logs WHERE action LIKE 'referral.%'").fetchone()[0]>=2
    buyer(shop,ref)
    invitees=shop.client.get('/api/referrals/invitees',headers=shop.headers).json
    assert invitees['pagination']['total']==1 and '@example.invalid' not in str(invitees)
    assert shop.client.post('/api/referrals/redemptions',headers={'Authorization':shop.headers['Authorization']},json={}).status_code==403


def test_email_and_new_google_registration_bind_but_existing_google_never_binds(shop,monkeypatch):
    ref=configure(shop)
    from locket.user_auth import auth_bp
    shop.app.register_blueprint(auth_bp)
    monkeypatch.setenv('GOOGLE_CLIENT_ID','fixture.apps.googleusercontent.com')
    code=ref.dashboard(shop.user_id)['code']
    client=shop.app.test_client()
    csrf=client.get('/api/auth/csrf').json['csrf_token']
    headers={'X-CSRF-Token':csrf}
    payload={'email':'emailnew@example.invalid','username':'emailnew','password':'long-password-value','referral_code':code}
    assert client.post('/api/auth/register',headers=headers,json=payload).status_code==201
    payload.update(email='badnew@example.invalid',username='badnew',referral_code='invalid')
    bad=client.post('/api/auth/register',headers=headers,json=payload)
    assert bad.status_code==400 and bad.json['error']=='invalid_referral_code'
    claims={'sub':'google-new','email':'googlenew@example.invalid','name':'Google New'}
    with patch('locket.user_auth.verify_google_token',return_value=(True,claims,None)):
        assert client.post('/api/auth/google',headers=headers,json={'credential':'token','referral_code':code}).status_code==200
    claims.update(sub='google-existing',email='other@example.invalid')
    with patch('locket.user_auth.verify_google_token',return_value=(True,claims,None)):
        assert client.post('/api/auth/google',headers=headers,json={'credential':'token','referral_code':code}).status_code==200
    assert ref.dashboard(shop.user_id)['registered_count']==2


def test_reward_promise_locks_even_before_first_dashboard_reconciliation(shop):
    ref=configure(shop)
    order(shop,buyer(shop,ref))
    other=shop.db.create_plan(name='Other one month',slug='other-reward',duration_days=30,
        price_vnd=20000,activation_provider='manual_locket_pro')
    with pytest.raises(ref.ReferralError,match='reward_plan_locked'):
        ref.configure({'reward_plan_id':other},shop.admin_id)


def test_emergency_disable_works_when_reward_plan_has_been_deactivated(shop):
    ref=configure(shop)
    plan_id=ref.config()['reward_plan_id']
    shop.db.get_conn().execute('UPDATE plans SET is_active=0 WHERE id=?',(plan_id,))
    settings=ref.configure({'enabled':False,'redemption_enabled':False,'reward_plan_id':plan_id},shop.admin_id)
    assert not settings['enabled'] and not settings['redemption_enabled']


def test_concurrent_redemption_replay_only_creates_one_hold(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    def redeem(_):
        try:
            return ref.redeem(shop.user_id,'recipient','same-concurrent-key')['id']
        finally:
            shop.db.close_conn()
    with ThreadPoolExecutor(max_workers=4) as pool:
        ids=list(pool.map(redeem,range(8)))
    assert len(set(ids))==1
    assert ref.dashboard(shop.user_id)['reserved_months']==1


def test_refund_ledger_revokes_reward_even_if_order_status_not_updated(shop):
    ref=configure(shop)
    uid=buyer(shop,ref)
    oid=order(shop,uid)
    assert ref.dashboard(shop.user_id)['progress']==1
    shop.db.get_conn().execute("""INSERT INTO wallet_transactions(user_id,type,amount_coin,balance_before,balance_after,
        reference_type,reference_id,created_at) VALUES(?,'refund',10,0,10,'activation_order',?,?)""",(uid,str(oid),time.time()))
    assert ref.dashboard(shop.user_id)['progress']==0


@pytest.mark.parametrize('change',[{'user_id':-1},{'amount_vnd':9000},{'status':'pending'},{'purpose':'wallet_topup'}])
def test_qr_proof_must_match_buyer_price_and_purchase(shop,change):
    ref=configure(shop)
    uid=buyer(shop,ref)
    oid=order(shop,uid,method='qr')
    payment_id=shop.db.get_conn().execute('SELECT payment_order_id FROM activation_orders WHERE id=?',(oid,)).fetchone()[0]
    if 'user_id' in change:
        change['user_id']=shop.other_id
    for key,value in change.items():
        shop.db.get_conn().execute(f'UPDATE payment_orders SET {key}=? WHERE id=?',(value,payment_id))
    assert ref.dashboard(shop.user_id)['qualified_count']==0


def test_admin_and_user_redemption_history_have_correct_ownership_and_recipient_visibility(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    created=ref.redeem(shop.user_id,'secret-recipient','history-request')
    from locket.referral_routes import bp
    shop.app.register_blueprint(bp)
    owned=shop.client.get('/api/referrals/redemptions',headers=shop.headers).json
    assert owned['items'][0]['recipient']!='secret-recipient'
    other,headers=shop.authenticated_client(shop.other_id)
    assert other.get('/api/referrals/redemptions',headers=headers).json['items']==[]
    admin,headers=shop.authenticated_client(shop.admin_id)
    admin_history=admin.get('/api/admin/referrals/redemptions?status=pending',headers=headers).json
    assert admin_history['items'][0]['recipient']=='secret-recipient'
    assert admin_history['items'][0]['id']==created['id']
    users=admin.get('/admin/api/referrals/users',headers=headers)
    assert users.status_code==200 and users.json['items'][0]['available_months']==11
    assert len(shop.client.get('/api/referrals/cycles',headers=shop.headers).json['items'])==1


@pytest.mark.parametrize('method',['coin','qr'])
def test_real_manual_activation_checkout_payment_and_completion_are_reconciled(shop,method):
    ref=configure(shop)
    uid=buyer(shop,ref)
    client,headers=shop.authenticated_client(uid)
    from locket.public import bp
    shop.app.register_blueprint(bp)
    shop.db.get_conn().execute('INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,1000,?)',(uid,time.time()))
    endpoint='/api/orders/coin' if method=='coin' else '/api/payments/plan'
    with patch('locket.lunakey_service.ensure_provider_job_for_order',side_effect=AssertionError('Supplier purchase prohibited')):
        response=client.post(endpoint,headers=headers,json={'plan_id':ref.config()['reward_plan_id'],
            'platform':'ios','username':'real-recipient','contact_zalo':'0912345678','idempotency_key':'real-checkout'})
        assert response.status_code==200,response.json
        oid=response.json['activation_order_id']
        if method=='qr':
            assert shop.payments.confirm_payment(response.json['payment_id'],'REFERRAL-BANK',shop.app)[0]=='ok'
    assert ref.dashboard(shop.user_id)['qualified_count']==0
    assert shop.db.admin_transition_manual_order(oid,'start',shop.admin_id)[0]=='ok'
    assert shop.db.admin_transition_manual_order(oid,'complete',shop.admin_id,note='Manual evidence')[0]=='ok'
    assert ref.dashboard(shop.user_id)['qualified_count']==1


def test_localized_referral_errors_hide_internal_codes_in_user_message(shop):
    ref=service()
    error=ref.ReferralError('invalid_referral_code')
    assert error.message!='invalid_referral_code'


@pytest.mark.parametrize('code',[[],{},123,True])
@pytest.mark.parametrize('endpoint',['register','google'])
def test_registration_referral_code_requires_string_before_auth_processing(shop,endpoint,code):
    from locket.user_auth import auth_bp
    shop.app.register_blueprint(auth_bp)
    client=shop.app.test_client()
    token=client.get('/api/auth/csrf').json['csrf_token']
    body={'email':'safe@example.invalid','username':'safeuser','password':'long-safe-password',
          'credential':'google-token','referral_code':code}
    with patch('locket.user_auth.verify_google_token',side_effect=AssertionError('Invalid body reached Google')):
        response=client.post('/api/auth/'+endpoint,headers={'X-CSRF-Token':token},json=body)
    assert response.status_code==400 and response.json['error']=='invalid_payload'


@pytest.mark.parametrize('prefix',['/api/admin/referrals','/admin/api/referrals'])
def test_admin_aliases_enforce_auth_role_and_csrf_on_each_mutation(shop,prefix):
    ref=configure(shop)
    accrue(shop,ref,12)
    rid=ref.redeem(shop.user_id,'recipient','route-test')['id']
    from locket.referral_routes import bp
    shop.app.register_blueprint(bp)
    assert shop.app.test_client().get(prefix+'/config').status_code==401
    assert shop.client.post(prefix+f'/redemptions/{rid}/start',headers=shop.headers,json={}).status_code==403
    admin,headers=shop.authenticated_client(shop.admin_id)
    missing_csrf={'Authorization':headers['Authorization']}
    assert admin.post(prefix+f'/redemptions/{rid}/start',headers=missing_csrf,json={}).status_code==403
    assert admin.post(prefix+f'/redemptions/{rid}/start',headers=headers,json={'note':'Begin'}).json['redemption']['status']=='processing'
    done=admin.post(prefix+f'/redemptions/{rid}/complete',headers=headers,json={'note':'Receipt evidence'})
    assert done.status_code==200 and done.json['redemption']['status']=='completed'
    assert done.json['redemption']['recipient']=='recipient'
    assert 'no-store' in done.headers['Cache-Control']
    assert ref.dashboard(shop.user_id)['used_months']==1


def test_referral_schema_migration_replays_without_changing_history(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    before=ref.dashboard(shop.user_id)
    ref.migrate(shop.db.get_conn())
    ref.migrate(shop.db.get_conn())
    assert ref.dashboard(shop.user_id)==before


def test_app_factory_registers_referral_routes(shop):
    from test_order_activity_api import factory_app
    app=factory_app()
    paths={rule.rule for rule in app.url_map.iter_rules()}
    assert {'/api/referrals/me','/api/referrals/redemptions','/api/admin/referrals/config',
            '/admin/api/referrals/config'}<=paths


@pytest.mark.parametrize('source',['activation','key'])
@pytest.mark.parametrize('method',['coin','qr'])
def test_delayed_first_read_preserves_closed_cycle_before_later_refund(shop,source,method):
    ref=configure(shop)
    code=ref.dashboard(shop.user_id)['code']
    ids=[]
    for i in range(12):
        uid=shop.db.create_user(f'delayed{i}@example.invalid',f'delayed_{i}','Delayed','unused',referral_code=code)
        ids.append(order(shop,uid,source,method))
    table='activation_orders' if source=='activation' else 'netflix_orders'
    shop.db.get_conn().execute(f"UPDATE {table} SET status='refunded' WHERE id=?",(ids[0],))
    state=ref.dashboard(shop.user_id)
    assert (state['completed_cycles'],state['progress'],state['unlocked_months'])==(1,0,11)
    assert state['qualified_count']==11


def test_first_completed_purchase_wins_even_when_it_was_created_later(shop):
    ref=configure(shop)
    uid=buyer(shop,ref)
    earlier=order(shop,uid,status='processing')
    later=order(shop,uid)
    shop.db.get_conn().execute("UPDATE activation_orders SET status='completed' WHERE id=?",(earlier,))
    assert ref.dashboard(shop.user_id)['progress']==1
    assert shop.db.get_conn().execute('SELECT order_id FROM referral_qualifications WHERE user_id=?',(uid,)).fetchone()['order_id']==later
    shop.db.get_conn().execute("UPDATE activation_orders SET status='refunded' WHERE id=?",(earlier,))
    assert ref.dashboard(shop.user_id)['progress']==1
    q=shop.db.get_conn().execute('SELECT order_id FROM referral_qualifications WHERE user_id=?',(uid,)).fetchone()
    assert q['order_id']==later


@pytest.mark.parametrize('field,value',[('duration_days',47),('product_id','different-benefit'),
    ('activation_provider','manual_locket'),('service_type','spotify'),('name','Different reward')])
def test_selected_reward_plan_protects_material_promise(shop,field,value):
    ref=configure(shop)
    with pytest.raises(ValueError,match='gói thưởng|goi thuong|reward_plan_locked'):
        shop.db.update_plan(ref.config()['reward_plan_id'],**{field:value})


def test_selected_reward_plan_cannot_be_deleted_and_admin_gets_clear_error(shop):
    ref=configure(shop)
    pid=ref.config()['reward_plan_id']
    with pytest.raises(ValueError):
        shop.db.delete_plan(pid)
    admin,headers=shop.authenticated_client(shop.admin_id)
    response=admin.delete(f'/api/admin/plans/{pid}',headers=headers)
    assert response.status_code in (400,409) and response.json['success'] is False
    assert shop.db.get_plan_by_id(pid)


def test_promise_survives_program_pause_and_allows_plan_price_cosmetics_and_reactivation(shop):
    ref=configure(shop)
    order(shop,buyer(shop,ref))
    ref.configure({'enabled':False,'redemption_enabled':False},shop.admin_id)
    pid=ref.config()['reward_plan_id']
    assert shop.db.update_plan(pid,is_active=False,price_vnd=40000,short_description='New description')
    assert shop.db.update_plan(pid,is_active=True)
    with pytest.raises(ValueError):
        shop.db.delete_plan(pid)
    with pytest.raises(ValueError):
        shop.db.update_plan(pid,duration_days=60)


@pytest.mark.parametrize('source',['activation','key'])
@pytest.mark.parametrize('method',['coin','qr'])
def test_real_completion_transactions_preserve_cycle_before_delayed_refund_read(shop,source,method):
    ref=configure(shop)
    code=ref.dashboard(shop.user_id)['code']
    ids=[]
    if source=='activation':
        from locket.public import bp
        shop.app.register_blueprint(bp)
    else:
        shop.storage.sync_catalog([{**shop.products[0],'stock':20}])
    for i in range(12):
        uid=shop.db.create_user(f'real{i}@example.invalid',f'real_{i}','Real buyer','unused',referral_code=code)
        shop.db.get_conn().execute('INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,1000,?)',(uid,time.time()))
        client,headers=shop.authenticated_client(uid)
        if source=='activation':
            endpoint='/api/orders/coin' if method=='coin' else '/api/payments/plan'
            response=client.post(endpoint,headers=headers,json={'plan_id':ref.config()['reward_plan_id'],
                'platform':'ios','username':f'actual-recipient-{i}','contact_zalo':'0912345678','idempotency_key':f'actual-{i}'})
            assert response.status_code==200,response.json
            oid=response.json['activation_order_id']
            if method=='qr':
                assert shop.payments.confirm_payment(response.json['payment_id'],f'ACTUAL-BANK-{i}',shop.app)[0]=='ok'
            assert shop.db.admin_transition_manual_order(oid,'start',shop.admin_id)[0]=='ok'
            assert shop.db.admin_transition_manual_order(oid,'complete',shop.admin_id,note='Evidence')[0]=='ok'
        else:
            endpoint='/api/netflix/orders/coin' if method=='coin' else '/api/netflix/payments'
            response=client.post(endpoint,headers=headers,json={'plan':'1m','idempotency_key':f'actual-key-{i}'})
            assert response.status_code==201,response.json
            oid=response.json['order']['id']
            if method=='qr':
                assert shop.payments.confirm_payment(response.json['payment']['payment_id'],f'ACTUAL-KEY-BANK-{i}')[0]=='ok'
            job=shop.storage.claim_job()
            assert job and job['order_id']==oid
            assert shop.storage.complete_job(job['id'],job['lease_token'],{},'offline-encrypted-key')
        ids.append(oid)
    # Source APIs forbid initiating a refund after delivery. Simulate a persisted
    # later chargeback/reconciliation without changing that purchase policy.
    table='activation_orders' if source=='activation' else 'netflix_orders'
    shop.db.get_conn().execute(f"UPDATE {table} SET status='refunded' WHERE id=?",(ids[0],))
    state=ref.dashboard(shop.user_id)
    assert (state['completed_cycles'],state['progress'],state['available_months'])==(1,0,11)


def test_rolled_back_completion_has_no_durable_reward_event(shop):
    ref=configure(shop)
    uid=buyer(shop,ref)
    oid=order(shop,uid,status='processing')
    conn=shop.db.get_conn()
    before=conn.execute('SELECT COUNT(*) FROM referral_source_events').fetchone()[0]
    conn.execute('BEGIN IMMEDIATE')
    conn.execute("UPDATE activation_orders SET status='completed' WHERE id=?",(oid,))
    assert conn.execute('SELECT COUNT(*) FROM referral_source_events').fetchone()[0]==before+1
    conn.execute('ROLLBACK')
    assert conn.execute('SELECT COUNT(*) FROM referral_source_events').fetchone()[0]==before
    assert ref.dashboard(shop.user_id)['qualified_count']==0


def test_recovery_moving_wallet_proof_invalidates_original_order(shop):
    ref=configure(shop)
    uid=buyer(shop,ref)
    oid=order(shop,uid)
    assert ref.dashboard(shop.user_id)['progress']==1
    shop.db.get_conn().execute("UPDATE wallet_transactions SET reference_id='other' WHERE type='purchase' AND user_id=? AND reference_id=?",(uid,str(oid)))
    assert ref.dashboard(shop.user_id)['progress']==0


@pytest.mark.parametrize('recapture',['restart','payment_write'])
def test_paused_purchase_never_becomes_eligible_on_resume_or_recapture(shop,recapture):
    ref=configure(shop)
    uid=buyer(shop,ref)
    ref.configure({'enabled':False},shop.admin_id)
    oid=order(shop,uid,method='qr')
    assert ref.dashboard(shop.user_id)['qualified_count']==0
    ref.configure({'enabled':True},shop.admin_id)
    assert ref.dashboard(shop.user_id)['qualified_count']==0
    if recapture=='restart':
        ref.migrate(shop.db.get_conn())
    else:
        shop.db.get_conn().execute('UPDATE payment_orders SET updated_at=? WHERE user_id=?',(time.time(),uid))
    assert ref.dashboard(shop.user_id)['qualified_count']==0
    order(shop,uid)
    assert ref.dashboard(shop.user_id)['qualified_count']==1
    assert shop.db.get_conn().execute('SELECT order_id FROM referral_qualifications WHERE user_id=?',(uid,)).fetchone()['order_id']!=oid


@pytest.mark.parametrize('months',[1,3,6,12])
def test_redemption_packages_hold_and_consume_selected_months(shop,months):
    ref=configure(shop)
    accrue(shop,ref,12)
    request=ref.redeem(shop.user_id,'recipient','selected-package',months=months)
    assert request['months']==months
    state=ref.dashboard(shop.user_id)
    assert state['reserved_months']==months and state['available_months']==12-months
    ref.transition(request['id'],'start','Bắt đầu giao',shop.admin_id)
    ref.transition(request['id'],'complete','Đã giao đủ gói tháng đã chọn',shop.admin_id)
    state=ref.dashboard(shop.user_id)
    assert state['used_months']==months and state['reserved_months']==0
    assert state['available_months']==12-months
    assert ref.history(shop.user_id,'redemptions')['items'][0]['months']==months


@pytest.mark.parametrize('months',[0,2,4,7,13,-1,True,False,'3',None,3.0])
def test_redemption_rejects_unsupported_month_packages(shop,months):
    ref=configure(shop)
    accrue(shop,ref,12)
    with pytest.raises(ref.ReferralError,match='invalid_reward_months'):
        ref.redeem(shop.user_id,'recipient','invalid-package',months=months)
    assert ref.dashboard(shop.user_id)['reserved_months']==0


def test_selected_months_are_part_of_redemption_idempotency_payload(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    request=ref.redeem(shop.user_id,'recipient','same-key',months=3)
    assert ref.redeem(shop.user_id,'recipient','same-key',months=3)['id']==request['id']
    with pytest.raises(ref.ReferralError,match='idempotency_conflict'):
        ref.redeem(shop.user_id,'recipient','same-key',months=6)


def test_package_rejection_returns_all_held_months(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    request=ref.redeem(shop.user_id,'recipient','six-month-package',months=6)
    ref.transition(request['id'],'reject','Chưa giao, trả lại đủ tháng',shop.admin_id)
    state=ref.dashboard(shop.user_id)
    assert state['available_months']==12 and state['reserved_months']==0
    entries=ref.history(shop.user_id,'ledger')['items']
    assert next(row for row in entries if row['kind']=='reserve')['months']==-6
    assert next(row for row in entries if row['kind']=='release_hold')['months']==6


def test_redemption_package_requires_sufficient_balance(shop):
    ref=configure(shop)
    accrue(shop,ref,12)
    request=ref.redeem(shop.user_id,'recipient','use-six',months=6)
    ref.transition(request['id'],'start','Bắt đầu',shop.admin_id)
    ref.transition(request['id'],'complete','Đã giao sáu tháng',shop.admin_id)
    with pytest.raises(ref.ReferralError,match='insufficient_months'):
        ref.redeem(shop.user_id,'recipient','not-enough-for-twelve',months=12)


@pytest.mark.parametrize('months',[1,3,6,12])
def test_customer_api_preserves_selected_redemption_months(shop,months):
    ref=configure(shop)
    accrue(shop,ref,12)
    from locket.referral_routes import bp
    shop.app.register_blueprint(bp)
    response=shop.client.post('/api/referrals/redemptions',headers=shop.headers,
        json={'recipient':'recipient','idempotency_key':'selected-http-package','months':months})
    assert response.status_code==200
    assert response.json['redemption']['months']==months
    assert ref.dashboard(shop.user_id)['reserved_months']==months
