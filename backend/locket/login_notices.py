"""Login greetings resolved from the server calendar and read-only coupon quotes.

This module never creates purchases, reserves coupon quota, or contacts providers.
"""
from copy import deepcopy
from datetime import datetime
import re
from urllib.parse import urlsplit

from . import coupon_service, db, seasonal

ICONS = {'info','sparkles','party','warning','help','gift','bell','wrench','shield','success','error','question'}
EVENT_TITLES = {
    'national_day':'Tự hào Việt Nam — Mừng Quốc Khánh',
    'mid_autumn':'Trung thu đoàn viên, trọn vẹn yêu thương',
    'vietnam_women':'Chúc mừng ngày Phụ nữ Việt Nam 20/10',
    'women_day':'Chúc mừng ngày Quốc tế Phụ nữ 8/3',
    'christmas':'Giáng sinh an lành, sẻ chia niềm vui',
    'halloween':'Halloween vui vẻ, ngập tràn bất ngờ',
    'tet':'Chúc mừng năm mới — An khang thịnh vượng',
}
TEMPLATE_FIELDS = {'enabled','title','message','icon','button_text','button_url','coupon_id','coupon_required','coupon_year'}


def current_time():
    return datetime.now(seasonal.VN)


def _template(title, message, *, enabled=True, icon='sparkles'):
    return dict(enabled=enabled,title=title,message=message,icon=icon,
        button_text='Khám phá dịch vụ',button_url='/dashboard?tab=wizard',
        coupon_id=None,coupon_required=False,coupon_year=None)


def default_config():
    return {
        'enabled':False,'revision':1,
        'ordinary':_template('Chào {tên}, mừng bạn quay lại!', 'Chúc bạn một ngày vui vẻ. Chọn dịch vụ phù hợp hoặc mở tinh linh nếu cần hướng dẫn.'),
        'events':{key:_template(title,'Chào {tên}! Cảm ơn bạn đã đồng hành cùng Locket Gold — Huy Dev. Chúc bạn một dịp lễ thật nhiều niềm vui.',icon='party') for key,title in EVENT_TITLES.items()},
        'manual':{**_template('Thông báo dành cho bạn','Chào {tên}, hãy xem thông tin mới từ shop.',enabled=False,icon='bell'),'start_at':None,'end_at':None},
    }


def _date(value, field):
    if value is None:
        return None
    if not isinstance(value,str) or len(value)>64:
        raise ValueError(f'{field} phải là thời gian ISO có múi giờ hoặc null.')
    try:
        parsed=datetime.fromisoformat(value.replace('Z','+00:00'))
        if parsed.tzinfo is None or parsed.utcoffset() is None:
            raise ValueError
        return parsed.astimezone(seasonal.VN)
    except (ValueError,OverflowError):
        raise ValueError(f'{field} phải là thời gian ISO có múi giờ hoặc null.') from None


def _safe_url(value):
    if not isinstance(value,str) or len(value)>500 or re.search(r'[\x00-\x20\x7f\\]',value):
        return False
    if value.startswith('/') and not value.startswith('//'):
        return True
    try:
        parsed=urlsplit(value)
        return parsed.scheme=='https' and bool(parsed.hostname) and not parsed.username and not parsed.password
    except ValueError:
        return False


def _validate_template(patch, base, *, manual=False, event=False, check_coupons=True, allow_missing_existing=False):
    allowed=TEMPLATE_FIELDS | ({'start_at','end_at'} if manual else set())
    if not isinstance(patch,dict) or set(patch)-allowed:
        raise ValueError('Mẫu popup chứa trường không hợp lệ.')
    out={**deepcopy(base),**deepcopy(patch)}
    for field in ('enabled','coupon_required'):
        if type(out[field]) is not bool:
            raise ValueError(f'{field} phải là true/false.')
    for field,limit in (('title',120),('message',2000),('button_text',80),('button_url',500),('icon',30)):
        value=out[field]
        if not isinstance(value,str) or len(value)>limit or any(ord(c)<32 and not(field=='message' and c in '\n\t\r') for c in value):
            raise ValueError(f'{field} không hợp lệ hoặc quá dài.')
        out[field]=value.strip()
    if out['enabled'] and (not out['title'] or not out['message']):
        raise ValueError('Mẫu đang bật cần tiêu đề và nội dung.')
    if out['icon'] not in ICONS:
        raise ValueError('Biểu tượng không hợp lệ.')
    if bool(out['button_text'])!=bool(out['button_url']) or (out['button_url'] and not _safe_url(out['button_url'])):
        raise ValueError('Nút popup cần tên và URL nội bộ hoặc HTTPS hợp lệ.')
    cid=out['coupon_id']
    if cid is not None:
        if type(cid) is not int or not 1<=cid<=2147483647:
            raise ValueError('coupon_id không hợp lệ.')
        # A coupon can be deleted after a template was saved. Preserve that
        # unchanged reference so unrelated edits and the master off switch
        # remain usable; _offer still refuses to advertise a missing coupon.
        unchanged_saved=allow_missing_existing and cid==base['coupon_id']
        if check_coupons and not unchanged_saved and db.get_coupon_by_id(cid) is None:
            raise ValueError('Mã giảm giá được chọn không tồn tại.')
    year=out['coupon_year']
    if year is not None and (type(year) is not int or not 1900<=year<=2099):
        raise ValueError('Năm áp dụng coupon phải từ 1900 đến 2099.')
    if event and cid is not None and year is None:
        out['coupon_year']=current_time().year
    if manual:
        for field in ('start_at','end_at'):
            parsed=_date(out[field],field)
            out[field]=parsed.isoformat() if parsed else None
        if out['start_at'] and out['end_at'] and _date(out['end_at'],'end_at')<=_date(out['start_at'],'start_at'):
            raise ValueError('Thời gian kết thúc phải sau thời gian bắt đầu.')
    return out


def validate_config(payload, current=None, *, check_coupons=True):
    if not isinstance(payload,dict) or set(payload)-{'enabled','revision','ordinary','events','manual'}:
        raise ValueError('Cấu hình popup đăng nhập không hợp lệ.')
    base=deepcopy(current) if current is not None else default_config()
    if 'enabled' in payload:
        if type(payload['enabled']) is not bool:
            raise ValueError('enabled phải là true/false.')
        base['enabled']=payload['enabled']
    if 'revision' in payload and (type(payload['revision']) is not int or not 1<=payload['revision']<=2147483647):
        raise ValueError('revision phải là số nguyên dương.')
    template_options={'check_coupons':check_coupons,'allow_missing_existing':current is not None}
    base['ordinary']=_validate_template(payload.get('ordinary',{}),base['ordinary'],**template_options)
    base['manual']=_validate_template(payload.get('manual',{}),base['manual'],manual=True,**template_options)
    events=payload.get('events',{})
    if not isinstance(events,dict) or set(events)-set(seasonal.EVENT_IDS):
        raise ValueError('Sự kiện không hợp lệ.')
    for key in seasonal.EVENT_IDS:
        base['events'][key]=_validate_template(events.get(key,{}),base['events'][key],event=True,**template_options)
    return base


def normalize_saved(raw):
    """Migrate missing fields without invalidating a saved deleted coupon reference."""
    try:
        config=validate_config(raw,check_coupons=False)
        config['revision']=raw.get('revision',1)
        return config
    except (ValueError,TypeError):
        return default_config()


def _offer(template,user,now,*,year=None,unavailable=False):
    from .checkout_review import activation_sale_block, PurchaseReviewError
    from .netflix import service, storage
    cid=template['coupon_id']
    if unavailable or cid is None or (year is not None and template['coupon_year']!=year):
        return None
    conn=db.get_conn()
    coupon=db.get_coupon_by_id(cid,conn)
    if not coupon:
        return None
    plans=conn.execute("SELECT * FROM plans WHERE is_active=1 AND inventory_status='in_stock' AND activation_provider='manual_locket_pro' AND service_type='locket' ORDER BY id").fetchall()
    eligible=[]
    for plan in plans:
        if not any(plan['supported_platforms'] in ('all',platform) and plan[platform+'_fulfillment_mode']=='manual_contact' for platform in ('ios','android')):
            continue
        try:
            activation_sale_block(dict(plan),user)
        except PurchaseReviewError:
            continue
        valid,_,quote,_,_=coupon_service.validate_and_quote_coupon(conn,coupon['code'],plan['id'],user['id'],now=now.timestamp(),read_only=True)
        if valid and quote['discount_vnd']>0:
            eligible.append(plan['id'])
    products=[]
    # Explicit attachment may opt into private coupons; automatic discovery
    # filters public coupons first. Saved product rules are required for keys.
    targets={r[0] for r in conn.execute('SELECT plan_code FROM coupon_product_rules WHERE coupon_id=?',(cid,))}
    if targets and not service.creation_block(user):
        for product in storage.list_products(sellable_only=True):
            if product['plan_code'] not in targets:
                continue
            valid,_,quote,_,_=coupon_service.validate_and_quote_coupon(conn,coupon['code'],None,user['id'],
                now=now.timestamp(),read_only=True,product_code=product['plan_code'])
            if valid and quote['discount_vnd']>0:
                products.append({'plan_code':product['plan_code'],'product_type':product['product_type'],
                    'name':product['display_name']})
    if not eligible and not products:
        return None
    return {field:coupon[field] for field in ('id','code','name','discount_type','discount_value','max_discount_vnd','min_order_vnd','ends_at')} | {'eligible_plan_ids':eligible,'eligible_products':products}


def resolve_notice(config,user,*,now=None,preview_scene=None,coupon_scenario=None):
    from . import site_settings
    now=current_time() if now is None else now.astimezone(seasonal.VN)
    metadata={'success':True,'server_now':now.isoformat()}
    preview=preview_scene is not None
    if not preview and user.get('role')=='admin':
        return {**metadata,'notice':None,'reason':'admin'}
    if preview and preview_scene not in (*seasonal.EVENT_IDS,'ordinary','manual'):
        raise ValueError('Chế độ xem thử không hợp lệ.')
    if coupon_scenario not in (None,'eligible','unavailable'):
        raise ValueError('Tình huống coupon không hợp lệ.')
    calendar=site_settings.get_seasonal_config()
    calendar['mode']='auto';calendar['override_until']=None
    resolved=seasonal.resolve(calendar,now)
    theme=resolved['active_theme']
    boundary=resolved['next_transition_at']
    candidates=[]
    manual=config['manual']
    if preview:
        if preview_scene=='manual':candidates=[('manual',manual,None,manual['end_at'],None)]
        elif preview_scene=='ordinary':candidates=[('ordinary',config['ordinary'],None,None,None)]
        else:candidates=[(preview_scene,config['events'][preview_scene],preview_scene,None,config['events'][preview_scene]['coupon_year'] or now.year)]
    elif config['enabled']:
        if manual['enabled'] and (not manual['start_at'] or _date(manual['start_at'],'start_at')<=now) and (not manual['end_at'] or now<_date(manual['end_at'],'end_at')):
            candidates.append(('manual',manual,None,manual['end_at'],None))
        if theme:
            event=next(e for e in resolved['events'] if e['id']==theme)
            occurrence=next((w for w in event['occurrences'] if _date(w['start_at'],'start_at')<=now<_date(w['end_at'],'end_at')),None)
            year=_date(occurrence['anchor_at'],'anchor_at').year if occurrence else now.year
            candidates.append((theme,config['events'][theme],theme,boundary,year))
        candidates.append(('ordinary',config['ordinary'],None,boundary,None))
    # Do not use db.list_coupons: that admin listing sweeps reservations.
    # Public offers follow their own live eligibility, independently of the
    # selected greeting's pinned coupon year. Keep newest first after the pin.
    public_offers=[]
    if coupon_scenario!='unavailable':
        for row in db.get_conn().execute(
            '''SELECT id FROM coupons WHERE show_on_catalog=1 AND is_active=1
               AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>?)
               ORDER BY id DESC''', (now.timestamp(), now.timestamp())).fetchall():
            offer=_offer({'coupon_id':row['id'],'coupon_year':None},user,now)
            if offer is not None:
                public_offers.append(offer)
    if public_offers and not preview:
        candidates.append(('coupons', _template('Mã giảm giá dành cho bạn',
            'Chọn mã để xem gói có thể áp dụng.', icon='gift'), None, None, None))
    for key,template,event,until,year in candidates:
        if not template['enabled'] and not preview:
            continue
        # Preview uses an admin id but still checks live coupon rules; it never fabricates a usable offer.
        offer=_offer(template,user,now,year=year,unavailable=coupon_scenario=='unavailable')
        offers=([offer] if offer else [])+[item for item in public_offers if not offer or item['id']!=offer['id']]
        if template['coupon_required'] and not offers:
            continue
        name=str(user.get('display_name') or user.get('username') or 'bạn')[:80]
        name=''.join(c for c in name if ord(c)>=32)
        render=lambda text:text.replace('{tên}',name).replace('{name}',name)
        boundaries=[_date(until,'valid_until')] if until else []
        for item in offers:
            if item['ends_at'] is not None:
                try:boundaries.append(datetime.fromtimestamp(item['ends_at'],seasonal.VN))
                except (ValueError,OverflowError,OSError):pass
        if not preview and manual['enabled'] and manual['start_at'] and _date(manual['start_at'],'start_at')>now:
            boundaries.append(_date(manual['start_at'],'start_at'))
        boundary=min(boundaries).isoformat() if boundaries else None
        return {**metadata,'notice':{'id':key+(':'+str(year) if year else ''),'revision':config['revision'],
            'theme':event,'title':render(template['title']),'message':render(template['message']),
            'icon':template['icon'],'button_text':template['button_text'],'button_url':template['button_url'],
            'coupon':offers[0] if offers else None,'coupons':offers,'valid_until':boundary},**({'preview':True} if preview else {})}
    return {**metadata,'notice':None,'reason':'no_eligible_template',**({'preview':True} if preview else {})}
