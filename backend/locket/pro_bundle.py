"""Upgrade the existing named Pro bundle once; retain custom plans and orders."""
import json
import re


OLD_BUNDLE = re.compile(r'\b4\s*(?:in|trong)\s*1\b', re.IGNORECASE)


def migrate(conn):
    from .referrals import ReferralError, guard_reward_plan

    for row in conn.execute("SELECT id,name,features_json FROM plans WHERE activation_provider='manual_locket_pro'").fetchall():
        if not OLD_BUNDLE.search(row['name']):
            continue
        try:
            features = json.loads(row['features_json'] or '[]')
        except (TypeError, ValueError):
            continue
        if not isinstance(features, list) or not all(isinstance(item, str) for item in features):
            continue
        name = OLD_BUNDLE.sub('6 in 1', row['name'])
        try:
            guard_reward_plan(row['id'], {'name': name})
        except ReferralError as exc:
            if exc.code == 'reward_plan_locked':
                continue
            raise
        if not any(re.search(r'\bmeitu\b', item, re.IGNORECASE) for item in features):
            features.append('Tặng Meitu VIP')
        conn.execute('UPDATE plans SET name=?,features_json=? WHERE id=?',
            (name, json.dumps(features, ensure_ascii=False), row['id']))
