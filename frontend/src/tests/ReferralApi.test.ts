import {beforeEach, expect, it, vi} from 'vitest';
import {apiClient} from '../api/client';
import {fetchAdminRedemptions, fetchReferralConfig, fetchReferralUsers, saveReferralConfig, transitionRedemption} from '../features/referrals/api';
vi.mock('../api/client', () => ({apiClient: vi.fn().mockResolvedValue({success: true})}));
beforeEach(() => vi.clearAllMocks());
it('routes every admin request through the existing /api proxy', async () => {
  await fetchReferralConfig();
  await saveReferralConfig({enabled: true, redemption_enabled: true, reward_plan_id: 4});
  await fetchAdminRedemptions(0, 'pending', 'alice');
  await fetchReferralUsers(0, 'alice');
  await transitionRedemption(8, 'complete', 'Đã giao, REF-8');
  expect(vi.mocked(apiClient).mock.calls.map(([url]) => url)).toEqual([
    '/api/admin/referrals/config', '/api/admin/referrals/config',
    '/api/admin/referrals/redemptions?limit=10&offset=0&status=pending&q=alice',
    '/api/admin/referrals/users?limit=10&offset=0&q=alice', '/api/admin/referrals/redemptions/8/complete',
  ]);
});
