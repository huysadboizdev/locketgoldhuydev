"""Durable referral accounting. All rewards reconcile from local payment records.

Every writer uses BEGIN IMMEDIATE. Qualifications and closed cycles are permanent;
refunds append compensating entries instead of editing past grants or Coin wallets.
No function in this module calls a supplier or sends an upgrade request.
"""
import secrets
import re
import time
from contextlib import contextmanager

from . import db, site_settings
from .manual_locket_service import normalize_pro_recipient, ManualLookupError

DEFAULT_CONFIG = dict(enabled=False, redemption_enabled=False, reward_plan_id=None,
                      threshold=12, reward_months=1, started_at=None)
ACTIVE = ('pending', 'processing', 'review')
REDEMPTION_MONTHS = (1, 3, 6, 12)
MESSAGES = {
    'invalid_reward_source': 'Nguồn thưởng không hợp lệ.',
    'reward_source_locked': 'Đã phát sinh điểm hoặc quà Locket Gold nên không thể quay lại cơ chế thưởng theo tháng cũ.',
    'invalid_reward_product': 'Vui lòng chọn đúng sản phẩm Locket Gold 1, 3, 6 hoặc 12 tháng trong cửa hàng.',
    'reward_product_unavailable': 'Gói Locket Gold đang hết key hoặc nguồn cung cấp đang tạm dừng.',
    'maintenance': 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
    'service_disabled': 'Nguồn cung cấp đang tạm dừng. Vui lòng thử lại sau.',
    'invalid_referral_code': 'Mã giới thiệu không hợp lệ. Vui lòng kiểm tra hoặc bỏ mã để đăng ký.',
    'referral_disabled': 'Chương trình giới thiệu đang tạm dừng. Bạn có thể bỏ mã để tiếp tục đăng ký.',
    'invalid_payload': 'Dữ liệu gửi lên không hợp lệ.',
    'invalid_boolean': 'Trạng thái bật hoặc tắt không hợp lệ.',
    'invalid_reward_plan': 'Vui lòng chọn gói Locket chính thức 1 tháng đang hoạt động, không phải gói dùng thử.',
    'reward_plan_locked': 'Đã phát sinh thưởng nên không thể thay đổi gói thưởng đã cam kết.',
    'redemption_disabled': 'Chức năng đổi thưởng đang tạm dừng.',
    'redemption_in_progress': 'Bạn đang có một yêu cầu đổi thưởng chờ xử lý.',
    'insufficient_months': 'Bạn chưa có đủ tháng thưởng khả dụng để đổi.',
    'insufficient_points': 'Bạn cần ít nhất 12 điểm giới thiệu hợp lệ để đổi quà.',
    'invalid_reward_months': 'Vui lòng chọn gói thưởng 1, 3, 6 hoặc 12 tháng.',
    'idempotency_key_required': 'Thiếu mã yêu cầu đổi thưởng. Vui lòng tải lại trang và thử lại.',
    'idempotency_conflict': 'Mã yêu cầu này đã được dùng với thông tin khác.',
    'recipient_locked': 'Tài khoản nhận thưởng đã được cố định từ yêu cầu đầu tiên.',
    'invalid_note': 'Ghi chú phải là văn bản và không quá 2.000 ký tự.',
    'evidence_required': 'Vui lòng nhập bằng chứng hoặc ghi chú xác nhận kết quả xử lý.',
    'redemption_not_found': 'Không tìm thấy yêu cầu đổi thưởng.',
    'invalid_transition': 'Thao tác không phù hợp với trạng thái hiện tại của yêu cầu.',
}


class ReferralError(ValueError):
    def __init__(self, code, message=None, status=400):
        super().__init__(code)
        self.code, self.message, self.status = code, message or MESSAGES.get(code,'Không thể xử lý yêu cầu đổi thưởng.'), status


def migrate(conn):
    conn.executescript('''
    CREATE TABLE IF NOT EXISTS referral_accounts (
        user_id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        recipient TEXT, created_at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS referral_bindings (
        user_id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL,
        created_at REAL NOT NULL, CHECK(user_id != referrer_id));
    CREATE INDEX IF NOT EXISTS idx_referral_bindings_owner ON referral_bindings(referrer_id,created_at);
    CREATE TABLE IF NOT EXISTS referral_cycles (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, months INTEGER NOT NULL DEFAULT 12,
        buyer_count INTEGER NOT NULL DEFAULT 12, created_at REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS referral_qualifications (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE, referrer_id INTEGER NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('activation','key')), order_id INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('valid','void')), cycle_id INTEGER,
        qualified_at REAL NOT NULL, voided_at REAL, UNIQUE(source,order_id));
    CREATE INDEX IF NOT EXISTS idx_referral_qualification_owner ON referral_qualifications(referrer_id,status,cycle_id);
    CREATE TABLE IF NOT EXISTS referral_ledger (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
        months INTEGER NOT NULL, cycle_id INTEGER, qualification_id INTEGER,
        redemption_id INTEGER, note TEXT, created_at REAL NOT NULL, event_key TEXT NOT NULL UNIQUE);
    CREATE INDEX IF NOT EXISTS idx_referral_ledger_user ON referral_ledger(user_id,created_at);
    CREATE TABLE IF NOT EXISTS referral_redemptions (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, recipient TEXT NOT NULL,
        plan_id INTEGER, plan_name TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL CHECK(status IN ('pending','processing','review','completed','rejected','released')),
        idempotency_key TEXT NOT NULL, note TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL,
        started_at REAL, completed_at REAL, UNIQUE(user_id,idempotency_key));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_one_active ON referral_redemptions(user_id)
        WHERE status IN ('pending','processing','review');
    CREATE TABLE IF NOT EXISTS referral_redemption_events (
        id INTEGER PRIMARY KEY, redemption_id INTEGER NOT NULL, admin_id INTEGER,
        action TEXT NOT NULL, before_status TEXT, after_status TEXT NOT NULL,
        note TEXT, created_at REAL NOT NULL);
    ''')
    # Older installations required a manual plan. Rebuild only that table,
    # preserving every row, index, audit event and ledger reference unchanged.
    if any(r['name']=='plan_id' and r['notnull'] for r in conn.execute('PRAGMA table_info(referral_redemptions)')):
        conn.execute('SAVEPOINT referral_schema_upgrade')
        try:
            schema=conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='referral_redemptions'").fetchone()[0]
            indexes=[r['sql'] for r in conn.execute("SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='referral_redemptions' AND sql IS NOT NULL")]
            columns=','.join('"'+r['name']+'"' for r in conn.execute('PRAGMA table_info(referral_redemptions)'))
            conn.execute(schema.replace('referral_redemptions','referral_redemptions_new',1).replace('plan_id INTEGER NOT NULL','plan_id INTEGER'))
            conn.execute(f'INSERT INTO referral_redemptions_new({columns}) SELECT {columns} FROM referral_redemptions')
            conn.execute('DROP TABLE referral_redemptions')
            conn.execute('ALTER TABLE referral_redemptions_new RENAME TO referral_redemptions')
            for sql in indexes:
                conn.execute(sql)
            conn.execute('RELEASE SAVEPOINT referral_schema_upgrade')
        except BaseException:
            conn.execute('ROLLBACK TO SAVEPOINT referral_schema_upgrade')
            conn.execute('RELEASE SAVEPOINT referral_schema_upgrade')
            raise
    db._add_columns_if_missing(conn,'referral_redemptions',{
        'reward_source': "TEXT NOT NULL DEFAULT 'legacy_plan'",
        'product_plan_code': 'TEXT', 'duration_days_snapshot': 'INTEGER', 'key_order_id': 'INTEGER',
        'points_spent': 'INTEGER'})
    db._add_columns_if_missing(conn,'referral_ledger',{
        'points': 'INTEGER NOT NULL DEFAULT 0', 'unit': "TEXT NOT NULL DEFAULT 'months'"})
    conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_key_order ON referral_redemptions(key_order_id) WHERE key_order_id IS NOT NULL')
    from .referral_events import migrate as migrate_events, install_plan_guards
    migrate_events(conn)
    install_plan_guards(conn)


@contextmanager
def atomic():
    conn = db.get_conn()
    # User creation can be called inside another transaction. Preserve its owner.
    nested = conn.in_transaction
    conn.execute('SAVEPOINT referral_nested' if nested else 'BEGIN IMMEDIATE')
    try:
        yield conn
        conn.execute('RELEASE SAVEPOINT referral_nested' if nested else 'COMMIT')
    except BaseException:
        if nested:
            conn.execute('ROLLBACK TO SAVEPOINT referral_nested')
            conn.execute('RELEASE SAVEPOINT referral_nested')
        elif conn.in_transaction:
            conn.execute('ROLLBACK')
        raise


def config():
    # Reuse the shop's uncached site-setting readers/writers.
    current=site_settings._read('referral')
    current.setdefault('reward_source','legacy_plan' if current.get('reward_plan_id') else 'locket_gold')
    return current


def reward_products():
    from .referral_catalog import products
    return products()


def eligible_plans():
    return [p for p in db.list_all_plans_admin() if _valid_plan(p)]


def guard_reward_plan(plan_id,changes=None,deleting=False):
    """Protect a promised benefit; SQL triggers also close concurrent edit races."""
    settings=config()
    if settings['reward_plan_id']!=plan_id:
        return
    conn=db.get_conn()
    locked=(settings['enabled'] or settings['redemption_enabled']
        or conn.execute('SELECT 1 FROM referral_qualifications LIMIT 1').fetchone()
        or conn.execute('SELECT 1 FROM referral_source_events WHERE eligible=1 AND accrual_enabled=1 LIMIT 1').fetchone())
    if not locked:
        return
    current=db.get_plan_by_id(plan_id,public=False)
    fields=('name','product_id','duration_days','service_type','activation_provider','supported_platforms',
            'ios_fulfillment_mode','android_fulfillment_mode','provider_category','warranty_months',
            'warranty_policy','allow_existing_gold','duration_value','duration_unit')
    changes=changes or {}
    material=any(field in changes and changes[field]!=current.get(field) for field in fields)
    trial=(changes.get('price_vnd')==5000 and current['activation_provider']=='manual_locket_pro')
    if deleting or material or trial:
        raise ReferralError('reward_plan_locked','Không thể xóa hoặc thay đổi quyền lợi gói thưởng giới thiệu đã cam kết.',409)


def _valid_plan(plan):
    from .pro_trial import is_trial
    return bool(plan and plan.get('is_active') and plan.get('service_type','locket') == 'locket'
                and plan.get('duration_days') == 30 and plan.get('price_vnd',0) > 0
                and not is_trial(plan) and not plan.get('is_pro_trial')
                and not db.is_retired_plan(plan))


def _audit(admin_id, action, entity_id, before, after):
    from flask import has_request_context, request
    from .user_auth import get_client_ip
    db.record_admin_audit_log(admin_id, 'referral.' + action, 'referral', entity_id,
        before_data=before, after_data=after,
        ip_address=get_client_ip() if has_request_context() else None,
        user_agent=request.headers.get('User-Agent','') if has_request_context() else None)


def configure(payload, admin_id):
    if not isinstance(payload,dict):
        raise ReferralError('invalid_payload')
    with atomic() as conn:
        before = config()
        current = dict(before)
        # A settings change must honor purchases completed since the last visit.
        # Reconcile using the old promise before locking/changing that promise.
        for owner in conn.execute('SELECT DISTINCT referrer_id FROM referral_bindings').fetchall():
            _reconcile(conn,owner['referrer_id'])
        for key in ('enabled','redemption_enabled'):
            if key in payload:
                if type(payload[key]) is not bool:
                    raise ReferralError('invalid_boolean')
                current[key] = payload[key]
        source=payload.get('reward_source')
        if source is None and payload.get('reward_plan_id') is not None:
            source='legacy_plan'
        if source is not None:
            if source not in ('locket_gold','legacy_plan'):
                raise ReferralError('invalid_reward_source')
            # Forward migration keeps old obligations, but switching back would
            # expose old month banks or recycle buyers already spent as points.
            if (source=='legacy_plan' and before['reward_source']=='locket_gold'
                    and (conn.execute("SELECT 1 FROM referral_ledger WHERE unit='points' LIMIT 1").fetchone()
                         or conn.execute("SELECT 1 FROM referral_redemptions WHERE reward_source='locket_gold' LIMIT 1").fetchone())):
                raise ReferralError('reward_source_locked',status=409)
            current['reward_source']=source
        if 'reward_plan_id' in payload:
            plan_id = payload['reward_plan_id']
            if plan_id is not None and (type(plan_id) is not int or plan_id <= 0):
                raise ReferralError('invalid_reward_plan')
            if plan_id != before['reward_plan_id'] and conn.execute('SELECT 1 FROM referral_qualifications LIMIT 1').fetchone():
                raise ReferralError('reward_plan_locked',status=409)
            current['reward_plan_id'] = plan_id
        if current['reward_source']=='locket_gold':
            if (current['enabled'] or current['redemption_enabled']) and not reward_products():
                raise ReferralError('invalid_reward_product')
        elif (current['enabled'] or current['redemption_enabled']
                or (current['reward_plan_id'] != before['reward_plan_id'] and current['reward_plan_id'] is not None)):
            if not _valid_plan(db.get_plan_by_id(current['reward_plan_id'])):
                raise ReferralError('invalid_reward_plan')
        if current['enabled'] and not current['started_at']:
            current['started_at'] = time.time()
        current.update(threshold=12,reward_months=1)
        site_settings._write('referral',current)
        _audit(admin_id,'config','config',before,current)
        return current


def _account(conn,user_id):
    row = conn.execute('SELECT * FROM referral_accounts WHERE user_id=?',(user_id,)).fetchone()
    if not row:
        conn.execute('INSERT INTO referral_accounts(user_id,code,created_at) VALUES(?,?,?)',
                     (user_id,secrets.token_hex(8).upper(),time.time()))
        row = conn.execute('SELECT * FROM referral_accounts WHERE user_id=?',(user_id,)).fetchone()
    return dict(row)


def bind_new_user(conn,user_id,referral_code,created_at):
    if referral_code is None or referral_code == '':
        return
    if not isinstance(referral_code,str) or not re.fullmatch(r'[A-Z0-9]{6,32}',referral_code.strip().upper()):
        raise ReferralError('invalid_referral_code')
    account = conn.execute('SELECT user_id FROM referral_accounts WHERE code=?',
                           (referral_code.strip().upper(),)).fetchone()
    if not account or account['user_id'] == user_id:
        raise ReferralError('invalid_referral_code')
    referrer = conn.execute('SELECT is_active,role FROM users WHERE id=?',(account['user_id'],)).fetchone()
    if not referrer or not referrer['is_active']:
        raise ReferralError('invalid_referral_code')
    if not config()['enabled']:
        raise ReferralError('referral_disabled')
    conn.execute('INSERT INTO referral_bindings(user_id,referrer_id,created_at) VALUES(?,?,?)',
                 (user_id,account['user_id'],created_at))


def _entry(conn,user_id,kind,months,event_key,*,cycle_id=None,qualification_id=None,redemption_id=None,note=None,created_at=None,points=None):
    if points is not None:
        kind={'pending':'point_earned','pending_void':'point_reversed','reversal':'point_reversed',
              'reserve':'point_reserved','release_hold':'point_released','redeemed':'point_spent'}.get(kind,kind)
    conn.execute('''INSERT INTO referral_ledger(user_id,kind,months,event_key,cycle_id,qualification_id,
        redemption_id,note,created_at,points,unit) VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
        (user_id,kind,months,event_key,cycle_id,qualification_id,redemption_id,note,
         time.time() if created_at is None else created_at,points or 0,'points' if points is not None else 'months'))


def _reconcile(conn,user_id):
    modern=config()['reward_source']=='locket_gold'
    # Replay the transactionally captured eligibility at the time of each source
    # mutation. Looking only at today's rows would lose completed→refunded cycles.
    events=conn.execute('''SELECT * FROM referral_source_events
        WHERE referrer_id=? AND processed_at IS NULL ORDER BY id''',(user_id,)).fetchall()
    for event in events:
        q=conn.execute('SELECT * FROM referral_qualifications WHERE user_id=?',(event['user_id'],)).fetchone()
        # Whether this order was eligible during a pause is immutable. Restart
        # snapshots or unrelated payment writes must not turn that old purchase
        # into a new completion merely because accrual has since resumed.
        first_positive=(event['eligible'] and not conn.execute('''SELECT 1 FROM referral_source_events
            WHERE source=? AND order_id=? AND eligible=1 AND id<? LIMIT 1''',
            (event['source'],event['order_id'],event['id'])).fetchone())
        if first_positive and event['accrual_enabled'] and not q:
            qid=conn.execute('''INSERT INTO referral_qualifications(user_id,referrer_id,source,order_id,status,qualified_at)
                VALUES(?,?,?,?,'valid',?)''',(event['user_id'],user_id,event['source'],event['order_id'],event['created_at'])).lastrowid
            _entry(conn,user_id,'pending',0 if modern else 1,f'qualify:{qid}',qualification_id=qid,
                   points=1 if modern else None,
                   note='Giao dịch trả phí đầu tiên đủ điều kiện.',created_at=event['created_at'])
            # Seal immediately after each historical completion, before replaying
            # the next refund. Closed cycles are immutable even on delayed reads.
            pending=conn.execute("SELECT id FROM referral_qualifications WHERE referrer_id=? AND status='valid' AND cycle_id IS NULL ORDER BY id LIMIT 12",(user_id,)).fetchall()
            if not modern and len(pending)==12:
                cid=conn.execute('INSERT INTO referral_cycles(user_id,created_at) VALUES(?,?)',(user_id,event['created_at'])).lastrowid
                for row in pending:
                    conn.execute('UPDATE referral_qualifications SET cycle_id=? WHERE id=?',(cid,row['id']))
                _entry(conn,user_id,'cycle_release',12,f'cycle:{cid}',cycle_id=cid,
                    note='Đủ 12 người mua mới; đã mở khóa 12 tháng thưởng.',created_at=event['created_at'])
        elif (not event['eligible'] and q and q['status']=='valid'
              and q['source']==event['source'] and q['order_id']==event['order_id']):
            conn.execute("UPDATE referral_qualifications SET status='void',voided_at=? WHERE id=?",(event['created_at'],q['id']))
            _entry(conn,user_id,'reversal' if q['cycle_id'] else 'pending_void',0 if modern else -1,f"void:{q['id']}",
                   points=-1 if modern else None,
                   cycle_id=q['cycle_id'],qualification_id=q['id'],
                   note='Giao dịch đã hoàn tiền hoặc không còn đủ điều kiện thanh toán.',created_at=event['created_at'])
        conn.execute('UPDATE referral_source_events SET processed_at=? WHERE id=?',(time.time(),event['id']))
    _migrate_points(conn,user_id)


def _migrate_points(conn,user_id):
    """Backfill old completed gifts once, after all captured source events replay.

    Old automatic cycles remain audit history. A previously delivered Gold gift
    closes its historical round, so none of those buyers can be granted again.
    Explicit legacy plans retain their historical month-for-month spend.
    """
    spent=0
    for row in conn.execute("SELECT * FROM referral_redemptions WHERE user_id=? AND status='completed' ORDER BY completed_at,id",(user_id,)).fetchall():
        amount=row['points_spent']
        if amount is None:
            if row['reward_source']=='locket_gold':
                valid=conn.execute('''SELECT COUNT(*) FROM referral_qualifications WHERE referrer_id=?
                    AND qualified_at<=? AND (voided_at IS NULL OR voided_at>?)''',
                    (user_id,row['completed_at'] or row['updated_at'],row['completed_at'] or row['updated_at'])).fetchone()[0]
                amount=max(0,valid-spent)
            else:
                amount=row['months']
            conn.execute('UPDATE referral_redemptions SET points_spent=? WHERE id=?',(amount,row['id']))
        spent+=amount


def _point_balances(conn,user_id):
    valid=conn.execute("SELECT COUNT(*) FROM referral_qualifications WHERE referrer_id=? AND status='valid'",(user_id,)).fetchone()[0]
    spent=conn.execute("SELECT COALESCE(SUM(points_spent),0) FROM referral_redemptions WHERE user_id=? AND status='completed'",(user_id,)).fetchone()[0]
    held=conn.execute("SELECT 1 FROM referral_redemptions WHERE user_id=? AND reward_source='locket_gold' AND status IN ('pending','processing','review')",(user_id,)).fetchone()
    return dict(points=max(0,valid-spent),reserved_points=12 if held else 0,
                used_points=spent,debt_points=max(0,spent-valid))


def _balances(conn,user_id):
    pending=conn.execute("SELECT COUNT(*) FROM referral_qualifications WHERE referrer_id=? AND status='valid' AND cycle_id IS NULL",(user_id,)).fetchone()[0]
    cycles=conn.execute('SELECT COUNT(*) FROM referral_cycles WHERE user_id=?',(user_id,)).fetchone()[0]
    # A refund of a legacy cycle still reduces its backing after switching to
    # Gold, when new reversal entries use points instead of the old month unit.
    unlocked=conn.execute('''SELECT COALESCE(SUM(CASE
        WHEN kind IN ('cycle_release','reversal') THEN months
        WHEN kind='point_reversed' AND unit='points' AND cycle_id IS NOT NULL THEN points
        ELSE 0 END),0) FROM referral_ledger WHERE user_id=?''',(user_id,)).fetchone()[0]
    held=conn.execute("SELECT COALESCE(SUM(months),0) FROM referral_redemptions WHERE user_id=? AND status IN ('pending','processing','review')",(user_id,)).fetchone()[0]
    used=conn.execute("SELECT COALESCE(SUM(months),0) FROM referral_redemptions WHERE user_id=? AND status='completed'",(user_id,)).fetchone()[0]
    state=dict(progress=pending,completed_cycles=cycles,pending_months=pending,
                unlocked_months=unlocked,reserved_months=held,used_months=used,
                available_months=max(0,unlocked-used-held),debt_months=max(0,used+held-unlocked))
    state.update(_point_balances(conn,user_id))
    if config()['reward_source']=='locket_gold':
        state['progress']=state['points']
        state['completed_cycles']=conn.execute("SELECT COUNT(*) FROM referral_redemptions WHERE user_id=? AND reward_source='locket_gold' AND status='completed'",(user_id,)).fetchone()[0]
    return state


def mask(value):
    return (value[:2] + '***' + value[-1:]) if value else ''


def _dashboard(conn,user_id):
    account = _account(conn,user_id)
    settings = config()
    plan = db.get_plan_by_id(settings['reward_plan_id']) if settings['reward_plan_id'] else None
    state = _balances(conn,user_id)
    products=reward_products() if settings['reward_source']=='locket_gold' else []
    modern=settings['reward_source']=='locket_gold'
    reason = ('redemption_disabled' if not settings['redemption_enabled'] else
              'reward_product_unavailable' if modern and not any(p['available'] for p in products) else
              'invalid_reward_plan' if not modern and not _valid_plan(plan) else
              'redemption_in_progress' if state['reserved_months'] else
              'insufficient_points' if modern and state['points']<12 else
              'insufficient_months' if not modern and state['available_months']<1 else None)
    state.update(code=account['code'],link_path='/register?ref='+account['code'],
        enabled=settings['enabled'],redemption_enabled=settings['redemption_enabled'],threshold=12,reward_months=1,
        reward_plan={'id':plan['id'],'name':plan['name']} if plan and not modern else None,
        reward_source=settings['reward_source'],reward_products=products,
        registered_count=conn.execute('SELECT COUNT(*) FROM referral_bindings WHERE referrer_id=?',(user_id,)).fetchone()[0],
        qualified_count=conn.execute("SELECT COUNT(*) FROM referral_qualifications WHERE referrer_id=? AND status='valid'",(user_id,)).fetchone()[0],
        can_redeem=reason is None,blocked_reason=reason)
    if account['recipient']:
        state['recipient']=mask(account['recipient'])
    return state


def dashboard(user_id):
    with atomic() as conn:
        _reconcile(conn,user_id)
        return _dashboard(conn,user_id)


def redemption_view(row,admin=False):
    fields=('id','user_id','plan_name','months','status','created_at','completed_at',
            'reward_source','product_plan_code','key_order_id','duration_days_snapshot','points_spent')
    result={key:row[key] for key in fields}
    result['points_spent']=result['points_spent'] or 0
    result['recipient']=row['recipient'] if admin else mask(row['recipient'])
    # Operational evidence is admin-only; the customer sees the resulting state.
    result['note']=row['note'] if admin else None
    if admin and 'username' in row.keys():
        result['username']=row['username']
    return result


def redeem(user_id,recipient,idempotency_key,months=1,plan_code=None):
    if type(months) is not int or months not in REDEMPTION_MONTHS:
        raise ReferralError('invalid_reward_months')
    if not isinstance(idempotency_key,str) or not 1<=len(idempotency_key.strip())<=128:
        raise ReferralError('idempotency_key_required')
    with atomic() as conn:
        existing=conn.execute('SELECT * FROM referral_redemptions WHERE user_id=? AND idempotency_key=?',
                              (user_id,idempotency_key)).fetchone()
        modern=(existing['reward_source'] if existing else config()['reward_source'])=='locket_gold'
        if modern:
            canonical=''
        else:
            try:
                canonical=normalize_pro_recipient(recipient)
            except ManualLookupError as exc:
                raise ReferralError(exc.code,exc.message) from exc
        if existing:
            if (existing['recipient']!=canonical or existing['months']!=months
                    or (modern and existing['product_plan_code']!=plan_code)):
                raise ReferralError('idempotency_conflict',status=409)
            return redemption_view(existing)
        if modern:
            from .netflix import service
            user=dict(conn.execute('SELECT * FROM users WHERE id=?',(user_id,)).fetchone())
            block=service.creation_block(user)
            if block:
                code,data=block
                raise ReferralError(code,(data or {}).get('message'),status=503)
        _reconcile(conn,user_id)
        state=_dashboard(conn,user_id)
        if not state['can_redeem']:
            raise ReferralError(state['blocked_reason'],status=409)
        if not modern and state['available_months']<months:
            raise ReferralError('insufficient_months',status=409)
        account=_account(conn,user_id)
        if not modern and account['recipient'] and account['recipient']!=canonical:
            raise ReferralError('recipient_locked',status=409)
        now=time.time()
        if modern:
            from .referral_catalog import select
            from .referral_delivery import enqueue
            product=select(plan_code,months)
            rid=conn.execute('''INSERT INTO referral_redemptions(user_id,recipient,plan_name,months,status,
                idempotency_key,created_at,updated_at,reward_source,product_plan_code,duration_days_snapshot,points_spent)
                VALUES(?,'',?,?,'pending',?,?,?,'locket_gold',?,?,0)''',
                (user_id,product['name'],months,idempotency_key,now,now,product['plan_code'],product['duration_days'])).lastrowid
            enqueue(conn,rid,user_id,product,now)
        else:
            plan=state['reward_plan']
            rid=conn.execute('''INSERT INTO referral_redemptions(user_id,recipient,plan_id,plan_name,months,status,idempotency_key,created_at,updated_at)
                VALUES(?,?,?,?,?,'pending',?,?,?)''',(user_id,canonical,plan['id'],plan['name'],months,idempotency_key,now,now)).lastrowid
            conn.execute('UPDATE referral_accounts SET recipient=? WHERE user_id=?',(canonical,user_id))
        conn.execute("INSERT INTO referral_redemption_events(redemption_id,action,after_status,created_at) VALUES(?,'request','pending',?)",(rid,now))
        _entry(conn,user_id,'reserve',0 if modern else -months,f'reserve:{rid}',redemption_id=rid,
               points=0 if modern else None,
               note='Đã giữ yêu cầu đổi quà; điểm chỉ được sử dụng khi giao key thành công.' if modern else f'Đã giữ {months} tháng cho yêu cầu đổi thưởng.')
        return redemption_view(conn.execute('SELECT * FROM referral_redemptions WHERE id=?',(rid,)).fetchone())


def transition(redemption_id,action,note,admin_id):
    if not isinstance(note,str) or len(note)>2000:
        raise ReferralError('invalid_note')
    note=note.strip()
    if action in ('complete','release','review','reject') and not note:
        raise ReferralError('evidence_required')
    transitions={'start':({'pending'},'processing'),'complete':({'processing','review'},'completed'),
                 'reject':({'pending'},'rejected'),'review':({'processing'},'review'),
                 'release':({'review'},'released')}
    with atomic() as conn:
        row=conn.execute('SELECT * FROM referral_redemptions WHERE id=?',(redemption_id,)).fetchone()
        if not row:
            raise ReferralError('redemption_not_found',status=404)
        if row['reward_source']=='locket_gold':
            if action != 'reject' or row['status'] != 'pending':
                raise ReferralError('invalid_transition',status=409)
            from .referral_delivery import cancel
            cancel(conn,row,time.time())
        _reconcile(conn,row['user_id'])
        if action not in transitions or row['status'] not in transitions[action][0]:
            raise ReferralError('invalid_transition',status=409)
        if action=='start' and _balances(conn,row['user_id'])['debt_months']:
            raise ReferralError('insufficient_months',status=409)
        status=transitions[action][1]
        now=time.time()
        conn.execute('''UPDATE referral_redemptions SET status=?,note=?,updated_at=?,
            started_at=CASE WHEN ?='processing' THEN ? ELSE started_at END,
            completed_at=CASE WHEN ?='completed' THEN ? ELSE completed_at END WHERE id=?''',
            (status,note,now,status,now,status,now,redemption_id))
        conn.execute('''INSERT INTO referral_redemption_events(redemption_id,admin_id,action,before_status,after_status,note,created_at)
            VALUES(?,?,?,?,?,?,?)''',(redemption_id,admin_id,action,row['status'],status,note,now))
        if status in ('rejected','released'):
            modern=row['reward_source']=='locket_gold'
            _entry(conn,row['user_id'],'release_hold',0 if modern else row['months'],f'release:{redemption_id}',
                   redemption_id=redemption_id,points=0 if modern else None,
                   note='Đã hủy yêu cầu; điểm được giữ nguyên.' if modern else f"Đã hoàn lại {row['months']} tháng thưởng được giữ.")
        elif status=='completed':
            conn.execute('UPDATE referral_redemptions SET points_spent=? WHERE id=?',(row['months'],redemption_id))
            _entry(conn,row['user_id'],'redeemed',0,f'complete:{redemption_id}',redemption_id=redemption_id,note='Đã sử dụng tháng thưởng được giữ.')
        after=dict(conn.execute('SELECT * FROM referral_redemptions WHERE id=?',(redemption_id,)).fetchone())
        _audit(admin_id,action,redemption_id,dict(row),after)
        return redemption_view(after,admin=True)


def _page(conn,sql,params,limit,offset):
    total=conn.execute('SELECT COUNT(*) FROM ('+sql+')',params).fetchone()[0]
    items=[dict(r) for r in conn.execute(sql+' LIMIT ? OFFSET ?',(*params,limit,offset)).fetchall()]
    return dict(items=items,pagination=dict(total=total,limit=limit,offset=offset,has_more=offset+len(items)<total))


def history(user_id,kind,limit=20,offset=0):
    with atomic() as conn:
        _reconcile(conn,user_id)
        if kind=='invitees':
            result=_page(conn,'''SELECT b.user_id AS id,u.display_name,b.created_at,
                CASE WHEN q.status='valid' THEN 'qualified' WHEN q.status='void' THEN 'void' ELSE 'registered' END AS status,
                q.qualified_at FROM referral_bindings b LEFT JOIN users u ON u.id=b.user_id
                LEFT JOIN referral_qualifications q ON q.user_id=b.user_id WHERE b.referrer_id=? ORDER BY b.created_at DESC,b.user_id DESC''',(user_id,),limit,offset)
            for row in result['items']:
                row['display_name']=mask(row['display_name'] or 'User')
        elif kind=='ledger':
            result=_page(conn,'SELECT id,kind,months,points,unit,created_at,note,cycle_id FROM referral_ledger WHERE user_id=? ORDER BY id DESC',(user_id,),limit,offset)
        elif kind=='cycles':
            result=_page(conn,'SELECT id,months,buyer_count,created_at FROM referral_cycles WHERE user_id=? ORDER BY id DESC',(user_id,),limit,offset)
        else:
            result=_page(conn,'SELECT * FROM referral_redemptions WHERE user_id=? ORDER BY id DESC',(user_id,),limit,offset)
            result['items']=[redemption_view(r) for r in result['items']]
        return result


def admin_redemptions(status=None,q='',limit=20,offset=0):
    with atomic() as conn:
        sql='''SELECT r.*,u.username FROM referral_redemptions r JOIN users u ON u.id=r.user_id WHERE 1=1'''
        params=[]
        if status:
            sql+=' AND r.status=?'
            params.append(status)
        if q:
            sql+=' AND (u.username LIKE ? OR r.recipient LIKE ?)'
            params.extend(['%'+q+'%']*2)
        # Reconcile all affected accounts before reporting spendable holds.
        for row in conn.execute('SELECT DISTINCT user_id FROM referral_redemptions').fetchall():
            _reconcile(conn,row['user_id'])
        result=_page(conn,sql+' ORDER BY r.id DESC',tuple(params),limit,offset)
        result['items']=[redemption_view(row,admin=True) for row in result['items']]
        return result


def admin_users(q='',limit=20,offset=0):
    with atomic() as conn:
        sql='''SELECT u.id,u.username FROM users u WHERE
            (EXISTS(SELECT 1 FROM referral_accounts a WHERE a.user_id=u.id)
             OR EXISTS(SELECT 1 FROM referral_bindings b WHERE b.referrer_id=u.id))'''
        params=()
        if q:
            sql+=' AND u.username LIKE ?'
            params=('%'+q+'%',)
        result=_page(conn,sql+' ORDER BY u.id DESC',params,limit,offset)
        for item in result['items']:
            _reconcile(conn,item['id'])
            state=_dashboard(conn,item['id'])
            for key in ('registered_count','qualified_count','progress','completed_cycles','available_months','used_months','debt_months',
                        'points','reserved_points','used_points','debt_points'):
                item[key]=state[key]
        return result
