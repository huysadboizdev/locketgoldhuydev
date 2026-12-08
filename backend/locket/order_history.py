"""Read-only customer history across Locket activation and Locket/Netflix key orders."""
from . import db, lunakey_service
from .netflix import service as key_service, storage as key_storage


def activation_for_customer(order):
    order = dict(order)
    if order.get('contact_zalo'):
        order['contact_zalo'] = db.mask_zalo(order['contact_zalo'])
    order['locket_username'] = order.get('locket_username') or ''
    job = db.get_provider_job_by_order(order['id']) if order.get('activation_provider_snapshot') == 'lunakey' else None
    return lunakey_service.redact_order_for_customer(order, job)


def list_owned_history(user_id, *, service='all', limit=20, offset=0):
    if service not in ('all', 'locket', 'netflix'):
        raise ValueError('INVALID_SERVICE')
    # Count and page share one SQLite read snapshot. Source is part of identity:
    # activation_orders.id and netflix_orders.id can have the same numeric value.
    rows = db.get_conn().execute("""WITH history AS (
        SELECT 'activation' AS source,id,created_at,'locket' AS service
        FROM activation_orders
        WHERE user_id=? AND service_type_snapshot='locket' AND ?!='netflix'
        UNION ALL
        SELECT 'key' AS source,id,created_at,COALESCE(product_type,'netflix') AS service
        FROM netflix_orders
        WHERE user_id=? AND COALESCE(product_type,'netflix') IN ('locket','netflix')
          AND (?='all' OR COALESCE(product_type,'netflix')=?)
    ), total AS (SELECT COUNT(*) AS total FROM history), page AS (
        SELECT * FROM history ORDER BY created_at DESC,source DESC,id DESC LIMIT ? OFFSET ?
    ) SELECT total.total,page.* FROM total LEFT JOIN page ON 1=1
      ORDER BY page.created_at DESC,page.source DESC,page.id DESC""",
        (user_id, service, user_id, service, service, limit, offset)).fetchall()
    items = []
    for row in rows:
        if row['id'] is None:
            continue
        if row['source'] == 'activation':
            order = db.get_activation_order_by_id(row['id'], user_id=user_id)
            safe = activation_for_customer(order) if order else None
        else:
            order = key_storage.get_order(row['id'], user_id=user_id)
            safe = key_service.order_for_customer(order) if order else None
        if safe:
            items.append({'source': row['source'], 'service': row['service'], 'order': safe})
    total = rows[0]['total']
    return {'items': items, 'pagination': {'total': total, 'limit': limit, 'offset': offset,
                                         'has_more': offset + len(items) < total}}
