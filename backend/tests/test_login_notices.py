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


@pytest.mark.parametrize('kind',['inactive','expired','future','minimum','total_limit','scope','zero_discount','out_of_stock'])
def test_ineligible_coupon_not_advertised(notices,kind):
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
        s.db.get_conn().execute("UPDATE plans SET activation_provider='manual_locket' WHERE id=?",(other,))
        changes['plan_ids']=[other]
    if kind=='zero_discount':s.db.get_conn().execute('UPDATE plans SET price_vnd=5000 WHERE id=?',(pid,))
    if kind=='out_of_stock':s.db.get_conn().execute("UPDATE plans SET inventory_status='out_of_stock' WHERE id=?",(pid,))
    c=coupon(s,**changes)
    if kind=='total_limit':
        s.db.get_conn().execute("INSERT INTO coupon_redemptions(coupon_id,user_id,status,original_price_vnd,discount_vnd,final_price_vnd,created_at) VALUES(?,?,'redeemed',30000,3000,27000,?)",(c['id'],s.other_id,now.timestamp()))
    cfg=config(s);cfg['ordinary']['coupon_id']=c['id']
    result=s.notices.resolve_notice(cfg,s.user,now=now)
    assert result['notice']['coupon'] is None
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
