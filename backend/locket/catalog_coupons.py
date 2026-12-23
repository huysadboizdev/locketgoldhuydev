"""Local catalog targeting, publication, and personalized coupon discovery."""


def migrate(conn):
    from .db import _add_columns_if_missing
    _add_columns_if_missing(conn, 'coupons', {'show_on_catalog':'INTEGER NOT NULL DEFAULT 0 CHECK(show_on_catalog IN (0,1))'})
    _add_columns_if_missing(conn, 'coupon_redemptions', {'key_order_id':'INTEGER REFERENCES netflix_orders(id) ON DELETE SET NULL'})
    conn.execute('CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_key_order ON coupon_redemptions(key_order_id)')
    _add_columns_if_missing(conn, 'netflix_orders', {
        'original_price_vnd_snapshot':'INTEGER', 'discount_vnd_snapshot':'INTEGER NOT NULL DEFAULT 0',
        'coupon_id':'INTEGER', 'coupon_code_snapshot':'TEXT'})
    conn.execute('''CREATE TABLE IF NOT EXISTS coupon_product_rules (
        coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
        plan_code TEXT NOT NULL REFERENCES netflix_products(plan_code),
        PRIMARY KEY(coupon_id,plan_code))''')


def excluded_plan(plan):
    from . import db
    return (db.is_retired_plan(plan) or int(plan.get('price_vnd') or 0) <= 0
            or (plan.get('activation_provider') == 'manual_locket_pro' and int(plan.get('price_vnd') or 0) == 5000)
            or bool(plan.get('is_pro_trial')) or plan.get('plan_code') == 'pro-trial')


def excluded_published_plan(plan):
    return excluded_plan(plan) or plan.get('activation_provider') != 'manual_locket_pro'


def save_targets(conn, coupon_id, product_codes, published, plan_ids):
    if published is not None and type(published) is not bool:
        raise ValueError('show_on_catalog must be boolean')
    if product_codes is not None:
        if not isinstance(product_codes, list) or any(not isinstance(c, str) or not c for c in product_codes):
            raise ValueError('product_codes must be an array of product codes')
        codes = list(dict.fromkeys(product_codes))
        for code in codes:
            row = conn.execute('SELECT * FROM netflix_products WHERE plan_code=?', (code,)).fetchone()
            if not row or not (row['product_type']=='locket' or code in ('1m','3m','6m','12m')):
                raise ValueError('Unknown key product')
        conn.execute('DELETE FROM coupon_product_rules WHERE coupon_id=?', (coupon_id,))
        conn.executemany('INSERT INTO coupon_product_rules(coupon_id,plan_code) VALUES(?,?)',[(coupon_id,c) for c in codes])
    current = conn.execute('SELECT show_on_catalog FROM coupons WHERE id=?',(coupon_id,)).fetchone()[0]
    visible = current if published is None else int(published)
    if visible:
        plans = plan_ids if plan_ids is not None else [r[0] for r in conn.execute('SELECT plan_id FROM coupon_plan_rules WHERE coupon_id=?',(coupon_id,))]
        products = conn.execute('SELECT COUNT(*) FROM coupon_product_rules WHERE coupon_id=?',(coupon_id,)).fetchone()[0]
        if not plans and not products:
            raise ValueError('Published coupons require at least one explicit target')
        for pid in plans:
            plan = dict(conn.execute('SELECT * FROM plans WHERE id=?',(pid,)).fetchone())
            if excluded_published_plan(plan):
                raise ValueError('Published activation targets must be paid manual Pro plans')
        conn.execute('UPDATE coupons SET usage_limit_per_user=1 WHERE id=?',(coupon_id,))
    conn.execute('UPDATE coupons SET show_on_catalog=? WHERE id=?',(visible,coupon_id))


def targets(conn):
    plans = []
    for row in conn.execute('SELECT * FROM plans WHERE is_active=1 ORDER BY id'):
        plan = dict(row)
        if not excluded_published_plan(plan):
            plans.append({'id':plan['id'],'name':plan['name'],'price_vnd':plan['price_vnd'],'price_coin':plan['price_vnd']//1000})
    products = [{'plan_code':r['plan_code'],'name':r['display_name'],'price_vnd':r['retail_price_vnd'],
        'price_coin':r['retail_price_vnd']//1000,'product_type':r['product_type']} for r in conn.execute(
        "SELECT * FROM netflix_products WHERE product_type='locket' OR plan_code IN ('1m','3m','6m','12m') ORDER BY plan_code")]
    return {'plans':plans,'products':products}


def offers(conn, user):
    from . import coupon_service
    from .checkout_review import activation_sale_block, PurchaseReviewError
    from .netflix import service
    result = []
    catalog = targets(conn)
    key_block = service.creation_block(user)
    for coupon in conn.execute('SELECT * FROM coupons WHERE show_on_catalog=1 AND is_active=1').fetchall():
        for kind, items in [('plan',catalog['plans']),('key',catalog['products'])]:
            for item in items:
                pid = item['id'] if kind=='plan' else None
                code = item['plan_code'] if kind=='key' else None
                if kind=='plan':
                    if not conn.execute('SELECT 1 FROM coupon_plan_rules WHERE coupon_id=? AND plan_id=?',(coupon['id'],pid)).fetchone():
                        continue
                    from . import db
                    try:
                        activation_sale_block(db.get_plan_by_id(pid, public=False),user)
                    except PurchaseReviewError:
                        continue
                elif key_block:
                    continue
                ok, _, quote, _, _ = coupon_service.validate_and_quote_coupon(conn,coupon['code'],pid,user['id'],read_only=True,product_code=code)
                if ok:
                    result.append({'coupon_id':coupon['id'],'code':coupon['code'],'name':coupon['name'],
                        'target_type':kind, **({'plan_id':pid} if pid else {'plan_code':code}),
                        'discount_type':coupon['discount_type'],'discount_value':coupon['discount_value'],
                        **quote,'ends_at':coupon['ends_at']})
    return result


def prepare_coupon_payment(conn, payment, now, *, manual_override=False):
    """Reacquire coupon quota across activation and key purchases before settlement.

    Called under the payment write lock. A receipt with a reused coupon remains
    visible for reconciliation without dispatching another discounted purchase.
    """
    if not payment['coupon_id']:
        return True
    if payment['service_type'] == 'netflix':
        from .netflix.storage import _order_for_payment_tx
        order = _order_for_payment_tx(conn,payment['id'],payment['user_id'])
        if not order:
            return False
        hold = conn.execute('SELECT * FROM coupon_redemptions WHERE key_order_id=? AND coupon_id=? ORDER BY id DESC LIMIT 1',
            (order['id'],payment['coupon_id'])).fetchone()
    else:
        # Activation renewal keeps its ancestor-receipt guard in the caller.
        # The surviving payment must reacquire the same shared coupon quota.
        hold = conn.execute('SELECT * FROM coupon_redemptions WHERE payment_order_id=? AND coupon_id=? ORDER BY id DESC LIMIT 1',
            (payment['id'],payment['coupon_id'])).fetchone()
    if not hold:
        return False
    if hold['status']=='redeemed':
        return True
    if not manual_override:
        coupon = conn.execute('SELECT * FROM coupons WHERE id=?',(hold['coupon_id'],)).fetchone()
        if not coupon:
            return False
        counts = conn.execute('''SELECT COUNT(*) AS total,
            SUM(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS personal FROM coupon_redemptions
            WHERE coupon_id=? AND id!=? AND (status='redeemed' OR
                (status='reserved' AND (expires_at IS NULL OR expires_at>=?)))''',
            (hold['user_id'],hold['coupon_id'],hold['id'],now)).fetchone()
        limit = 1 if coupon['show_on_catalog'] else coupon['usage_limit_per_user']
        if (coupon['usage_limit_total'] and counts['total']>=coupon['usage_limit_total']) or (limit and (counts['personal'] or 0)>=limit):
            return False
    conn.execute("UPDATE coupon_redemptions SET status='reserved',released_at=NULL WHERE id=?",(hold['id'],))
    return True
