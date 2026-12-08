"""Read-only unified admin transactions; a key order owns its entire QR lineage."""
from . import db
from .netflix import service

_PAYMENT_FIELDS = ('id', 'payment_code', 'transfer_code', 'user_id', 'purpose', 'amount_vnd', 'coin_amount',
    'provider', 'status', 'bank_transaction_id', 'expires_at', 'paid_at', 'created_at', 'updated_at',
    'service_type', 'renewed_from_payment_id', 'username', 'email', 'display_name')

_LINKS = """WITH RECURSIVE links(order_id,user_id,payment_id,parent_id) AS (
    SELECT o.id,o.user_id,p.id,p.renewed_from_payment_id FROM netflix_orders o JOIN payment_orders p
      ON (p.id=o.payment_order_id OR p.id=o.settled_payment_order_id)
     AND p.user_id=o.user_id AND p.service_type='netflix' AND p.purpose='plan_purchase'
    UNION
    SELECT l.order_id,l.user_id,p.id,p.renewed_from_payment_id FROM links l JOIN payment_orders p
      ON (p.id=l.parent_id OR p.renewed_from_payment_id=l.payment_id)
     AND p.user_id=l.user_id AND p.service_type='netflix' AND p.purpose='plan_purchase'
)"""


def payment_for_admin(payment):
    safe = {field: payment.get(field) for field in _PAYMENT_FIELDS}
    safe['customer_username'] = payment.get('username')
    safe['customer_email'] = payment.get('email')
    return safe


def list_transactions(*, query='', status='', purpose='', limit=20, offset=0, order_id=None):
    if purpose not in ('', 'all', 'wallet_topup', 'plan_purchase', 'netflix', 'locket'):
        raise ValueError('INVALID_TRANSACTION_FILTER')
    conn = db.get_conn()
    filters, params = [], []
    if order_id is not None:
        filters.append("c.source='key' AND c.id=?")
        params.append(order_id)
    if purpose in ('wallet_topup', 'plan_purchase'):
        filters.append('c.purpose=?')
        params.append(purpose)
    elif purpose in ('netflix', 'locket'):
        filters.append("c.purpose='plan_purchase' AND c.service=?")
        params.append(purpose)
    if status and status != 'all':
        filters.append("""(c.status=? OR (?='pending' AND c.status='awaiting_payment')
            OR (c.source='key' AND ?='paid' AND c.method='coin' AND c.status!='refunded')
            OR (c.source='key' AND EXISTS (SELECT 1 FROM links l JOIN payment_orders p ON p.id=l.payment_id
                WHERE l.order_id=c.id AND p.status=?)))""")
        params.extend([status] * 4)
    if query and query.strip():
        filters.append('c.search LIKE ?')
        params.append('%' + query.strip().lower() + '%')
    where = ' AND '.join(filters) or '1=1'
    rows = conn.execute(_LINKS + """, candidates AS (
      SELECT 'payment' source,p.id,p.created_at,p.status,p.purpose,p.service_type service,'qr' method,
        LOWER(COALESCE(p.payment_code,'')||' '||COALESCE(p.transfer_code,'')||' '||COALESCE(p.bank_transaction_id,'')||' '||u.username||' '||u.email) search
      FROM payment_orders p JOIN users u ON u.id=p.user_id
      WHERE NOT EXISTS(SELECT 1 FROM links l WHERE l.payment_id=p.id)
      UNION ALL
      SELECT 'key',o.id,o.created_at,o.status,'plan_purchase',COALESCE(o.product_type,'netflix'),o.payment_method,
        LOWER(o.order_code||' '||o.plan_name_snapshot||' '||u.username||' '||u.email||' '||o.provider_request_id||' '||COALESCE(o.provider_trans_id,'')||' '||
          COALESCE((SELECT GROUP_CONCAT(p.payment_code||' '||COALESCE(p.transfer_code,'')||' '||COALESCE(p.bank_transaction_id,''),' ')
                    FROM links l JOIN payment_orders p ON p.id=l.payment_id WHERE l.order_id=o.id),''))
      FROM netflix_orders o JOIN users u ON u.id=o.user_id
    ), filtered AS (SELECT * FROM candidates c WHERE """ + where + """),
    total AS (SELECT COUNT(*) total FROM filtered), page AS (
      SELECT * FROM filtered ORDER BY created_at DESC,source DESC,id DESC LIMIT ? OFFSET ?
    ) SELECT total.total,page.* FROM total LEFT JOIN page ON 1=1
      ORDER BY page.created_at DESC,page.source DESC,page.id DESC""", (*params, limit, offset)).fetchall()
    items = []
    for row in rows:
        if row['id'] is None:
            continue
        if row['source'] == 'payment':
            payment = conn.execute('SELECT p.*,u.username,u.email,u.display_name FROM payment_orders p JOIN users u ON u.id=p.user_id WHERE p.id=?', (row['id'],)).fetchone()
            item = payment_for_admin(dict(payment))
            item['source'] = 'payment'
        else:
            order = dict(conn.execute('SELECT o.*,u.username,u.email FROM netflix_orders o JOIN users u ON u.id=o.user_id WHERE o.id=?', (row['id'],)).fetchone())
            attempts = conn.execute(_LINKS + """ SELECT p.*,u.username,u.email,u.display_name FROM links l JOIN payment_orders p ON p.id=l.payment_id
                JOIN users u ON u.id=p.user_id WHERE l.order_id=? ORDER BY p.created_at DESC,p.id DESC""", (order['id'],)).fetchall()
            payments = [payment_for_admin(dict(payment)) for payment in attempts]
            primary = next((p for p in payments if p['id'] == (order.get('settled_payment_order_id') or order.get('payment_order_id'))), {})
            item = dict(source='key', id=order['id'], payment_code=order['order_code'], transfer_code=order['order_code'],
                user_id=order['user_id'], customer_username=order['username'], customer_email=order['email'],
                amount_vnd=order['amount_vnd'], coin_amount=order['coin_amount'], payment_method=order['payment_method'],
                purpose='plan_purchase', service_type=order.get('product_type') or 'netflix', status=order['status'],
                bank_transaction_id=primary.get('bank_transaction_id'), created_at=order['created_at'], updated_at=order['updated_at'],
                key_order=service.order_for_admin(order), payments=payments)
        items.append(item)
    return {'items': items, 'total': rows[0]['total']}
