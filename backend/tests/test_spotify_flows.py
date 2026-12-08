"""Historical Spotify behavior. New-sale gates are tested in test_locket_pro.

Fixture helpers bypass retirement ONLY while simulating purchases committed
before retirement; reads, settlement, replay, completion and refunds stay real.
"""
import time
import os
import unittest
import threading
import secrets
from unittest.mock import patch
os.environ['SPOTIFY_COMPLETION_WORKER_ENABLED'] = '0'
import test_fulfillment_flows as flows
from locket import db, payment_service


class SpotifyFlowsTestCase(unittest.TestCase):
    def setUp(self):
        flows.FulfillmentFlowsTestCase.setUp(self)
        db.get_conn().execute("UPDATE activation_orders SET status='cancelled' WHERE service_type_snapshot='spotify' AND status IN ('paid','processing')")
    tearDownClass = flows.FulfillmentFlowsTestCase.__dict__['tearDownClass']
    def _credit(self, amount=200):
        status, _ = db.apply_wallet_transaction(101, 'topup', amount, idempotency_key='spotify-credit-' + secrets.token_hex(16))
        self.assertEqual(status, 'ok')
    @classmethod
    def setUpClass(cls):
        flows.FulfillmentFlowsTestCase.setUpClass.__func__(cls)
        cls.spotify_plan = cls.historical_plan(
            name="Spotify Premium", slug="spotify-test", price_vnd=20000,
            service_type="spotify", supported_platforms="all",
        )

    @staticmethod
    def historical_plan(**kwargs):
        with patch.object(db, 'is_retired_plan', return_value=False):
            return db.create_plan(**kwargs)

    def historical_post(self, path, **kwargs):
        # Reconstruct pre-retirement purchases; never bypass renew/read/admin.
        if path in ('/api/spotify/orders/coin', '/api/spotify/payments'):
            with patch.object(db, 'is_retired_plan', return_value=False):
                return self.client.post(path, **kwargs)
        return self.client.post(path, **kwargs)

    def purchase(self, **extra):
        self._credit()
        return self.historical_post('/api/spotify/orders/coin', headers=self.headers, json={
            'plan_id': self.spotify_plan, 'platform': 'ios',
            'spotify_uid': 'https://open.spotify.com/user/listener?si=example',
            **{('spotify_uid' if k == 'username' else k): v for k, v in extra.items()},
        })

    def test_spotify_requires_identity_but_not_contacts(self):
        missing = self.purchase(username='')
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(missing.get_json()['error'], 'spotify_account_required')
        response = self.purchase()
        self.assertEqual(response.status_code, 200, response.get_json())
        order = db.get_activation_order_by_id(response.get_json()['activation_order_id'])
        self.assertEqual(order['service_type_snapshot'], 'spotify')
        self.assertEqual(order['spotify_uid'], 'listener')
        self.assertEqual(order['locket_username'], '')
        self.assertEqual(order['status'], 'processing')
        self.assertIsNotNone(order['paid_at'])
        self.assertAlmostEqual(order['auto_complete_at'] - order['paid_at'], 3600)
        self.assertIsNone(order['queue_client_id'])

    def test_admin_cannot_create_retired_spotify_plan(self):
        response = self.client.post('/api/admin/plans', headers=self.admin_headers, json={
            'name': 'Spotify Admin Plan', 'slug': 'spotify-admin-plan', 'service_type': 'spotify',
            'price_vnd': 20000, 'duration_days': 30, 'supported_platforms': 'all',
        })
        self.assertEqual(response.status_code, 400, response.get_json())
        self.assertEqual(response.get_json()['msg'], 'module_retired')

    def test_spotify_rejects_bad_links_and_invalid_optional_contacts(self):
        for identity in ('https://evil.test/user/a', 'https://open.spotify.com/playlist/abc',
                         'https://open.spotify.com.evil.test/user/a'):
            self.assertEqual(self.purchase(username=identity).status_code, 400)
        self.assertEqual(self.purchase(contact_zalo='abc').status_code, 400)
        self.assertEqual(self.purchase(contact_facebook='https://evil.test/x').status_code, 400)

    def test_spotify_does_not_block_locket_identity_checks(self):
        response = self.purchase(username='spotify-identity')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(db.has_in_flight_order_for_locket_username('spotify-identity')[0])
        order_id = response.get_json()['activation_order_id']
        db.get_conn().execute("UPDATE activation_orders SET status='completed' WHERE id=?", (order_id,))
        self.assertFalse(db.has_gold_history_for_locket_username('spotify-identity')[0])

    def test_admin_pending_includes_new_spotify_orders(self):
        order_id = self.purchase().get_json()['activation_order_id']
        pending = self.client.get('/api/admin/orders?status=manual_pending', headers=self.admin_headers).get_json()
        self.assertGreaterEqual(pending['manual_pending_count'], 1)
        self.assertIn(order_id, [order['id'] for order in pending['items']])

    def test_coin_transaction_validates_required_identity_itself(self):
        self._credit()
        status, _ = db.purchase_plan_with_coin_atomic(
            user_id=101, plan_id=self.spotify_plan, platform='ios',
            fulfillment_mode='manual_contact', locket_username='', idempotency_key='spotify-empty-direct')
        self.assertEqual(status, 'error')

    def test_contacts_and_coin_replay_are_preserved(self):
        payload = dict(username='contact-listener', contact_zalo='0912345678',
            contact_facebook='https://facebook.com/listener', idempotency_key='spotify-coin-replay')
        first = self.purchase(**payload)
        self.assertEqual(first.status_code, 200, first.get_json())
        order_id = first.get_json()['activation_order_id']
        order = db.get_activation_order_by_id(order_id)
        replay = self.purchase(**payload)
        self.assertEqual(replay.status_code, 200, replay.get_json())
        self.assertEqual(replay.get_json()['activation_order_id'], order_id)
        self.assertEqual(db.get_activation_order_by_id(order_id)['auto_complete_at'], order['auto_complete_at'])
        self.assertEqual(order['contact_zalo'], '0912345678')
        self.assertEqual(order['contact_facebook'], payload['contact_facebook'])

    def test_deadline_completion_is_idempotent_and_service_snapshot_survives_plan_edit(self):
        from locket.spotify_service import complete_due_orders
        order_id = self.purchase().get_json()['activation_order_id']
        order = db.get_activation_order_by_id(order_id)
        db.update_plan(self.spotify_plan, service_type='locket')
        try:
            complete_due_orders(now=order['auto_complete_at'] - 1)
            self.assertEqual(db.get_activation_order_by_id(order_id)['status'], 'processing')
            complete_due_orders(now=order['auto_complete_at'])
            completed = db.get_activation_order_by_id(order_id)
            self.assertEqual(completed['status'], 'completed')
            self.assertEqual(completed['completion_source'], 'automatic')
            complete_due_orders(now=order['auto_complete_at'] + 5)
            self.assertEqual(db.get_activation_order_by_id(order_id)['handled_at'], completed['handled_at'])
        finally:
            db.get_conn().execute("UPDATE plans SET service_type='spotify' WHERE id=?", (self.spotify_plan,))

    def test_admin_can_complete_early_and_terminal_orders_are_excluded(self):
        from locket.spotify_service import complete_due_orders
        for terminal in ('cancelled', 'refunded', 'failed'):
            order_id = self.purchase().get_json()['activation_order_id']
            db.get_conn().execute('UPDATE activation_orders SET status=? WHERE id=?', (terminal, order_id))
            complete_due_orders(now=time.time() + 7200)
            self.assertEqual(db.get_activation_order_by_id(order_id)['status'], terminal)
        order_id = self.purchase().get_json()['activation_order_id']
        response = self.client.post(f'/api/admin/orders/{order_id}/complete', headers=self.admin_headers, json={})
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(db.get_activation_order_by_id(order_id)['completion_source'], 'manual')
        complete_due_orders(now=time.time() + 7200)
        self.assertEqual(db.get_activation_order_by_id(order_id)['completion_source'], 'manual')

    def test_qr_clock_starts_on_confirmation_and_replay_does_not_reset_it(self):
        from locket.spotify_service import complete_due_orders
        response = self.historical_post('/api/spotify/payments', headers=self.headers, json={
            'plan_id': self.spotify_plan, 'spotify_uid': 'spotify:user:listener',
            'idempotency_key': 'spotify-qr-clock',
        })
        self.assertEqual(response.status_code, 200, response.get_json())
        data = response.get_json()
        order = db.get_activation_order_by_id(data['activation_order_id'])
        self.assertIsNone(order['auto_complete_at'])
        complete_due_orders(now=time.time() + 7200)
        self.assertEqual(db.get_activation_order_by_id(order['id'])['status'], 'awaiting_payment')
        status, _ = payment_service.confirm_payment(data['payment_id'], 'SPOTIFY_BANK_1', self.app)
        self.assertEqual(status, 'ok')
        paid = db.get_activation_order_by_id(order['id'])
        self.assertEqual(paid['status'], 'processing')
        self.assertAlmostEqual(paid['auto_complete_at'] - paid['paid_at'], 3600)
        payment_service.dispatch_paid_activation_order(order['id'], app=self.app)
        self.assertEqual(db.get_activation_order_by_id(order['id'])['auto_complete_at'], paid['auto_complete_at'])

    def test_deadline_survives_new_connection_and_migration_replay(self):
        from locket.spotify_service import complete_due_orders
        order_id = self.purchase().get_json()['activation_order_id']
        before = db.get_activation_order_by_id(order_id)
        db.close_conn()
        db.init(force=True)
        after = db.get_activation_order_by_id(order_id)
        self.assertEqual(after['auto_complete_at'], before['auto_complete_at'])
        complete_due_orders(now=after['auto_complete_at'])
        self.assertEqual(db.get_activation_order_by_id(order_id)['status'], 'completed')

    def test_background_worker_completes_without_a_customer_request(self):
        from locket.spotify_service import SpotifyCompletionWorker
        order_id = self.purchase().get_json()['activation_order_id']
        db.get_conn().execute('UPDATE activation_orders SET auto_complete_at=? WHERE id=?', (time.time() - 1, order_id))
        worker = SpotifyCompletionWorker(self.app)
        worker.start()
        try:
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline:
                if db.get_activation_order_by_id(order_id)['status'] == 'completed':
                    break
                threading.Event().wait(0.01)
            self.assertEqual(db.get_activation_order_by_id(order_id)['completion_source'], 'automatic')
        finally:
            worker.stop()

    def test_apis_reject_cross_service_plans(self):
        self._credit()
        for path in ('/api/orders/coin', '/api/payments/plan'):
            response = self.client.post(path, headers=self.headers, json={
                'plan_id': self.spotify_plan, 'platform': 'ios', 'username': 'listener'})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.get_json()['error'], 'wrong_service')
        response = self.historical_post('/api/spotify/orders/coin', headers=self.headers,
            json={'plan_id': self.auto_plan, 'spotify_uid': 'listener'})
        self.assertEqual(response.status_code, 400)

    def test_catalogs_and_order_detail_are_service_fenced(self):
        spotify = self.client.get('/api/spotify/plans').get_json()
        self.assertEqual([p['id'] for p in spotify['plans'] if p['id'] == self.spotify_plan], [])
        legacy = self.client.get('/api/plans').get_json()
        self.assertNotIn(self.spotify_plan, [p['id'] for p in legacy['plans']])
        order_id = self.purchase().get_json()['activation_order_id']
        self.assertEqual(self.client.get(f'/api/orders/{order_id}', headers=self.headers).status_code, 404)
        detail = self.client.get(f'/api/spotify/orders/{order_id}', headers=self.headers).get_json()['order']
        self.assertEqual(detail['spotify_uid'], 'listener')
        self.assertNotIn('locket_username', detail)

    def test_spotify_paid_orders_notify_telegram_once_for_coin_and_qr(self):
        with patch('locket.notifications.notify_paid_order') as notify:
            first = self.purchase(username='notify-coin', idempotency_key='notify-coin')
            self.assertEqual(first.status_code, 200, first.get_json())
            replay = self.purchase(username='notify-coin', idempotency_key='notify-coin')
            self.assertEqual(replay.status_code, 200)
            notify.assert_called_once_with(first.get_json()['activation_order_id'])
        with patch('locket.notifications.notify_paid_order') as notify:
            qr = self.historical_post('/api/spotify/payments', headers=self.headers, json={
                'plan_id': self.spotify_plan, 'spotify_uid': 'notify-qr', 'idempotency_key': 'notify-qr'}).get_json()
            notify.assert_not_called()
            payment_service.confirm_payment(qr['payment_id'], 'NOTIFY_QR_BANK', self.app)
            payment_service.confirm_payment(qr['payment_id'], 'NOTIFY_QR_BANK', self.app)
            self.assertEqual(notify.call_count, 1)
            self.assertEqual(notify.call_args.args[0], qr['activation_order_id'])

    def test_spotify_qr_replay_conflicts_renew_and_cancel(self):
        payload = {'plan_id': self.spotify_plan, 'spotify_uid': 'qr-lifecycle', 'idempotency_key': 'qr-lifecycle'}
        first = self.historical_post('/api/spotify/payments', headers=self.headers, json=payload).get_json()
        replay = self.historical_post('/api/spotify/payments', headers=self.headers, json=payload).get_json()
        self.assertEqual(first['payment_id'], replay['payment_id'])
        conflict = self.historical_post('/api/spotify/payments', headers=self.headers, json={**payload, 'spotify_uid': 'different'})
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(self.client.get('/api/payments/' + first['payment_code'], headers=self.headers).status_code, 400)
        self.assertEqual(self.client.post('/api/spotify/payments/' + first['payment_code'] + '/cancel', headers=self.headers, json={}).status_code, 200)
        renewed = self.client.post('/api/spotify/payments/' + first['payment_code'] + '/renew', headers=self.headers, json={})
        self.assertEqual(renewed.status_code, 409, renewed.get_json())
        self.assertEqual(renewed.get_json()['error'], 'module_retired')
        self.assertEqual(db.get_payment_order_by_id(first['payment_id'])['status'], 'cancelled')

    def test_migration_moves_identity_and_corrects_only_legacy_plan_metadata(self):
        from locket.spotify.service import migrate
        order_id = self.purchase().get_json()['activation_order_id']
        before = db.get_activation_order_by_id(order_id)
        conn = db.get_conn()
        conn.execute("UPDATE activation_orders SET locket_username=spotify_uid, spotify_uid=NULL WHERE id=?", (order_id,))
        conn.execute("UPDATE plans SET name=?,duration_days=30,duration_unit=NULL,duration_value=NULL,short_description='' WHERE id=?", ('Spotify premium 6 tháng', self.spotify_plan))
        migrate(conn)
        migrate(conn)
        after = db.get_activation_order_by_id(order_id)
        self.assertEqual(after['spotify_uid'], 'listener')
        self.assertEqual(after['locket_username'], '')
        self.assertEqual(after['auto_complete_at'], before['auto_complete_at'])
        self.assertEqual(after['duration_days_snapshot'], before['duration_days_snapshot'])
        plan = db.get_plan_by_id(self.spotify_plan)
        self.assertEqual(plan['price_vnd'], 20000)
        self.assertEqual(plan['duration_days'], 180)
        self.assertEqual(plan['duration_unit'], 'month')
        self.assertNotIn('Locket', plan['short_description'])

    def test_spotify_explicit_month_duration_and_custom_description(self):
        plan_id = self.historical_plan(name='Spotify 6 tháng', slug='spotify-six-months', service_type='spotify',
            duration_value=6, duration_unit='month', short_description='Custom shop description')
        plan = db.get_plan_by_id(plan_id)
        self.assertEqual(plan['duration_days'], 180)
        self.assertEqual(plan['duration_value'], 6)
        self.assertEqual(plan['short_description'], 'Custom shop description')

    def test_distinct_coin_keys_do_not_charge_same_inflight_spotify_uid_twice(self):
        self.assertEqual(self.purchase(username='guard-uid', idempotency_key='guard-1').status_code, 200)
        second = self.purchase(username='guard-uid', idempotency_key='guard-2')
        self.assertEqual(second.status_code, 400)

    def test_coin_retry_survives_hidden_plan(self):
        first = self.purchase(username='hidden-replay', idempotency_key='hidden-replay').get_json()
        db.update_plan(self.spotify_plan, is_active=0)
        try:
            response = self.purchase(username='hidden-replay', idempotency_key='hidden-replay')
            self.assertEqual(response.status_code, 200, response.get_json())
            self.assertEqual(response.get_json()['activation_order_id'], first['activation_order_id'])
        finally:
            db.get_conn().execute('UPDATE plans SET is_active=1 WHERE id=?', (self.spotify_plan,))

    def test_spotify_order_and_payment_are_owner_only(self):
        order_id = self.purchase().get_json()['activation_order_id']
        self.assertEqual(self.client.get(f'/api/spotify/orders/{order_id}', headers=self.admin_headers).status_code, 404)
        qr = self.historical_post('/api/spotify/payments', headers=self.headers, json={
            'plan_id': self.spotify_plan, 'spotify_uid': 'private-qr', 'idempotency_key': 'private-qr'}).get_json()
        self.assertEqual(self.client.get('/api/spotify/payments/' + qr['payment_code'], headers=self.admin_headers).status_code, 404)
        self.assertEqual(self.client.post('/api/spotify/payments/' + qr['payment_code'] + '/cancel', headers=self.admin_headers, json={}).status_code, 404)


if __name__ == '__main__':
    unittest.main()
