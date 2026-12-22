import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ReferralView} from '../features/referrals/ReferralView';
import * as api from '../features/referrals/api';
import {ApiError} from '../api/client';
import {fetchNetflixOrder} from '../api/netflix';
vi.mock('../features/referrals/api');
vi.mock('../api/netflix', () => ({fetchNetflixOrder: vi.fn()}));
vi.mock('../components/KeyDeliveryActions', () => ({KeyDeliveryActions: ({order}: {order: {key?: string}}) => <p>Key thưởng: {order.key}</p>}));
const pagination = {total: 0, limit: 10, offset: 0, has_more: false};
const summary = {code: 'ABCD2345', link_path: '/register?ref=ABCD2345', enabled: true, redemption_enabled: true,
  threshold: 12, reward_months: 1, reward_plan: {id: 4, name: 'Locket một tháng'}, progress: 0, registered_count: 12,
  qualified_count: 12, completed_cycles: 1, pending_months: 0, unlocked_months: 12, reserved_months: 0,
  used_months: 0, available_months: 12, debt_months: 0, can_redeem: true, blocked_reason: ''};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary}});
  vi.mocked(api.fetchInvitees).mockResolvedValue({success: true, items: [], pagination});
  vi.mocked(api.fetchLedger).mockResolvedValue({success: true, items: [], pagination});
  vi.mocked(api.fetchRedemptions).mockResolvedValue({success: true, items: [], pagination});
});
afterEach(cleanup);
it('shows reset progress separately from twelve spendable months', async () => {
  render(<ReferralView/>);
  expect(await screen.findByText('0/12')).toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Dùng 1 tháng miễn phí'})).toBeEnabled();
  expect(screen.getByLabelText('Tháng có thể dùng')).toHaveTextContent('12');
});
it('locks eleven pending months, with a visible reason', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, progress: 11, pending_months: 11,
    available_months: 0, qualified_count: 11, completed_cycles: 0, can_redeem: false, blocked_reason: 'Cần thêm 1 người mua hợp lệ.'}});
  render(<ReferralView/>);
  expect(await screen.findByText('11/12')).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'Dùng 1 tháng miễn phí'})).not.toBeInTheDocument();
  expect(screen.getByText('Cần thêm 1 người mua hợp lệ.')).toBeInTheDocument();
});
it('keeps used history visible at zero progress and reuses the same key after timeout', async () => {
  vi.mocked(api.fetchRedemptions).mockResolvedValue({success: true, items: [{id: 1, months: 1, recipient: 'a***z',
    plan_name: 'Locket một tháng', status: 'completed', created_at: 1797200000, completed_at: 1797201000, note: 'Đã gia hạn'}], pagination: {...pagination, total: 1}});
  vi.mocked(api.createRedemption).mockRejectedValueOnce(new ApiError('Mất kết nối, vui lòng thử lại.', 408));
  vi.mocked(api.createRedemption).mockResolvedValueOnce({success: true, redemption: {id: 2, months: 1, recipient: 'a***z', plan_name: 'Locket một tháng', status: 'pending', created_at: 1797202000}});
  render(<ReferralView/>);
  expect(await screen.findByText('Đã giao')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Tài khoản Locket nhận thưởng'), {target: {value: 'alice'}});
  fireEvent.click(screen.getByRole('button', {name: 'Dùng 1 tháng miễn phí'}));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 1 tháng'}));
  await screen.findByText(/Mất kết nối/);
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 1 tháng'}));
  await waitFor(() => expect(api.createRedemption).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.createRedemption).mock.calls[0][0]).toEqual(vi.mocked(api.createRedemption).mock.calls[1][0]);
});
it('refreshes the current history tab when a redemption finishes after switching tabs', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof api.createRedemption>>) => void;
  vi.mocked(api.createRedemption).mockImplementation(() => new Promise(done => {resolve = done;}));
  vi.mocked(api.fetchInvitees).mockResolvedValue({success: true, items: [{id: 5, display_name: 'A***e', status: 'qualified', created_at: 1797200000}], pagination: {...pagination, total: 1}});
  render(<ReferralView/>); await screen.findByText('0/12');
  fireEvent.change(screen.getByLabelText('Tài khoản Locket nhận thưởng'), {target: {value: 'alice'}});
  fireEvent.click(screen.getByRole('button', {name: 'Dùng 1 tháng miễn phí'}));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 1 tháng'}));
  fireEvent.click(screen.getByRole('tab', {name: 'Người được mời'}));
  await screen.findByText('A***e');
  resolve({success: true, redemption: {id: 2, months: 1, recipient: 'a***e', plan_name: 'Locket một tháng', status: 'pending', created_at: 1797200000}});
  await screen.findByText(/Đã ghi nhận yêu cầu #2/);
  await waitFor(() => expect(api.fetchInvitees).toHaveBeenCalledTimes(2));
  expect(api.fetchRedemptions).toHaveBeenCalledTimes(1);
  expect(screen.getByText('A***e')).toBeInTheDocument();
});

it('offers one, three, six and twelve month packages and sends the selected size', async () => {
  vi.mocked(api.createRedemption).mockResolvedValue({success: true, redemption: {id: 3, months: 3, recipient: 'a***e', plan_name: 'Locket một tháng', status: 'pending', created_at: 1797200000}});
  render(<ReferralView/>); await screen.findByText('0/12');
  const select = screen.getByLabelText('Gói tháng thưởng');
  expect(Array.from((select as HTMLSelectElement).options).map(option => option.value)).toEqual(['1','3','6','12']);
  fireEvent.change(select, {target: {value: '3'}});
  fireEvent.change(screen.getByLabelText('Tài khoản Locket nhận thưởng'), {target: {value: 'alice'}});
  fireEvent.click(screen.getByRole('button', {name: 'Dùng 3 tháng miễn phí'}));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 3 tháng'}));
  await waitFor(() => expect(api.createRedemption).toHaveBeenCalledWith(expect.objectContaining({months: 3, recipient: 'alice'})));
});

it('disables packages larger than the available balance', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, available_months: 3}});
  render(<ReferralView/>); await screen.findByText('0/12');
  expect(screen.getByRole('option', {name: '3 tháng'})).toBeEnabled();
  expect(screen.getByRole('option', {name: '6 tháng'})).toBeDisabled();
  expect(screen.getByRole('option', {name: '12 tháng'})).toBeDisabled();
});

const goldProducts = [
  {plan_code: 'gold_month', name: 'Locket Gold 1 tháng', months: 1 as const, duration_days: null, stock: 487, available: true},
  {plan_code: 'gold_quarter', name: 'Locket Gold 3 tháng', months: 3 as const, duration_days: null, stock: 500, available: true},
  {plan_code: 'gold_half', name: 'Locket Gold 6 tháng', months: 6 as const, duration_days: null, stock: 0, available: false},
  {plan_code: 'gold_year', name: 'Locket Gold 1 năm', months: 12 as const, duration_days: 365, stock: 454, available: true},
];
it('shows the actual Locket Gold catalog while rewards are paused, without requiring a Pro plan', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, progress: 12, points: 12, reward_plan: null,
    reward_source: 'locket_gold', reward_products: goldProducts, can_redeem: false, blocked_reason: 'redemption_disabled'}});
  render(<ReferralView/>);
  expect(await screen.findByText('Locket Gold 1 tháng')).toBeInTheDocument();
  expect(screen.getByText('Locket Gold 3 tháng')).toBeInTheDocument();
  expect(screen.queryByText('Admin chưa chọn gói Locket')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /Dùng .* tháng miễn phí/})).not.toBeInTheDocument();
});

it('redeems the selected real Gold product code and does not ask for a Locket recipient', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, progress: 12, points: 12, reward_plan: null,
    reward_source: 'locket_gold', reward_products: goldProducts}});
  vi.mocked(api.createRedemption).mockResolvedValue({success: true, redemption: {id: 4, months: 3, recipient: '',
    plan_name: 'Locket Gold 3 tháng', status: 'pending', created_at: 1797200000, reward_source: 'locket_gold', key_order_id: 40}});
  render(<ReferralView/>);
  const select = await screen.findByLabelText('Gói Locket Gold nhận thưởng');
  fireEvent.change(select, {target: {value: 'gold_quarter'}});
  expect(screen.queryByLabelText('Tài khoản Locket nhận thưởng')).not.toBeInTheDocument();
  expect(screen.getByRole('option', {name: /Locket Gold 6 tháng/})).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name: 'Dùng 3 tháng miễn phí'}));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 3 tháng'}));
  await waitFor(() => expect(api.createRedemption).toHaveBeenCalledWith(expect.objectContaining({months: 3, plan_code: 'gold_quarter'})));
});

it('opens the owned delivered reward key from the key order linked in history', async () => {
  vi.mocked(api.fetchRedemptions).mockResolvedValue({success: true, items: [{id: 4, months: 3, recipient: '',
    plan_name: 'Locket Gold 3 tháng', status: 'completed', created_at: 1797200000, reward_source: 'locket_gold', key_order_id: 40}], pagination: {...pagination, total: 1}});
  vi.mocked(fetchNetflixOrder).mockResolvedValue({success: true, order: {id: 40, status: 'completed', product_type: 'locket', key: 'GOLD-REWARD-TEST'} as never});
  render(<ReferralView/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Xem key thưởng #4'}));
  expect(await screen.findByText('Key thưởng: GOLD-REWARD-TEST')).toBeInTheDocument();
  expect(fetchNetflixOrder).toHaveBeenCalledWith(40);
});

it('keeps actual Gold stock visible when the provider is paused', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, progress: 12, points: 12, reward_plan: null,
    reward_source: 'locket_gold', reward_products: [{...goldProducts[0], available: false}],
    can_redeem: false, blocked_reason: 'reward_product_unavailable'}});
  render(<ReferralView/>);
  expect(await screen.findByText('1 tháng · Còn 487 · Tạm ngưng')).toBeInTheDocument();
});

it('keeps twelve points until delivery and lets the customer choose any stocked Gold duration', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, progress: 12, points: 12, reward_plan: null,
    reward_source: 'locket_gold', reward_products: goldProducts,
    reserved_points: 0, used_points: 0, available_months: 0, completed_cycles: 0}});
  render(<ReferralView/>);
  expect(await screen.findByText('12/12')).toBeInTheDocument();
  expect(screen.getByLabelText('Điểm hiện tại')).toHaveTextContent('12');
  expect(screen.getByRole('option', {name: /Locket Gold 1 năm/})).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Gói Locket Gold nhận thưởng'), {target: {value: 'gold_year'}});
  fireEvent.click(screen.getByRole('button', {name: 'Dùng 12 tháng miễn phí'}));
  expect(screen.getByRole('region', {name: 'Xác nhận đổi thưởng'})).toHaveTextContent('toàn bộ điểm về 0 sau khi giao key thành công');
  expect(screen.queryByText(/Đổi bằng .* tháng thưởng/)).not.toBeInTheDocument();
});

it('submits one Gold gift with thirteen points without a month balance', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, reward_plan: null,
    reward_source: 'locket_gold', reward_products: goldProducts, progress: 13, points: 13, available_months: 0}});
  vi.mocked(api.createRedemption).mockResolvedValue({success: true, redemption: {id: 7, months: 1, recipient: '',
    plan_name: 'Locket Gold 1 tháng', status: 'pending', created_at: 1797200000}});
  render(<ReferralView/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Dùng 1 tháng miễn phí'}));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận đổi 1 tháng'}));
  await waitFor(() => expect(api.createRedemption).toHaveBeenCalledWith(expect.objectContaining({plan_code: 'gold_month', months: 1})));
  expect(screen.getByText('13/12')).toBeInTheDocument();
});

it('shows used points in gift history after the current points reset to zero', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, reward_source: 'locket_gold',
    reward_products: goldProducts, points: 0, progress: 0, used_points: 15, can_redeem: false, blocked_reason: 'insufficient_points'}});
  vi.mocked(api.fetchRedemptions).mockResolvedValue({success: true, items: [{id: 8, months: 6, recipient: '',
    plan_name: 'Locket Gold 6 tháng', status: 'completed', created_at: 1797200000, reward_source: 'locket_gold', points_spent: 15}], pagination: {...pagination, total: 1}});
  render(<ReferralView/>);
  expect(await screen.findByText('Đã dùng 15 điểm')).toBeInTheDocument();
  expect(screen.getByText('0/12')).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /Dùng .* tháng miễn phí/})).not.toBeInTheDocument();
});

it('renders the point journal with point units and readable labels', async () => {
  vi.mocked(api.fetchReferral).mockResolvedValue({success: true, referral: {...summary, reward_source: 'locket_gold',
    reward_products: goldProducts, progress: 0, points: 0, can_redeem: false}});
  vi.mocked(api.fetchLedger).mockResolvedValue({success: true, items: [{id: 9, kind: 'point_spent', unit: 'points',
    months: 0, points: -13, created_at: 1797200000}], pagination: {...pagination, total: 1}});
  render(<ReferralView/>);
  fireEvent.click(screen.getByRole('tab', {name: 'Lịch sử thưởng'}));
  expect(await screen.findByText('Đã dùng điểm nhận quà')).toBeInTheDocument();
  expect(screen.getByText('-13 điểm')).toBeInTheDocument();
});
