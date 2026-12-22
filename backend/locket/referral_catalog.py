"""Referral selection reads only the locally synced, explicitly typed catalog."""
from . import db
from .netflix import service

DAY_MONTHS = {30: 1, 90: 3, 180: 6, 360: 12, 365: 12}


def products():
    ready = service.is_ready()
    result = []
    for p in db.get_conn().execute("SELECT * FROM netflix_products WHERE product_type='locket' AND is_enabled=1 ORDER BY plan_code"):
        months = DAY_MONTHS.get(p['duration_days']) if p['duration_days'] is not None else p['months']
        if months not in (1, 3, 6, 12):
            continue
        result.append(dict(plan_code=p['plan_code'], name=p['display_name'], months=months,
                           duration_days=p['duration_days'], stock=p['provider_stock'],
                           available=bool(ready and p['provider_available'] and p['provider_stock'] > 0)))
    return sorted(result, key=lambda p: (p['months'], p['plan_code']))


def select(plan_code, months):
    from .referrals import ReferralError
    choices = [p for p in products() if p['months'] == months]
    product = next((p for p in choices if p['plan_code'] == plan_code), None)
    if not product:
        raise ReferralError('invalid_reward_product')
    if not product['available']:
        raise ReferralError('reward_product_unavailable', status=409)
    return product
