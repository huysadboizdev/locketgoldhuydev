"""Login notices read local settings/coupons only; no purchases or provider calls."""
from copy import deepcopy
from datetime import datetime
import time
from unittest.mock import patch

import pytest
from netflix_test_support import shop


@pytest.fixture
def notices(shop):
    from locket.public import bp
    from locket import login_notices, site_settings
    shop.app.register_blueprint(bp)
    shop.notices = login_notices
    shop.settings = site_settings
    shop.admin_client, shop.admin_headers = shop.authenticated_client(shop.admin_id)
    shop.user = dict(shop.db.get_conn().execute('SELECT * FROM users WHERE id=?',(shop.user_id,)).fetchone())
    with patch('requests.sessions.Session.request', side_effect=AssertionError('network forbidden')):
        yield shop


def config(shop):
    result = shop.notices.default_config()
    result['enabled'] = True
    return result


def at(value):
    return datetime.fromisoformat(value)


def state(shop):
    conn = shop.db.get_conn()
    return {table:[tuple(row) for row in conn.execute('SELECT * FROM '+table)] for table in
        ('site_settings','coupon_redemptions','payment_orders','activation_orders','wallets')}


def pro(shop):
    return shop.db.create_plan(name='Notice Pro',slug='notice-pro',duration_days=30,price_vnd=30000,
        activation_provider='manual_locket_pro',ios_fulfillment_mode='manual_contact')


def coupon(shop, **changes):
    return shop.db.create_coupon(code='NOTICE10',name='Notice coupon',discount_type='percent',
        discount_value=10,**changes)


def test_defaults_disabled_and_public_only_metadata(notices):
    s=notices
    result=s.client.get('/api/me/login-notice',headers=s.headers)
    assert result.status_code==200 and result.get_json()['notice'] is None
    assert result.headers['Cache-Control']=='no-store'
    public=s.settings.public_view()['login_notice']
    assert public=={'enabled':False,'revision':1}
    assert set(s.settings.get_login_notice()['events'])==set(s.notices.seasonal.EVENT_IDS)


def test_settings_revision_and_legacy_preserved(notices):
    s=notices
    before=s.settings.get_popup()
    cfg=config(s)
    first=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json=cfg)
    assert first.status_code==200,first.get_json()
    saved=first.get_json()['config']
    assert saved['revision']==2
    same=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json=saved)
    assert same.get_json()['config']['revision']==2
    assert s.settings.get_popup()==before
    assert s.settings.public_view()['login_notice']=={'enabled':True,'revision':2}


def test_auth_and_admin_not_automatic(notices):
    s=notices
    assert s.client.get('/api/me/login-notice').status_code==401
    assert s.client.get('/api/admin/login-notice',headers=s.headers).status_code==403
    s.settings.set_login_notice(config(s))
    assert s.admin_client.get('/api/me/login-notice',headers=s.admin_headers).get_json()['notice'] is None


def test_ordinary_and_event_ignore_visual_override(notices):
    s=notices;cfg=config(s)
    normal=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))
    assert normal['notice']['theme'] is None and 'Buyer' in normal['notice']['title']
    visual=s.settings.get_seasonal_config();visual.update(mode='manual',manual_theme='christmas')
    with patch.object(s.settings,'get_seasonal_config',return_value=visual):
        normal=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))
        assert normal['notice']['theme'] is None
    holiday=s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T12:00:00+07:00'))
    assert holiday['notice']['theme']=='christmas'
    lunar=s.notices.resolve_notice(cfg,s.user,now=at('2027-02-06T12:00:00+07:00'))
    assert lunar['notice']['theme']=='tet'


def test_manual_schedule_priority_and_fallback(notices):
    s=notices;cfg=config(s)
    cfg['manual'].update(enabled=True,title='Manual {name}',start_at='2026-12-19T00:00:00+07:00',end_at='2026-12-21T00:00:00+07:00')
    active=s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T00:00:00+07:00'))
    assert active['notice']['id'].startswith('manual')
    ended=s.notices.resolve_notice(cfg,s.user,now=at('2026-12-21T00:00:00+07:00'))
    assert ended['notice']['theme']=='christmas'


def test_coupon_eligibility_read_only_and_no_user_quota_mutation(notices):
    s=notices;pid=pro(s);c=coupon(s,usage_limit_per_user=1,plan_ids=[pid])
    cfg=config(s);cfg['ordinary']['coupon_id']=c['id']
    before=state(s)
    result=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))
    offer=result['notice']['coupon']
    assert offer['eligible_plan_ids']==[pid] and offer['code']=='NOTICE10'
    assert state(s)==before
    s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at) VALUES(?,?,'redeemed',30000,3000,27000,?)",(c['id'],s.user_id,time.time()))
    after=state(s)
    assert s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))['notice']['coupon'] is None
    assert state(s)==after
    cfg['ordinary']['coupon_required']=True
    assert s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))['notice'] is None


def test_coupon_year_and_retired_plan_scope(notices):
    s=notices;pro(s);c=coupon(s)
    cfg=config(s);cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    assert s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T00:00:00+07:00'))['notice']['coupon']
    assert s.notices.resolve_notice(cfg,s.user,now=at('2027-12-20T00:00:00+07:00'))['notice']['coupon'] is None
    s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket'")
    assert s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T00:00:00+07:00'))['notice']['coupon'] is None


@pytest.mark.parametrize('change',[{'enabled':'yes'},{'revision':0},{'events':{'unknown':{}}},
    {'ordinary':{'button_url':'javascript:alert(1)','button_text':'Open'}},
    {'manual':{'start_at':'2026-12-20T00:00:00'}}, {'ordinary':{'coupon_id':True}}])
def test_strict_validation(notices,change):
    s=notices;cfg=config(s)
    for k,v in change.items():
        if isinstance(v,dict):cfg[k].update(v)
        else:cfg[k]=v
    response=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json=cfg)
    assert response.status_code==400,response.get_json()


def test_preview_disabled_config_no_writes_and_forced_unavailable(notices):
    s=notices;pid=pro(s);c=coupon(s,plan_ids=[pid])
    cfg=s.notices.default_config();cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    before=state(s)
    with patch.object(s.notices,'current_time',return_value=at('2026-12-20T12:00:00+07:00')):
        response=s.admin_client.post('/api/admin/login-notice/preview',headers=s.admin_headers,
            json={'config':cfg,'scene':'christmas','coupon_scenario':'unavailable'})
    assert response.status_code==200,response.get_json()
    assert response.get_json()['notice']['theme']=='christmas'
    assert response.get_json()['notice']['coupon'] is None
    assert state(s)==before


@pytest.mark.parametrize('public',[False,True])
@pytest.mark.parametrize('kind',['inactive','expired','future','minimum','total_limit','scope','zero_discount','out_of_stock'])
def test_ineligible_coupon_not_advertised(notices,kind,public):
    s=notices;pid=pro(s)
    changes={}
    now=at('2026-04-15T12:00:00+07:00')
    if kind=='inactive':changes['is_active']=False
    if kind=='expired':changes['ends_at']=now.timestamp()-1
    if kind=='future':changes['starts_at']=now.timestamp()+1
    if kind=='minimum':changes['min_order_vnd']=50000
    if kind=='total_limit':changes['usage_limit_total']=1
    if kind=='scope':
        other=s.db.create_plan(name='Other',slug='notice-other',duration_days=1,price_vnd=30000,activation_provider='manual_locket_pro')
        changes['plan_ids']=[other]
    if kind=='out_of_stock':s.db.get_conn().execute("UPDATE plans SET inventory_status='out_of_stock' WHERE id=?",(pid,))
    if public:changes.setdefault('plan_ids',[pid])
    c=coupon(s,show_on_catalog=public,**changes)
    if kind=='scope':s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?",(other,))
    if kind=='zero_discount':s.db.get_conn().execute('UPDATE plans SET price_vnd=5000 WHERE id=?',(pid,))
    if kind=='total_limit':
        s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at) VALUES(?,?,'redeemed',30000,3000,27000,?)",(c['id'],s.other_id,now.timestamp()))
    cfg=config(s);cfg['ordinary']['coupon_id']=None if public else c['id']
    result=s.notices.resolve_notice(cfg,s.user,now=now)
    assert result['notice']['coupon'] is None
    assert result['notice']['coupons']==[]
    assert result['server_now']==now.isoformat()


def test_expired_reservation_not_swept_when_resolving(notices):
    s=notices;pro(s);c=coupon(s,usage_limit_total=1)
    now=at('2026-04-15T12:00:00+07:00')
    s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at,expires_at) VALUES(?,?,'reserved',30000,3000,27000,?,?)",(c['id'],s.other_id,now.timestamp()-100,now.timestamp()-1))
    cfg=config(s);cfg['ordinary']['coupon_id']=c['id']
    before=state(s)
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice']['coupon']
    assert state(s)==before


def test_priority_follows_calendar_and_disabled_notice_falls_back(notices):
    s=notices;cfg=config(s)
    calendar=s.settings.get_seasonal_config()
    next(e for e in calendar['events'] if e['id']=='christmas')['days_before']=60
    with patch.object(s.settings,'get_seasonal_config',return_value=calendar):
        result=s.notices.resolve_notice(cfg,s.user,now=at('2026-10-20T00:00:00+07:00'))
        assert result['notice']['theme']=='vietnam_women'
    cfg['events']['christmas']['enabled']=False
    assert s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T00:00:00+07:00'))['notice']['theme'] is None


def test_event_coupon_uses_anchor_year_across_new_year_boundary(notices):
    s=notices;pro(s);c=coupon(s)
    cfg=config(s);cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    calendar=s.settings.get_seasonal_config()
    next(e for e in calendar['events'] if e['id']=='christmas')['days_after']=15
    with patch.object(s.settings,'get_seasonal_config',return_value=calendar):
        result=s.notices.resolve_notice(cfg,s.user,now=at('2027-01-03T00:00:00+07:00'))
    assert result['notice']['theme']=='christmas' and result['notice']['coupon']


def test_customer_endpoint_personalized_and_read_only(notices):
    s=notices;pro(s);c=coupon(s)
    cfg=config(s);cfg['ordinary']['coupon_id']=c['id'];s.settings.set_login_notice(cfg)
    before=state(s)
    with patch.object(s.notices,'current_time',return_value=at('2026-04-15T12:00:00+07:00')):
        first=s.client.get('/api/me/login-notice',headers=s.headers)
        second=s.client.get('/api/me/login-notice',headers=s.headers)
    assert first.get_json()==second.get_json()
    assert first.get_json()['notice']['coupon']['code']=='NOTICE10'
    assert state(s)==before
    public=s.settings.public_view()['login_notice']
    assert 'ordinary' not in public and 'events' not in public


@pytest.mark.parametrize('body',[{'ordinary':{'coupon_id':2147483647}}, {'manual':{'start_at':'2026-12-22T00:00:00+07:00','end_at':'2026-12-21T00:00:00+07:00'}}, {'ordinary':{'button_text':'Open','button_url':'//evil.invalid'}}, {'ordinary':{'title':'x'*121}}, {'ordinary':{'coupon_year':True}}])
def test_invalid_config_does_not_write(notices,body):
    s=notices;before=state(s)
    response=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json=body)
    assert response.status_code==400
    assert state(s)==before


def test_partial_save_and_disabled_preview_do_not_publish(notices):
    s=notices
    response=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json={'ordinary':{'message':'New ordinary message'}})
    assert response.status_code==200 and response.get_json()['config']['enabled'] is False
    assert response.get_json()['config']['revision']==2
    before=state(s)
    draft=response.get_json()['config'];draft['enabled']=True
    preview=s.admin_client.post('/api/admin/login-notice/preview',headers=s.admin_headers,json={'config':draft,'scene':'ordinary','coupon_scenario':'eligible'})
    assert preview.status_code==200 and preview.get_json()['notice']['message']=='New ordinary message'
    assert state(s)==before
    assert s.settings.get_login_notice()['enabled'] is False


def test_preview_required_unavailable_does_not_offer_campaign(notices):
    s=notices;cfg=config(s);cfg['events']['christmas']['coupon_required']=True
    response=s.admin_client.post('/api/admin/login-notice/preview',headers=s.admin_headers,
        json={'config':cfg,'scene':'christmas','coupon_scenario':'unavailable'})
    assert response.status_code==200 and response.get_json()['notice'] is None


@pytest.mark.parametrize('change',['disable','ordinary','full_form'])
def test_saved_deleted_coupon_does_not_block_unrelated_settings(notices,change):
    s=notices;pro(s);c=coupon(s)
    cfg=config(s);cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    saved=s.settings.set_login_notice(cfg)
    assert s.db.delete_coupon(c['id'])[0]=='ok'
    if change=='disable':body={'enabled':False}
    elif change=='ordinary':body={'ordinary':{'message':'Updated ordinary greeting'}}
    else:
        body=deepcopy(saved);body['ordinary']['message']='Updated full-form greeting'
    response=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,json=body)
    assert response.status_code==200,response.get_json()
    if change=='disable':assert response.get_json()['config']['enabled'] is False
    else:assert response.get_json()['config']['ordinary']['message']==body['ordinary']['message']
    before=state(s)
    with patch.object(s.notices,'current_time',return_value=at('2026-12-20T12:00:00+07:00')):
        live=s.client.get('/api/me/login-notice',headers=s.headers).get_json()
    assert live['notice'] is None or live['notice']['coupon'] is None
    assert state(s)==before


def test_deleted_coupon_cannot_be_newly_assigned_to_another_template(notices):
    s=notices;c=coupon(s)
    cfg=config(s);cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    s.settings.set_login_notice(cfg);assert s.db.delete_coupon(c['id'])[0]=='ok'
    before=state(s)
    response=s.admin_client.put('/api/admin/login-notice',headers=s.admin_headers,
        json={'ordinary':{'coupon_id':c['id']}})
    assert response.status_code==400 and state(s)==before


def test_preview_saved_deleted_coupon_is_read_only_without_offer(notices):
    s=notices;c=coupon(s)
    cfg=config(s);cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    saved=s.settings.set_login_notice(cfg);assert s.db.delete_coupon(c['id'])[0]=='ok'
    before=state(s)
    response=s.admin_client.post('/api/admin/login-notice/preview',headers=s.admin_headers,
        json={'config':saved,'scene':'christmas','coupon_scenario':'eligible'})
    assert response.status_code==200,response.get_json()
    assert response.get_json()['notice']['coupon'] is None
    assert state(s)==before


def key_products(shop):
    shop.storage.sync_catalog(shop.products + [dict(plan='gold-key', product='locket', days=30,
        name='Gold key', price=12000, stock=5, available=True),
        dict(plan='pro6in1-key', product='locket', days=30,
        name='Pro 6in1', price=12000, stock=5, available=True)])
    for code in ('gold-key', 'pro6in1-key'):
        shop.storage.set_product(code, display_name=shop.storage.get_product(code)['display_name'], retail_price_vnd=30000, is_enabled=True)


def key_notice(shop, codes, **changes):
    c=coupon(shop, product_codes=codes, **changes)
    cfg=config(shop);cfg['ordinary']['coupon_id']=c['id']
    return c,cfg


@pytest.mark.parametrize('codes', [['gold-key'], ['pro6in1-key'], ['1m'], ['1m','gold-key','pro6in1-key']])
def test_explicit_private_product_coupon_notices_are_read_only(notices,codes):
    import sqlite3
    s=notices;key_products(s)
    c,cfg=key_notice(s,codes)
    before=state(s)
    conn=s.db.get_conn()
    def read_only(action,*args):
        return sqlite3.SQLITE_DENY if action in (sqlite3.SQLITE_INSERT,sqlite3.SQLITE_UPDATE,sqlite3.SQLITE_DELETE) else sqlite3.SQLITE_OK
    conn.set_authorizer(read_only)
    try:
        offer=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))['notice']['coupon']
    finally:
        conn.set_authorizer(None)
    assert offer is not None
    assert offer['eligible_plan_ids']==[]
    assert sorted(offer['eligible_products'],key=lambda p:p['plan_code'])==[
        {'plan_code':code,'product_type':'netflix' if code=='1m' else 'locket',
         'name':s.storage.get_product(code)['display_name']} for code in sorted(codes)]
    assert state(s)==before
    assert s.settings.get_login_notice()['enabled'] is False
    assert s.db.get_coupon_by_id(c['id'])['show_on_catalog']==0


def test_mixed_pro_and_key_coupon_preserves_plan_ids_and_private_legacy_scope(notices):
    s=notices;key_products(s);pid=pro(s)
    c,cfg=key_notice(s,['gold-key','1m'],plan_ids=[pid])
    result=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))
    assert result['notice']['coupon']['eligible_plan_ids']==[pid]
    assert {p['plan_code'] for p in result['notice']['coupon']['eligible_products']}=={'gold-key','1m'}
    s.db.get_conn().execute('DELETE FROM coupon_product_rules WHERE coupon_id=?',(c['id'],))
    s.db.get_conn().execute('DELETE FROM coupon_plan_rules WHERE coupon_id=?',(c['id'],))
    offer=s.notices.resolve_notice(cfg,s.user,now=at('2026-04-15T12:00:00+07:00'))['notice']['coupon']
    assert offer['eligible_plan_ids']==[pid] and offer['eligible_products']==[]
    assert 'eligible_products' not in s.settings.public_view()['login_notice']


@pytest.mark.parametrize('public',[False,True])
@pytest.mark.parametrize('kind',['expired','future','stock','unavailable','disabled','price','minimum',
    'zero_discount','total_redeemed','total_reserved','own_redeemed','own_reserved','maintenance',
    'worker','provider_paused','credentials','encryption','service_disabled'])
def test_product_coupon_notice_obeys_live_sale_and_shared_coupon_limits(notices,monkeypatch,kind,public):
    s=notices;key_products(s);now=at('2026-04-15T12:00:00+07:00')
    changes={'usage_limit_total':None if kind.startswith('own_') else 1,'usage_limit_per_user':1}
    if kind=='expired':changes['ends_at']=now.timestamp()-1
    if kind=='future':changes['starts_at']=now.timestamp()+1
    if kind=='minimum':changes['min_order_vnd']=50000
    c,cfg=key_notice(s,['gold-key'],show_on_catalog=public,**changes)
    if public:cfg['ordinary']['coupon_id']=None
    conn=s.db.get_conn()
    updates={'stock':('provider_stock',0),'unavailable':('provider_available',0),
        'disabled':('is_enabled',0),'price':('retail_price_vnd',0),'zero_discount':('retail_price_vnd',5000)}
    if kind in updates:
        field,value=updates[kind]
        if kind=='price':conn.execute("UPDATE netflix_products SET is_enabled=0 WHERE plan_code='gold-key'")
        conn.execute('UPDATE netflix_products SET '+field+'=? WHERE plan_code=?',(value,'gold-key'))
    if kind.startswith(('total_','own_')):
        status=kind.split('_')[1]
        conn.execute('INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at,expires_at) VALUES(?,?,?,30000,3000,27000,?,?)',
            (c['id'],s.user_id if kind.startswith('own_') else s.other_id,status,now.timestamp(),now.timestamp()+100))
    if kind=='maintenance':s.settings.set_maintenance({'enabled':True,'allow_admin':True})
    if kind=='worker':monkeypatch.setenv('NETFLIX_WORKER_ENABLED','0')
    if kind=='service_disabled':monkeypatch.setenv('NETFLIX_ENABLED','0')
    if kind=='credentials':monkeypatch.setenv('LUNAKEY_NETFLIX_API_KEY','')
    if kind=='encryption':monkeypatch.setenv('NETFLIX_KEY_ENCRYPTION_KEY','')
    if kind=='provider_paused':conn.execute('UPDATE netflix_provider_state SET paused=1 WHERE id=1')
    before=state(s)
    notice=s.notices.resolve_notice(cfg,s.user,now=now)['notice']
    assert notice['coupon'] is None and notice['coupons']==[]
    cfg['ordinary']['coupon_required']=True
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice'] is None
    assert state(s)==before


def test_expired_key_reservation_and_admin_maintenance_preview(notices):
    s=notices;key_products(s);c,cfg=key_notice(s,['1m'],usage_limit_total=1)
    now=at('2026-04-15T12:00:00+07:00')
    s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at,expires_at) VALUES(?,?,'reserved',30000,3000,27000,?,?)",
        (c['id'],s.other_id,now.timestamp()-100,now.timestamp()-1))
    before=state(s)
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice']['coupon']
    assert state(s)==before
    s.settings.set_maintenance({'enabled':True,'allow_admin':True})
    admin={**s.user,'id':s.admin_id,'role':'admin'}
    assert s.notices.resolve_notice(cfg,admin,now=now,preview_scene='ordinary')['notice']['coupon']
    s.settings.set_maintenance({'enabled':True,'allow_admin':False})
    assert s.notices.resolve_notice(cfg,admin,now=now,preview_scene='ordinary')['notice']['coupon'] is None


def test_pro_coupon_notice_obeys_maintenance_and_existing_fulfillment_filters(notices):
    s=notices;pid=pro(s);c=coupon(s,plan_ids=[pid]);cfg=config(s)
    cfg['ordinary']['coupon_id']=c['id'];now=at('2026-04-15T12:00:00+07:00')
    s.settings.set_maintenance({'enabled':True,'allow_admin':True})
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice']['coupon'] is None
    s.settings.set_maintenance({'enabled':False})
    s.db.get_conn().execute("UPDATE plans SET supported_platforms='android',android_fulfillment_mode='api' WHERE id=?",(pid,))
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice']['coupon'] is None


def test_private_key_coupon_validation_flat_quote_auth_and_no_writes(notices):
    import sqlite3
    s=notices;key_products(s);c,_=key_notice(s,['gold-key'])
    body={'code':c['code'].lower(),'product_code':'gold-key'}
    assert s.client.post('/api/coupons/validate',json=body).status_code==401
    before=state(s);conn=s.db.get_conn()
    conn.set_authorizer(lambda action,*args: sqlite3.SQLITE_DENY if action in (
        sqlite3.SQLITE_INSERT,sqlite3.SQLITE_UPDATE,sqlite3.SQLITE_DELETE) else sqlite3.SQLITE_OK)
    try:
        response=s.client.post('/api/coupons/validate',headers=s.headers,json=body)
    finally:
        conn.set_authorizer(None)
    assert response.status_code==200,response.get_json()
    result=response.get_json()
    assert response.headers['Cache-Control']=='no-store'
    assert result['valid'] and result['success'] and result['coupon_id']==c['id']
    assert result['show_on_catalog'] is False
    assert result['ends_at'] is None and result['code']==c['code']
    assert result['original_vnd']==30000 and result['discount_vnd']==3000 and result['final_vnd']==27000
    assert result['original_coin']==30 and result['discount_coin']==3 and result['final_coin']==27
    assert result['quote']=={k:result[k] for k in ('original_vnd','discount_vnd','final_vnd','original_coin','discount_coin','final_coin')}
    assert state(s)==before


@pytest.mark.parametrize('target',[{'product_code':'1m'},{'product_code':'missing'},
    {'product_code':None},{'product_code':True},{'product_code':[]},{'product_code':''},
    {'product_code':'gold-key','plan_id':1},{'product_code':'gold-key','plan_id':None}])
def test_key_coupon_validation_rejects_invalid_or_unscoped_targets(notices,target):
    s=notices;key_products(s);c,_=key_notice(s,['gold-key']);before=state(s)
    response=s.client.post('/api/coupons/validate',headers=s.headers,json={'code':c['code'],**target})
    assert response.status_code==400 and response.get_json()['valid'] is False
    assert response.headers['Cache-Control']=='no-store'
    assert state(s)==before


def test_key_coupon_validation_obeys_maintenance_and_provider_readiness(notices,monkeypatch):
    s=notices;key_products(s);c,_=key_notice(s,['gold-key']);body={'code':c['code'],'product_code':'gold-key'}
    monkeypatch.setenv('NETFLIX_WORKER_ENABLED','0')
    response=s.client.post('/api/coupons/validate',headers=s.headers,json=body)
    assert response.status_code==503 and response.get_json()['valid'] is False
    monkeypatch.setenv('NETFLIX_WORKER_ENABLED','1')
    s.settings.set_maintenance({'enabled':True,'allow_admin':True})
    response=s.client.post('/api/coupons/validate',headers=s.headers,json=body)
    assert response.status_code==503 and response.get_json()['error']=='maintenance'


def test_plan_coupon_validation_preserves_existing_flat_contract_without_sweeping(notices):
    s=notices;pid=pro(s);c=coupon(s,plan_ids=[pid],usage_limit_total=1)
    s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at,expires_at) VALUES(?,?,'reserved',30000,3000,27000,?,?)",
        (c['id'],s.other_id,time.time()-100,time.time()-1))
    before=state(s)
    response=s.client.post('/api/coupons/validate',headers=s.headers,json={'code':c['code'],'plan_id':pid})
    assert response.status_code==200,response.get_json()
    assert response.get_json()['valid'] and response.get_json()['final_vnd']==27000
    assert response.headers['Cache-Control']=='no-store'
    assert state(s)==before


def public_coupon(shop, code, **changes):
    return shop.db.create_coupon(code=code,name=code,discount_type='percent',
        discount_value=10,show_on_catalog=True,**changes)


def test_public_coupon_announced_even_without_a_greeting(notices):
    s = notices
    assert not s.settings.public_view()['has_public_coupons']
    offer = public_coupon(s, 'FRESH', plan_ids=[pro(s)])
    assert s.settings.public_view()['has_public_coupons']
    notice = s.client.get('/api/me/login-notice', headers=s.headers).get_json()['notice']
    assert [item['id'] for item in notice['coupons']] == [offer['id']]


def test_ended_coupon_moves_to_paused_filter(notices):
    s = notices
    ended = coupon(s, ends_at=time.time() - 1)
    items, _ = s.db.list_coupons(status_filter='inactive')
    assert ended['id'] in [item['id'] for item in items]
    assert not s.db.get_coupon_by_id(ended['id'])['is_active']


def test_christmas_automatically_includes_public_pro_gold_and_netflix_read_only(notices):
    import sqlite3
    s=notices;key_products(s);pid=pro(s);now=at('2026-12-20T12:00:00+07:00')
    first=public_coupon(s,'PUBLICPRO',plan_ids=[pid],ends_at=now.timestamp()+600)
    second=public_coupon(s,'PUBLICGOLD',product_codes=['gold-key'],ends_at=now.timestamp()+300)
    third=public_coupon(s,'PUBLICNETFLIX',product_codes=['1m'])
    coupon(s,plan_ids=[pid])  # Private codes stay private without explicit attachment.
    cfg=config(s);cfg['events']['christmas']['coupon_required']=True
    before=state(s);conn=s.db.get_conn()
    conn.set_authorizer(lambda action,*args: sqlite3.SQLITE_DENY if action in (
        sqlite3.SQLITE_INSERT,sqlite3.SQLITE_UPDATE,sqlite3.SQLITE_DELETE) else sqlite3.SQLITE_OK)
    try:
        result=s.notices.resolve_notice(cfg,s.user,now=now)
    finally:
        conn.set_authorizer(None)
    notice=result['notice']
    assert notice['theme']=='christmas'
    assert [c['id'] for c in notice['coupons']]==[third['id'],second['id'],first['id']]
    assert notice['coupon']==notice['coupons'][0]
    assert notice['coupons'][2]['eligible_plan_ids']==[pid]
    assert notice['coupons'][1]['eligible_products'][0]['plan_code']=='gold-key'
    assert notice['coupons'][0]['eligible_products'][0]['plan_code']=='1m'
    assert notice['valid_until']==datetime.fromtimestamp(second['ends_at'],s.notices.seasonal.VN).isoformat()
    assert state(s)==before


@pytest.mark.parametrize('private_pin',[False,True])
def test_pinned_coupon_priority_dedup_and_public_coupons_ignore_pin_year(notices,private_pin):
    s=notices;pid=pro(s);cfg=config(s)
    pinned=(coupon(s,plan_ids=[pid]) if private_pin else public_coupon(s,'PINNED',plan_ids=[pid]))
    newest=public_coupon(s,'NEWEST',plan_ids=[pid])
    cfg['events']['christmas'].update(coupon_id=pinned['id'],coupon_year=2026)
    notice=s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T12:00:00+07:00'))['notice']
    assert [c['id'] for c in notice['coupons']]==[pinned['id'],newest['id']]
    assert notice['coupon']==notice['coupons'][0]
    next_year=s.notices.resolve_notice(cfg,s.user,now=at('2027-12-20T12:00:00+07:00'))['notice']
    assert [c['id'] for c in next_year['coupons']]==([newest['id']] if private_pin else [newest['id'],pinned['id']])


def test_automatic_coupons_respect_greeting_admin_preview_and_manual_boundaries(notices):
    s=notices;pid=pro(s);now=at('2026-12-20T12:00:00+07:00');cfg=config(s)
    c=public_coupon(s,'PUBLIC',plan_ids=[pid],ends_at=now.timestamp()+7200)
    cfg['enabled']=False
    assert s.notices.resolve_notice(cfg,s.user,now=now)['notice']['id']=='coupons'
    cfg['enabled']=True
    assert s.notices.resolve_notice(cfg,{**s.user,'role':'admin'},now=now)['notice'] is None
    cfg['events']['christmas'].update(coupon_id=c['id'],coupon_year=2026)
    hidden=s.notices.resolve_notice(cfg,s.user,now=now,preview_scene='christmas',coupon_scenario='unavailable')['notice']
    assert hidden['coupon'] is None and hidden['coupons']==[]
    cfg['manual'].update(enabled=True,start_at='2026-12-20T13:00:00+07:00',end_at='2026-12-20T13:30:00+07:00')
    notice=s.notices.resolve_notice(cfg,s.user,now=now)['notice']
    assert notice['valid_until']==cfg['manual']['start_at']
    notice=s.notices.resolve_notice(cfg,s.user,now=at('2026-12-20T13:00:00+07:00'))['notice']
    assert notice['id']=='manual' and notice['valid_until']==cfg['manual']['end_at']


def test_automatic_coupon_respects_season_transition_and_expired_reservation_read_only(notices):
    s=notices;pid=pro(s);cfg=config(s);now=at('2026-12-25T23:59:00+07:00')
    c=public_coupon(s,'PUBLIC',plan_ids=[pid],usage_limit_total=1,ends_at=now.timestamp()+86400*60)
    s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at,expires_at) VALUES(?,?,'reserved',30000,3000,27000,?,?)",
        (c['id'],s.other_id,now.timestamp()-100,now.timestamp()-1))
    before=state(s)
    notice=s.notices.resolve_notice(cfg,s.user,now=now)['notice']
    assert notice['coupon']['id']==c['id']
    assert at(notice['valid_until'])<datetime.fromtimestamp(c['ends_at'],s.notices.seasonal.VN)
    assert state(s)==before
