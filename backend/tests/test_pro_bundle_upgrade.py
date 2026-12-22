"""The named 4-in-1 bundle upgrades without changing commercial or order data."""
from unittest.mock import patch

from netflix_test_support import shop


def test_existing_bundle_becomes_6in1_with_one_meitu_gift_on_startup(shop):
    pid = shop.db.create_plan(name='Locket Gold Pro 4 in 1 · 1 năm', slug='bundle-upgrade',
        activation_provider='manual_locket_pro', duration_days=365, price_vnd=100000,
        features=['Tặng Spotify Premium', 'Tặng YouTube Premium', 'Tặng SoundCloud Go+', 'Tặng Wink VIP'])
    original = shop.db.get_plan_by_id(pid)
    with patch.object(shop.db, '_migrate_legacy_files'):
        shop.db.init(force=True)
        shop.db.init(force=True)
    plan = shop.db.get_plan_by_id(pid)
    assert plan['name'] == 'Locket Gold Pro 6 in 1 · 1 năm'
    assert plan['features'] == original['features'] + ['Tặng Meitu VIP']
    for key in ('slug', 'price_vnd', 'price_coin', 'duration_days', 'is_active', 'activation_provider'):
        assert plan[key] == original[key]


def test_upgrade_preserves_existing_meitu_terms_and_custom_pro_plans(shop):
    pid = shop.db.create_plan(name='Locket Gold Pro 4in1', slug='bundle-existing-meitu',
        activation_provider='manual_locket_pro', duration_days=90, price_vnd=73000,
        features=['Tặng Meitu VIP 3 tháng', 'Ghi chú riêng'])
    custom = shop.db.create_plan(name='Gói riêng của admin', slug='custom-pro',
        activation_provider='manual_locket_pro', duration_days=47, price_vnd=73000)
    with patch.object(shop.db, '_migrate_legacy_files'):
        shop.db.init(force=True)
    assert shop.db.get_plan_by_id(pid)['features'] == ['Tặng Meitu VIP 3 tháng', 'Ghi chú riêng']
    assert shop.db.get_plan_by_id(pid)['name'] == 'Locket Gold Pro 6 in 1'
    assert shop.db.get_plan_by_id(custom)['features'] == []
    assert shop.db.get_plan_by_id(custom)['name'] == 'Gói riêng của admin'


def test_promised_legacy_referral_plan_does_not_block_startup_or_change_terms(shop):
    from locket import referrals
    pid = shop.db.create_plan(name='Locket Gold Pro 4 in 1 · Gói đã cam kết', slug='promised-pro',
        activation_provider='manual_locket_pro', duration_days=30, price_vnd=73000,
        features=['Tặng Wink VIP'])
    referrals.configure({'enabled': True, 'redemption_enabled': True, 'reward_plan_id': pid}, shop.admin_id)
    original = shop.db.get_plan_by_id(pid)
    with patch.object(shop.db, '_migrate_legacy_files'):
        shop.db.init(force=True)
    plan = shop.db.get_plan_by_id(pid)
    assert plan['name'] == original['name']
    assert plan['features'] == original['features']
