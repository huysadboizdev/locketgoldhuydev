"""Capture referral eligibility in the same SQLite transaction as source writes.

The journal stores only order identity and eligibility, never payment credentials.
Completion, payment proof and refund mutations all use database triggers, covering
manual admins, provider workers, Coin, renewed QR and direct recovery writers.
"""


def migrate(conn):
    # Upgrade only the view definition; journal rows and active capture triggers
    # stay installed. Free referral delivery is never a paid qualification.
    view=conn.execute("SELECT sql FROM sqlite_master WHERE type='view' AND name='referral_source_state'").fetchone()
    if view and 'funding_source' not in view['sql']:
        conn.execute('DROP VIEW referral_source_state')
    conn.executescript('''
    CREATE TABLE IF NOT EXISTS referral_source_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, referrer_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL, source TEXT NOT NULL, order_id INTEGER NOT NULL,
        eligible INTEGER NOT NULL, accrual_enabled INTEGER NOT NULL,
        created_at REAL NOT NULL, processed_at REAL);
    CREATE INDEX IF NOT EXISTS idx_referral_events_owner_pending
        ON referral_source_events(referrer_id,processed_at,id);
    CREATE INDEX IF NOT EXISTS idx_referral_events_source
        ON referral_source_events(source,order_id,id);
    CREATE VIEW IF NOT EXISTS referral_source_state AS
        SELECT 'activation' AS source,id,user_id,created_at,status,
            price_vnd_snapshot AS price,price_coin_snapshot AS coins,payment_method,
            payment_order_id,service_type_snapshot AS service,'activation_order' AS reference_type,
            (is_pro_trial=1 OR is_free_trial=1 OR (activation_provider_snapshot='manual_locket_pro'
                AND COALESCE(original_price_vnd_snapshot,price_vnd_snapshot)=5000)) AS trial
        FROM activation_orders
        UNION ALL
        SELECT 'key',id,user_id,created_at,status,
            CASE WHEN funding_source='purchase' THEN amount_vnd ELSE 0 END,coin_amount,payment_method,
            payment_order_id,'netflix','netflix_order',0
        FROM netflix_orders;
    CREATE VIEW IF NOT EXISTS referral_eligibility AS
        SELECT o.source,o.id AS order_id,o.user_id,b.referrer_id,
            COALESCE(json_extract(s.value,'$.enabled'),0) AS accrual_enabled,
            (o.status='completed' AND o.price>0 AND o.trial=0 AND
                NOT EXISTS(SELECT 1 FROM wallet_transactions w WHERE w.user_id=o.user_id
                    AND w.reference_type=o.reference_type AND w.reference_id=CAST(o.id AS TEXT)
                    AND w.type='refund' AND w.amount_coin>0) AND (
                (o.payment_method='coin' AND o.coins>0 AND EXISTS(
                    SELECT 1 FROM wallet_transactions w WHERE w.user_id=o.user_id
                    AND w.reference_type=o.reference_type AND w.reference_id=CAST(o.id AS TEXT)
                    AND w.type='purchase' AND w.amount_coin=-o.coins)) OR
                (o.payment_method='qr' AND EXISTS(
                    WITH RECURSIVE lineage(id,parent_id,status,amount_vnd,purpose,service_type) AS (
                        SELECT p.id,p.renewed_from_payment_id,p.status,p.amount_vnd,p.purpose,p.service_type
                        FROM payment_orders p WHERE p.id=o.payment_order_id AND p.user_id=o.user_id
                        UNION SELECT p.id,p.renewed_from_payment_id,p.status,p.amount_vnd,p.purpose,p.service_type
                        FROM payment_orders p JOIN lineage l ON p.id=l.parent_id WHERE p.user_id=o.user_id
                    ) SELECT 1 FROM lineage WHERE status='paid' AND amount_vnd=o.price
                        AND purpose='plan_purchase' AND service_type=o.service
                )))) AS eligible
        FROM referral_source_state o JOIN referral_bindings b ON b.user_id=o.user_id
        JOIN site_settings s ON s.key='referral' AND json_valid(s.value)
        WHERE json_extract(s.value,'$.started_at') IS NOT NULL
          AND o.created_at>=b.created_at AND o.created_at>=json_extract(s.value,'$.started_at');
    ''')
    # Do not rebuild triggers during normal startup: installed journal capture is
    # already active before migration writes or worker recovery can change orders.
    def capture(where):
        return f'''INSERT INTO referral_source_events(referrer_id,user_id,source,order_id,eligible,accrual_enabled,created_at)
            SELECT e.referrer_id,e.user_id,e.source,e.order_id,e.eligible,e.accrual_enabled,
                (julianday('now')-2440587.5)*86400.0 FROM referral_eligibility e WHERE {where}
            AND NOT EXISTS(SELECT 1 FROM referral_source_events prior
                WHERE prior.id=(SELECT MAX(last.id) FROM referral_source_events last
                    WHERE last.source=e.source AND last.order_id=e.order_id)
                AND prior.eligible=e.eligible AND prior.accrual_enabled=e.accrual_enabled);'''
    for source,table in [('activation','activation_orders'),('key','netflix_orders')]:
        for mutation in ('INSERT','UPDATE'):
            conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_{source}_{mutation.lower()}
                AFTER {mutation} ON {table} BEGIN
                {capture(f"e.source='{source}' AND e.order_id=NEW.id")}
                END''')
        conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_{source}_delete
            BEFORE DELETE ON {table} BEGIN
            INSERT INTO referral_source_events(referrer_id,user_id,source,order_id,eligible,accrual_enabled,created_at)
                SELECT referrer_id,user_id,source,order_id,0,accrual_enabled,(julianday('now')-2440587.5)*86400.0
                FROM referral_eligibility WHERE source='{source}' AND order_id=OLD.id;
            END''')
    for mutation in ('INSERT','UPDATE','DELETE'):
        row='OLD' if mutation=='DELETE' else 'NEW'
        def wallet_identity(record):
            return f"(e.user_id={record}.user_id AND ((e.source='activation' AND {record}.reference_type='activation_order') OR (e.source='key' AND {record}.reference_type='netflix_order')) AND CAST(e.order_id AS TEXT)={record}.reference_id)"
        identity=wallet_identity(row)
        if mutation=='UPDATE':
            identity='('+identity+' OR '+wallet_identity('OLD')+')'
        # AFTER DELETE can invalidate proof; source-order delete has its own
        # BEFORE trigger so historical qualification is never silently lost.
        conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_wallet_{mutation.lower()}
            AFTER {mutation} ON wallet_transactions BEGIN
            {capture(identity)}
            END''')
    for mutation in ('INSERT','UPDATE','DELETE'):
        row='OLD' if mutation=='DELETE' else 'NEW'
        owners=f'e.user_id={row}.user_id'
        if mutation=='UPDATE':
            owners='e.user_id IN (NEW.user_id,OLD.user_id)'
        conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_payment_{mutation.lower()}
            AFTER {mutation} ON payment_orders BEGIN {capture(owners)} END''')
    # Existing running installations can have completed rows at first deployment;
    # seed their current state once, without inventing past completion/refund order.
    conn.execute(capture('1=1'))


def install_plan_guards(conn):
    locked='''EXISTS(SELECT 1 FROM site_settings s WHERE s.key='referral' AND json_valid(s.value)
        AND json_extract(s.value,'$.reward_plan_id')=OLD.id AND (
            json_extract(s.value,'$.enabled')=1 OR json_extract(s.value,'$.redemption_enabled')=1
            OR EXISTS(SELECT 1 FROM referral_qualifications)
            OR EXISTS(SELECT 1 FROM referral_source_events WHERE eligible=1 AND accrual_enabled=1)))'''
    fields=('name','product_id','duration_days','service_type','activation_provider','supported_platforms',
            'ios_fulfillment_mode','android_fulfillment_mode','provider_category','warranty_months',
            'warranty_policy','allow_existing_gold','duration_value','duration_unit')
    changed=' OR '.join(f'NEW.{field} IS NOT OLD.{field}' for field in fields)
    changed+=" OR (NEW.activation_provider='manual_locket_pro' AND NEW.price_vnd=5000 AND OLD.price_vnd!=5000)"
    conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_protect_plan_update BEFORE UPDATE ON plans
        WHEN {locked} AND ({changed}) BEGIN
        SELECT RAISE(ABORT,'Không thể thay đổi quyền lợi gói thưởng giới thiệu đã cam kết.'); END''')
    conn.execute(f'''CREATE TRIGGER IF NOT EXISTS referral_protect_plan_delete BEFORE DELETE ON plans
        WHEN {locked} BEGIN
        SELECT RAISE(ABORT,'Không thể xóa gói thưởng giới thiệu đã cam kết.'); END''')
