import time
import pytest
from netflix_test_support import shop


def coupon(shop, **kwargs):
    return shop.db.create_coupon('PUBLIC20', 'Catalog offer', 'percent', 20,
        product_codes=['1m'], show_on_catalog=True, **kwargs)


def test_published_coupon_requires_target_and_forces_one_use(shop):
    with pytest.raises(ValueError):
        shop.db.create_coupon('EMPTY20', 'Empty', 'percent', 20, show_on_catalog=True)
    c = coupon(shop, usage_limit_per_user=9)
    assert c['usage_limit_per_user'] == 1
    assert c['applicable_product_codes'] == ['1m']
    assert c['show_on_catalog'] == 1
    shop.db.update_coupon(c['id'], usage_limit_per_user=8)
    assert shop.db.get_coupon_by_id(c['id'])['usage_limit_per_user'] == 1
    with pytest.raises(ValueError):
        shop.db.update_coupon(c['id'], product_codes=[])


def test_key_coupon_coin_snapshot_replay_and_global_limit(shop):
    c = coupon(shop)
    body = dict(plan='1m', idempotency_key='discount-buy', coupon_code=' public20 ')
    first = shop.client.post('/api/netflix/orders/coin', headers=shop.headers, json=body)
    assert first.status_code == 201, first.get_json()
    order = first.get_json()['order']
    assert order['amount_vnd'] == 8000
    saved = shop.storage.get_order(order['id'])
    assert saved['original_price_vnd_snapshot'] == 10000
    assert saved['coupon_code_snapshot'] == 'PUBLIC20'
    replay = shop.client.post('/api/netflix/orders/coin', headers=shop.headers, json={**body, 'coupon_code':'PUBLIC20'})
    assert replay.status_code == 200
    conflict = shop.client.post('/api/netflix/orders/coin', headers=shop.headers, json={**body, 'coupon_code':None})
    assert conflict.status_code == 409
    second = shop.client.post('/api/netflix/orders/coin', headers=shop.headers, json={**body, 'idempotency_key':'another-order'})
    assert second.status_code == 400
    assert second.get_json()['error_code'] == 'USER_LIMIT_REACHED'
    row = shop.db.get_conn().execute('SELECT * FROM coupon_redemptions WHERE coupon_id=?', (c['id'],)).fetchone()
    assert row['key_order_id'] == order['id'] and row['status'] == 'redeemed'


def test_review_binds_coupon_price_and_requires_reconfirmation(shop):
    c = coupon(shop)
    payload = dict(source='keyshop', method='coin', plan='1m', coupon_code='PUBLIC20')
    preview = shop.client.post('/api/checkout/review', headers=shop.headers, json=payload)
    assert preview.status_code == 200, preview.get_json()
    review = preview.get_json()['review']
    assert review['total_coin'] == 8 and review['coupon_code'] == 'PUBLIC20'
    shop.db.update_coupon(c['id'], discount_value=30)
    buy = shop.client.post('/api/netflix/orders/coin', headers=shop.headers,
        json={**payload, 'review_token':review['review_token'], 'idempotency_key':'changed-order'})
    assert buy.status_code == 409 and buy.get_json()['error_code'] == 'PURCHASE_REVIEW_CHANGED'


def test_qr_coupon_reservation_cancel_renew_and_redeem(shop):
    c = coupon(shop)
    payload = dict(plan='1m', coupon_code='PUBLIC20', idempotency_key='qr-discount')
    first = shop.client.post('/api/netflix/payments', headers=shop.headers, json=payload)
    assert first.status_code == 201, first.get_json()
    payment = first.get_json()['payment']
    assert payment['amount_vnd'] == 8000
    second = shop.client.post('/api/netflix/payments', headers=shop.headers, json={**payload,'idempotency_key':'held-order'})
    assert second.status_code == 400
    renewed = shop.renew(payment)
    assert renewed['amount_vnd'] == 8000
    assert shop.payments.confirm_payment(renewed['payment_id'], 'OFFLINE-DISCOUNT')[0] == 'ok'
    row = shop.db.get_conn().execute('SELECT * FROM coupon_redemptions WHERE coupon_id=?', (c['id'],)).fetchone()
    assert row['status'] == 'redeemed'


def test_legacy_coupon_private_and_not_key_eligible(shop):
    c = shop.db.create_coupon('PRIVATE20','Private','percent',20,usage_limit_per_user=3)
    assert c['show_on_catalog'] == 0
    from locket import coupon_service
    ok, _, _, error, _ = coupon_service.validate_and_quote_coupon(shop.db.get_conn(),'PRIVATE20',None,shop.user_id,product_code='1m')
    assert not ok and error == 'plan_not_eligible'


def test_admin_targets_publication_and_personalized_offers(shop):
    # Register only the production route under test; full public blueprint has unrelated dependencies.
    from locket.public.routes import coupon_offers
    shop.app.add_url_rule('/api/coupons/offers',view_func=coupon_offers)
    admin, headers = shop.authenticated_client(shop.admin_id)
    target = admin.get('/api/admin/coupons/targets', headers=headers)
    assert target.status_code == 200
    assert target.get_json()['products'][0]['product_type'] == 'netflix'
    created = admin.post('/api/admin/coupons',headers=headers,json={
        'code':'PUBLIC20','name':'Published','discount_type':'percent','discount_value':20,
        'product_codes':['1m'],'show_on_catalog':True,'usage_limit_per_user':9})
    assert created.status_code == 201, created.get_json()
    assert created.get_json()['coupon']['usage_limit_per_user'] == 1
    shop.db.create_coupon('PRIVATE20','Private','percent',20,product_codes=['1m'])
    response = shop.client.get('/api/coupons/offers',headers=shop.headers)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    offers = response.get_json()['offers']
    assert len(offers) == 1 and offers[0]['code'] == 'PUBLIC20'
    assert offers[0]['target_type'] == 'key' and offers[0]['final_coin'] == 8
    assert 'PRIVATE20' not in response.get_data(as_text=True)
    assert shop.app.test_client().get('/api/coupons/offers').status_code == 401


def test_expiring_qr_releases_coupon_immediately(shop):
    c = coupon(shop)
    first = shop.client.post('/api/netflix/payments',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'expire-discount'}).get_json()
    shop.expire(first['payment']['payment_id'])
    shop.storage.expire_pending_payments()
    row = shop.db.get_conn().execute('SELECT status FROM coupon_redemptions WHERE coupon_id=?',(c['id'],)).fetchone()
    assert row['status'] == 'released'
    retry = shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'after-expiry'})
    assert retry.status_code == 201, retry.get_json()


def test_cross_pro_gold_netflix_once_and_product_only_never_activation(shop):
    from locket import coupon_service
    from locket.catalog_coupons import offers
    pid = shop.db.create_plan(name='Pro 6 in 1',slug='pro-coupon-fixture',
        activation_provider='manual_locket_pro',duration_days=30,price_vnd=20000)
    gold = dict(plan='locket-coupon-30d',product='locket',days=30,price=5000,stock=5,available=True)
    shop.storage.sync_catalog([*shop.products,gold])
    shop.storage.set_product(gold['plan'],display_name='Gold',retail_price_vnd=15000,is_enabled=True)
    c = shop.db.create_coupon('ALL20','Across catalog','percent',20,plan_ids=[pid],
        product_codes=['1m',gold['plan']],show_on_catalog=True)
    only = coupon(shop)
    conn=shop.db.get_conn()
    assert coupon_service.validate_and_quote_coupon(conn,'PUBLIC20',pid,shop.user_id)[3] == 'plan_not_eligible'
    user=dict(conn.execute('SELECT * FROM users WHERE id=?',(shop.user_id,)).fetchone())
    with shop.app.app_context():
        all_offers=[o for o in offers(conn,user) if o['coupon_id']==c['id']]
        assert {o['target_type'] for o in all_offers} == {'plan','key'}
        assert len(all_offers)==3
    # An activation purchase consumes the same account-wide coupon quota.
    coupon_service.record_coin_redemption(conn,c['id'],shop.user_id,None,20000,4000,16000)
    for code in ('1m',gold['plan']):
        assert coupon_service.validate_and_quote_coupon(conn,'ALL20',None,shop.user_id,product_code=code)[3] == 'user_limit_reached'
    with shop.app.app_context():
        assert not [o for o in offers(conn,user) if o['coupon_id']==c['id']]


def test_offers_schedule_stock_quota_expired_hold_and_maintenance(shop):
    from locket.catalog_coupons import offers
    from locket import coupon_service, site_settings
    c=coupon(shop,usage_limit_total=1)
    conn=shop.db.get_conn();user=dict(conn.execute('SELECT * FROM users WHERE id=?',(shop.user_id,)).fetchone())
    with shop.app.app_context():
        assert len(offers(conn,user))==1
        shop.db.update_coupon(c['id'],starts_at=time.time()+3600)
        assert offers(conn,user)==[]
        shop.db.update_coupon(c['id'],starts_at=None,ends_at=time.time()-1)
        assert offers(conn,user)==[]
        shop.db.update_coupon(c['id'],ends_at=None)
        coupon_service.reserve_coupon_for_payment(conn,c['id'],shop.other_id,None,None,10000,2000,8000,now=time.time()-1000,ttl_seconds=1)
        assert len(offers(conn,user))==1
        conn.execute("UPDATE coupon_redemptions SET expires_at=? WHERE coupon_id=?",(time.time()+100,c['id']))
        assert offers(conn,user)==[]
        conn.execute("UPDATE coupon_redemptions SET status='released' WHERE coupon_id=?",(c['id'],))
        conn.execute("UPDATE netflix_products SET provider_stock=0 WHERE plan_code='1m'")
        assert offers(conn,user)==[]
        conn.execute("UPDATE netflix_products SET provider_stock=1 WHERE plan_code='1m'")
        with __import__('unittest.mock',fromlist=['patch']).patch.object(site_settings,'get_maintenance',return_value={'enabled':True,'allow_admin':False}):
            assert offers(conn,user)==[]


def test_discount_preserves_unit_price_and_returns_customer_snapshots(shop):
    coupon(shop)
    response=shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'unit-price-snapshot'})
    order=response.get_json()['order']
    assert order['unit_price_vnd']==10000
    assert order['original_price_vnd_snapshot']==10000
    assert order['discount_vnd_snapshot']==2000
    assert order['coupon_code_snapshot']=='PUBLIC20'


def test_no_coupon_legacy_fingerprint_is_unchanged_and_blank_replays(shop):
    import hashlib,json
    payload={'plan':'1m','idempotency_key':'legacy-no-coupon'}
    response=shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json=payload)
    assert response.status_code==201
    saved=shop.storage.get_order(response.get_json()['order']['id'])
    expected=hashlib.sha256(json.dumps({'plan':'1m','method':'coin'},sort_keys=True).encode()).hexdigest()
    assert saved['idempotency_hash']==expected
    for blank in ('',None,'   '):
        assert shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={**payload,'coupon_code':blank}).status_code==200


def test_published_coupon_concurrent_gold_and_netflix_only_one_purchase(shop):
    from concurrent.futures import ThreadPoolExecutor
    import threading
    gold=dict(plan='locket-race-30d',product='locket',days=30,price=5000,stock=5,available=True)
    shop.storage.sync_catalog([*shop.products,gold])
    shop.storage.set_product(gold['plan'],display_name='Gold',retail_price_vnd=15000,is_enabled=True)
    c=shop.db.create_coupon('RACE20','Race','percent',20,product_codes=['1m',gold['plan']],show_on_catalog=True)
    barrier=threading.Barrier(2)
    def buy(code):
        try:
            barrier.wait(timeout=5)
            return shop.storage.checkout(shop.user_id,code,'coin','race-'+code,before_create=lambda:None,coupon_code=c['code'])[0]
        finally:
            shop.db.close_conn()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(buy,['1m',gold['plan']]))
    assert sorted(results)==['ok','user_limit_reached']
    assert shop.db.get_conn().execute('SELECT COUNT(*) FROM coupon_redemptions WHERE coupon_id=?',(c['id'],)).fetchone()[0]==1


def test_coupon_definitive_failure_refunds_actual_coins_once(shop):
    coupon(shop)
    created=shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'discount-refund'}).get_json()['order']
    job=shop.storage.claim_job()
    assert shop.storage.fail_job(job,'supplier-reject','Offline rejection',disposition='fail')
    assert not shop.storage.fail_job(job,'supplier-reject','Offline rejection',disposition='fail')
    conn=shop.db.get_conn()
    refund=conn.execute("SELECT amount_coin FROM wallet_transactions WHERE type='refund' AND reference_id=?",(str(created['id']),)).fetchone()
    assert refund['amount_coin']==8
    assert conn.execute('SELECT balance_coin FROM wallets WHERE user_id=?',(shop.user_id,)).fetchone()[0]==1000


def test_private_targeted_coupon_preserves_configurable_limit(shop):
    c=shop.db.create_coupon('PRIVATE20','Private','percent',20,product_codes=['1m'],usage_limit_per_user=2)
    for index in range(3):
        response=shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
            'plan':'1m','coupon_code':'PRIVATE20','idempotency_key':'private-buy-'+str(index)})
        assert response.status_code==(201 if index<2 else 400),response.get_json()
    assert shop.db.get_coupon_by_id(c['id'])['usage_limit_per_user']==2


@pytest.mark.parametrize('method',['coin','qr'])
def test_discounted_actual_payment_qualifies_referral_and_gifts_do_not_gain_coupons(shop,method):
    from locket import referrals
    pid=shop.db.create_plan(name='Referral reward',slug='coupon-referral-reward',activation_provider='manual_locket_pro',duration_days=30,price_vnd=30000)
    referrals.configure({'enabled':True,'redemption_enabled':True,'reward_plan_id':pid},shop.admin_id)
    uid=shop.db.create_user('discount-ref@example.invalid','discount_ref','Discount ref','unused',referral_code=referrals.dashboard(shop.user_id)['code'])
    shop.db.get_conn().execute('INSERT INTO wallets(user_id,balance_coin,updated_at) VALUES(?,100,?)',(uid,time.time()))
    client,headers=shop.authenticated_client(uid)
    coupon(shop)
    created=client.post('/api/netflix/'+('orders/coin' if method=='coin' else 'payments'),headers=headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'referral-discount-'+method}).get_json()
    oid=created['order']['id']
    if method=='qr':
        assert shop.payments.confirm_payment(created['payment']['payment_id'],'REFERRAL-DISCOUNT-QR')[0]=='ok'
    conn=shop.db.get_conn()
    conn.execute("UPDATE netflix_orders SET status='completed' WHERE id=?",(oid,))
    assert referrals.dashboard(shop.user_id)['qualified_count']==1
    conn.execute("UPDATE netflix_orders SET funding_source='referral' WHERE id=?",(oid,))
    assert referrals.dashboard(shop.user_id)['qualified_count']==0


def test_admin_rejects_invalid_scope_and_can_make_private_without_losing_targets(shop):
    admin,headers=shop.authenticated_client(shop.admin_id)
    c=coupon(shop)
    base={'code':'BAD20','name':'Bad','discount_type':'percent','discount_value':20,'show_on_catalog':True}
    for changes in ({},{'product_codes':['missing']},{'product_codes':['1m'],'show_on_catalog':'true'}):
        response=admin.post('/api/admin/coupons',headers=headers,json={**base,**changes})
        assert response.status_code==400
    response=admin.put('/api/admin/coupons/'+str(c['id']),headers=headers,json={
        'show_on_catalog':False,'usage_limit_per_user':4})
    assert response.status_code==200
    saved=response.get_json()['coupon']
    assert saved['show_on_catalog']==0 and saved['usage_limit_per_user']==4
    assert saved['applicable_product_codes']==['1m']


def test_trial_and_free_plan_coupons_excluded_while_legacy_private_activation_scope_survives(shop):
    from locket import coupon_service
    from locket.catalog_coupons import targets
    trial=shop.db.create_plan(name='Pro trial',slug='coupon-trial',activation_provider='manual_locket_pro',duration_days=1,price_vnd=5000)
    paid=shop.db.create_plan(name='Pro paid',slug='coupon-paid',activation_provider='manual_locket_pro',duration_days=30,price_vnd=20000)
    c=shop.db.create_coupon('PRIVATE20','Private legacy','percent',20)
    conn=shop.db.get_conn()
    assert coupon_service.validate_and_quote_coupon(conn,c['code'],trial,shop.user_id)[3]=='plan_not_eligible'
    assert coupon_service.validate_and_quote_coupon(conn,c['code'],paid,shop.user_id)[0]
    assert trial not in [p['id'] for p in targets(conn)['plans']]
    with pytest.raises(ValueError):
        shop.db.create_coupon('TRIAL20','Trial','percent',20,plan_ids=[trial],show_on_catalog=True)


def test_key_paid_ancestor_redeems_current_coupon_hold(shop):
    c=coupon(shop)
    first=shop.client.post('/api/netflix/payments',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-ancestor'}).get_json()
    latest=shop.renew(shop.renew(first['payment']))
    assert shop.payments.confirm_payment(first['payment']['payment_id'],'COUPON-LATE-ANCESTOR',recover_expired=True)[0]=='ok'
    redemption=shop.db.get_conn().execute('SELECT * FROM coupon_redemptions WHERE coupon_id=?',(c['id'],)).fetchone()
    assert redemption['status']=='redeemed'
    assert redemption['key_order_id']==first['order']['id']
    assert shop.storage.get_order(first['order']['id'])['settled_payment_order_id']==first['payment']['payment_id']


def test_key_renew_cannot_reacquire_coupon_used_after_expiry(shop):
    coupon(shop)
    first=shop.client.post('/api/netflix/payments',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-expire-competition'}).get_json()
    shop.expire(first['payment']['payment_id']);shop.storage.expire_pending_payments()
    competing=shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-reuse-competition'})
    assert competing.status_code==201
    response=shop.client.post('/api/netflix/payments/'+first['payment']['payment_code']+'/renew',headers=shop.headers)
    assert response.status_code==409 and response.get_json()['error_code']=='USER_LIMIT_REACHED'


def test_late_key_receipt_reacquires_released_coupon_when_quota_available(shop):
    c=coupon(shop)
    first=shop.client.post('/api/netflix/payments',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-late-available'}).get_json()
    shop.expire(first['payment']['payment_id']);shop.storage.expire_pending_payments()
    assert shop.payments.confirm_payment(first['payment']['payment_id'],'COUPON-LATE-AVAILABLE',recover_expired=True)[0]=='ok'
    row=shop.db.get_conn().execute('SELECT status FROM coupon_redemptions WHERE coupon_id=?',(c['id'],)).fetchone()
    assert row['status']=='redeemed'


def test_late_key_receipt_cannot_redeem_coupon_already_reused(shop):
    coupon(shop)
    first=shop.client.post('/api/netflix/payments',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-late-unavailable'}).get_json()
    shop.expire(first['payment']['payment_id']);shop.storage.expire_pending_payments()
    assert shop.client.post('/api/netflix/orders/coin',headers=shop.headers,json={
        'plan':'1m','coupon_code':'PUBLIC20','idempotency_key':'coupon-late-reused'}).status_code==201
    assert shop.payments.confirm_payment(first['payment']['payment_id'],'COUPON-LATE-REUSED',recover_expired=True)[0]=='review_needed'
    assert shop.storage.get_job_for_order(first['order']['id']) is None
    payment=shop.db.get_payment_order_by_id(first['payment']['payment_id'])
    assert payment['bank_transaction_id']=='COUPON-LATE-REUSED'


@pytest.mark.parametrize('quota',['personal','global'])
def test_late_pro_receipt_reacquires_shared_coupon_quota_before_redeeming(shop,quota):
    from test_coupon_renewal_guards import prepare, purchase, expire
    from unittest.mock import patch
    pid,c=prepare(shop,**({'usage_limit_total':1} if quota=='global' else {}))
    c=shop.db.update_coupon(c['id'],plan_ids=[pid],product_codes=['1m'],show_on_catalog=True)
    original=purchase(shop,pid,c,shop.user_id,'qr','late-shared-pro')
    expire(shop,original['payment_id'])
    buyer=shop.other_id if quota=='global' else shop.user_id
    client,headers=shop.authenticated_client(buyer)
    shop.db.get_or_create_wallet(buyer)
    shop.db.get_conn().execute('UPDATE wallets SET balance_coin=1000 WHERE user_id=?',(buyer,))
    competing=client.post('/api/netflix/orders/coin',headers=headers,json={
        'plan':'1m','coupon_code':c['code'],'idempotency_key':'shared-late-key-buy'})
    assert competing.status_code==201,competing.get_json()
    with patch.object(shop.payments,'dispatch_paid_activation_order',return_value=('ok',{})) as dispatch:
        status,_=shop.payments.confirm_payment(original['payment_id'],'SHARED-LATE-PRO-'+quota,shop.app,recover_expired=True)
        assert status=='review_needed'
        dispatch.assert_not_called()
    conn=shop.db.get_conn()
    assert conn.execute("SELECT COUNT(*) FROM coupon_redemptions WHERE coupon_id=? AND status='redeemed'",(c['id'],)).fetchone()[0]==1
    payment=shop.db.get_payment_order_by_id(original['payment_id'])
    assert payment['status']=='review_needed' and payment['bank_transaction_id']=='SHARED-LATE-PRO-'+quota


def test_published_activation_targets_only_include_manual_pro_and_private_scope_survives(shop):
    from locket.catalog_coupons import targets, offers
    from locket import coupon_service
    legacy=shop.db.create_plan(name='Legacy activation fixture',slug='published-legacy-excluded',duration_days=30,
        price_vnd=30000)
    pro=shop.db.create_plan(name='Pro fixture',slug='published-manual-pro',duration_days=30,
        price_vnd=30000,activation_provider='manual_locket_pro')
    conn=shop.db.get_conn()
    ids=[p['id'] for p in targets(conn)['plans']]
    assert pro in ids and legacy not in ids
    with pytest.raises(ValueError):
        shop.db.create_coupon('SPOTIFY20','Unsupported published target','percent',20,plan_ids=[legacy],show_on_catalog=True)
    private=shop.db.create_coupon('SPOTIFYPRIVATE','Private compatible','percent',20,plan_ids=[legacy])
    assert coupon_service.validate_and_quote_coupon(conn,private['code'],legacy,shop.user_id)[0]


def test_published_deleted_plan_target_never_becomes_legacy_all_plan_scope(shop):
    from locket import coupon_service
    from locket.catalog_coupons import offers
    target=shop.db.create_plan(name='Target Pro',slug='delete-coupon-target-pro',duration_days=30,
        price_vnd=30000,activation_provider='manual_locket_pro')
    other=shop.db.create_plan(name='Other Pro',slug='delete-coupon-other-pro',duration_days=30,
        price_vnd=40000,activation_provider='manual_locket_pro')
    published=shop.db.create_coupon('TARGET20','Explicit target','percent',20,plan_ids=[target],show_on_catalog=True)
    private=shop.db.create_coupon('LEGACY20','Legacy all activation','percent',20)
    assert shop.db.delete_plan(target)
    conn=shop.db.get_conn()
    assert not shop.db.get_coupon_by_id(published['id'])['applicable_plan_ids']
    result=coupon_service.validate_and_quote_coupon(conn,published['code'],other,shop.user_id)
    assert not result[0] and result[3]=='plan_not_eligible'
    assert coupon_service.validate_and_quote_coupon(conn,private['code'],other,shop.user_id)[0]
    user=dict(conn.execute('SELECT * FROM users WHERE id=?',(shop.user_id,)).fetchone())
    with shop.app.app_context():
        assert offers(conn,user)==[]


def test_key_redemption_lookup_has_idempotent_index(shop):
    from locket.catalog_coupons import migrate
    conn=shop.db.get_conn()
    indexes=conn.execute('PRAGMA index_list(coupon_redemptions)').fetchall()
    indexed_columns=[[r['name'] for r in conn.execute('PRAGMA index_info('+index['name']+')')] for index in indexes]
    assert ['key_order_id'] in indexed_columns
    migrate(conn)
    migrate(conn)
    assert conn.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_coupon_redemptions_key_order'").fetchone()[0]==1
