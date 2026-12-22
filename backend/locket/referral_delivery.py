"""Transaction-only bridge between referral credit and the durable key pipeline."""
import hashlib
import json
import secrets


def enqueue(conn, redemption_id, user_id, product, now):
    from .netflix import storage
    request_id = 'LKH-REF-' + secrets.token_hex(12).upper()
    fingerprint = hashlib.sha256(json.dumps({'plan': product['plan_code'], 'months': product['months']}, sort_keys=True).encode()).hexdigest()
    # payment_method retains the old SQLite enum for compatibility. The explicit
    # funding_source is authoritative: no wallet/payment record is ever created.
    order_id = conn.execute('''INSERT INTO netflix_orders(order_code,user_id,plan_code,plan_name_snapshot,
        months_snapshot,unit_price_vnd,amount_vnd,coin_amount,payment_method,status,idempotency_key,
        idempotency_hash,provider_request_id,created_at,updated_at,product_type,duration_days_snapshot,
        funding_source,referral_redemption_id)
        VALUES(?,?,?,?,?,0,0,0,'coin','queued',?,?,?,?,?,'locket',?,'referral',?)''',
        ('LK-REF-'+secrets.token_hex(8).upper(),user_id,product['plan_code'],product['name'],product['months'],
         f'referral-redemption:{redemption_id}',fingerprint,request_id,now,now,product['duration_days'],redemption_id)).lastrowid
    conn.execute('UPDATE referral_redemptions SET key_order_id=? WHERE id=?',(order_id,redemption_id))
    storage._enqueue_tx(conn,order_id,request_id,now)
    return order_id


def update(conn, order_id, status, now, note=None):
    """Called inside the key transaction, fenced by the redemption's active state."""
    from .referrals import _entry, _reconcile, _point_balances
    order = conn.execute("SELECT referral_redemption_id FROM netflix_orders WHERE id=? AND funding_source='referral'",(order_id,)).fetchone()
    if not order or not order['referral_redemption_id']:
        return
    row = conn.execute('SELECT * FROM referral_redemptions WHERE id=?',(order['referral_redemption_id'],)).fetchone()
    if not row or row['status'] not in ('pending','processing','review'):
        return
    if status == 'completed':
        # This runs in the same BEGIN IMMEDIATE transaction as key persistence.
        # Replay every purchase committed before it; later purchases start afresh.
        _reconcile(conn,row['user_id'])
        spent=_point_balances(conn,row['user_id'])['points']
        conn.execute('UPDATE referral_redemptions SET points_spent=? WHERE id=?',(spent,row['id']))
    conn.execute('''UPDATE referral_redemptions SET status=?,updated_at=?,note=?,
        started_at=COALESCE(started_at,?),completed_at=CASE WHEN ?='completed' THEN ? ELSE completed_at END
        WHERE id=?''',(status,now,note,now,status,now,row['id']))
    conn.execute('''INSERT INTO referral_redemption_events(redemption_id,action,before_status,after_status,note,created_at)
        VALUES(?,?,?,?,?,?)''',(row['id'],'key_'+status,row['status'],status,note,now))
    if status == 'completed':
        _entry(conn,row['user_id'],'redeemed',0,f"complete:{row['id']}",redemption_id=row['id'],points=-spent)
    elif status in ('released','rejected'):
        _entry(conn,row['user_id'],'release_hold',0,f"release:{row['id']}",redemption_id=row['id'],points=0)


def authorize_claim(conn, job, now):
    """Authorize the external attempt against current, transactionally captured credit."""
    from . import referrals
    order=conn.execute('SELECT * FROM netflix_orders WHERE id=?',(job['order_id'],)).fetchone()
    if order['funding_source']!='referral':
        return True
    redemption=conn.execute('SELECT * FROM referral_redemptions WHERE id=?',(order['referral_redemption_id'],)).fetchone()
    referrals._reconcile(conn,order['user_id'])
    # started_at survives administrative retries that reset attempt_count. An
    # uncertain prior attempt can already have delivered a key upstream.
    unattempted=(job['attempt_count']==0 and job['status']=='pending' and redemption['started_at'] is None)
    sufficient=referrals._point_balances(conn,order['user_id'])['points']>=12
    # A safe provider rejection can retry. An expired lease or administrative
    # retry of an uncertain outcome must reconcile, even if points remain valid.
    safe_retry=job['last_error_code'] in ('RATE_LIMIT_EXCEEDED','INSUFFICIENT_BALANCE','PROVIDER_INSUFFICIENT_BALANCE')
    uncertain=(not unattempted and (job['status']=='leased' or redemption['status']=='review'
               or job['attempt_count']==0 or not safe_retry))
    if sufficient and not uncertain:
        return True
    note=('Cần đối soát lần cấp key trước khi xử lý tiếp.' if uncertain else
          'Không còn đủ 12 điểm sau khi giao dịch giới thiệu được hoàn tiền.')
    error='reward_delivery_uncertain' if uncertain else 'insufficient_reward_points'
    if unattempted:
        cancel(conn,redemption,now)
        update(conn,order['id'],'released',now,note)
    else:
        conn.execute("""UPDATE netflix_provider_jobs SET status='awaiting_reconciliation',lease_token=NULL,
            lease_until=NULL,last_error_code=?,last_error_message=?,updated_at=? WHERE id=?""",
            (error,note,now,job['id']))
        conn.execute("UPDATE netflix_orders SET status='awaiting_reconciliation',error_code=?,error_message=?,updated_at=? WHERE id=?",(error,note,now,order['id']))
        update(conn,order['id'],'review',now,note)
    return False


def cancel(conn, row, now):
    from .netflix import storage
    from .referrals import ReferralError
    job = conn.execute('SELECT * FROM netflix_provider_jobs WHERE order_id=?',(row['key_order_id'],)).fetchone()
    if not job or job['attempt_count'] != 0 or job['status'] != 'pending':
        raise ReferralError('invalid_transition', status=409)
    order = conn.execute('SELECT * FROM netflix_orders WHERE id=?',(row['key_order_id'],)).fetchone()
    storage._release_unpaid_order_tx(conn,order,now)
    conn.execute("UPDATE netflix_provider_jobs SET status='cancelled',updated_at=? WHERE id=?",(now,job['id']))
