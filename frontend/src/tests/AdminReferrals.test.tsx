import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AdminReferrals} from '../features/referrals/AdminReferrals';
import * as api from '../features/referrals/api';
vi.mock('../features/referrals/api');
const pagination = {total: 0, limit: 10, offset: 0, has_more: false};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchReferralConfig).mockResolvedValue({success: true,
    config: {enabled: false, redemption_enabled: false, reward_plan_id: null, threshold: 12, reward_months: 1, reward_source: 'locket_gold'},
    products: [{plan_code: 'lk_1m', name: 'Locket Gold 1 tháng', months: 1, duration_days: null, stock: 487, available: true}],
    plans: [{id: 4, name: 'Locket Pro không dùng làm thưởng'}]});
  vi.mocked(api.fetchAdminRedemptions).mockResolvedValue({success: true, items: [], pagination});
  vi.mocked(api.fetchReferralUsers).mockResolvedValue({success: true, items: [], pagination});
});
afterEach(cleanup);
it('explains one Gold gift and clears points only after successful delivery', async () => {
  render(<AdminReferrals/>);
  expect(await screen.findByText(/Từ 12 điểm.*một gói Locket Gold.*giao key thành công/)).toBeInTheDocument();
  expect(screen.queryByText(/chốt 12 tháng/)).not.toBeInTheDocument();
});
it('shows current and spent points for modern referrers', async () => {
  vi.mocked(api.fetchReferralUsers).mockResolvedValue({success: true, items: [{id: 3, username: 'alice',
    registered_count: 30, qualified_count: 27, progress: 13, points: 13, used_points: 14,
    debt_points: 0, completed_cycles: 1, available_months: 0, used_months: 0, debt_months: 0}], pagination: {...pagination, total: 1}});
  render(<AdminReferrals/>);
  fireEvent.click(screen.getByRole('tab', {name: 'Người giới thiệu'}));
  expect(await screen.findByText(/Điểm hiện tại:.*13/)).toBeInTheDocument();
  expect(screen.getByText(/Đã dùng: 14 điểm/)).toBeInTheDocument();
});
it('saves the Locket Gold catalog source without requiring a manual Pro plan', async () => {
  vi.mocked(api.saveReferralConfig).mockResolvedValue({success: true, config: {enabled: true, redemption_enabled: true, reward_plan_id: null, threshold: 12, reward_months: 1, reward_source: 'locket_gold'}});
  render(<AdminReferrals/>);
  await screen.findByText('Locket Gold 1 tháng');
  expect(screen.queryByLabelText('Gói Locket thưởng cố định')).not.toBeInTheDocument();
  expect(screen.queryByText('Locket Pro không dùng làm thưởng')).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Bật ghi nhận referral'));
  fireEvent.click(screen.getByLabelText('Bật đổi thưởng'));
  fireEvent.click(screen.getByRole('button', {name: 'Lưu cấu hình referral'}));
  await waitFor(() => expect(api.saveReferralConfig).toHaveBeenCalledWith({enabled: true, redemption_enabled: true, reward_source: 'locket_gold'}));
});
it('requires an evidence note when completing an attempted delivery', async () => {
  vi.mocked(api.fetchAdminRedemptions).mockResolvedValue({success: true,
    items: [{id: 8, user_id: 3, username: 'alice', recipient: 'alice.lock', plan_name: 'Locket một tháng', months: 1, status: 'processing', created_at: 1797200000}], pagination: {...pagination, total: 1}});
  vi.mocked(api.transitionRedemption).mockResolvedValue({success: true, redemption: {id: 8, recipient: 'alice.lock', plan_name: 'Locket một tháng', months: 1, status: 'completed', created_at: 1797200000}});
  render(<AdminReferrals/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Xác nhận đã giao #8'}));
  expect(screen.getByRole('button', {name: 'Xác nhận thao tác'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Lý do hoặc bằng chứng giao thưởng'), {target: {value: 'Đã gia hạn, mã xử lý REF-8'}});
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận thao tác'}));
  await waitFor(() => expect(api.transitionRedemption).toHaveBeenCalledWith(8, 'complete', 'Đã gia hạn, mã xử lý REF-8'));
});
it('does not offer ordinary rejection after an external delivery attempt', async () => {
  vi.mocked(api.fetchAdminRedemptions).mockResolvedValue({success: true,
    items: [{id: 9, recipient: 'bob', plan_name: 'Locket một tháng', months: 1, status: 'review', created_at: 1797200000}], pagination: {...pagination, total: 1}});
  render(<AdminReferrals/>);
  await screen.findByText('Chờ đối soát');
  expect(screen.queryByRole('button', {name: 'Từ chối #9'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Đối soát không giao, trả tháng #9'})).toBeInTheDocument();
});
it('refreshes current users rather than old requests after completing a delivery', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof api.transitionRedemption>>) => void;
  vi.mocked(api.transitionRedemption).mockImplementation(() => new Promise(done => {resolve = done;}));
  const row = {id: 8, user_id: 3, username: 'alice', recipient: 'alice.lock', plan_name: 'Locket một tháng', months: 1, status: 'processing', created_at: 1797200000};
  vi.mocked(api.fetchAdminRedemptions).mockResolvedValue({success: true, items: [row], pagination: {...pagination, total: 1}});
  vi.mocked(api.fetchReferralUsers).mockResolvedValue({success: true, items: [{id: 3, username: 'alice', registered_count: 12, qualified_count: 12, progress: 0, completed_cycles: 1, available_months: 11, used_months: 1, debt_months: 0}], pagination: {...pagination, total: 1}});
  render(<AdminReferrals/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Xác nhận đã giao #8'}));
  fireEvent.change(screen.getByLabelText('Lý do hoặc bằng chứng giao thưởng'), {target: {value: 'Đã gia hạn, mã xử lý REF-8'}});
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận thao tác'}));
  fireEvent.click(screen.getByRole('tab', {name: 'Người giới thiệu'}));
  await screen.findByText(/Vòng hiện tại 0\/12/);
  resolve({success: true, redemption: {...row, status: 'completed'}});
  await screen.findByText('Đã cập nhật yêu cầu và sổ thưởng.');
  await waitFor(() => expect(api.fetchReferralUsers).toHaveBeenCalledTimes(2));
  expect(api.fetchAdminRedemptions).toHaveBeenCalledTimes(1);
});

it('can pause redemption while keeping accrual enabled even when Gold stock is empty', async () => {
  vi.mocked(api.fetchReferralConfig).mockResolvedValue({success: true,
    config: {enabled: true, redemption_enabled: true, reward_plan_id: null, threshold: 12, reward_months: 1, reward_source: 'locket_gold'},
    products: [{plan_code: 'lk_1m', name: 'Locket Gold 1 tháng', months: 1, duration_days: null, stock: 0, available: false}]});
  vi.mocked(api.saveReferralConfig).mockResolvedValue({success: true,
    config: {enabled: true, redemption_enabled: false, reward_plan_id: null, threshold: 12, reward_months: 1, reward_source: 'locket_gold'}});
  render(<AdminReferrals/>); await screen.findByText('Locket Gold 1 tháng');
  fireEvent.click(screen.getByLabelText('Bật đổi thưởng'));
  expect(screen.getByRole('button', {name: 'Lưu cấu hình referral'})).toBeEnabled();
  fireEvent.click(screen.getByRole('button', {name: 'Lưu cấu hình referral'}));
  await waitFor(() => expect(api.saveReferralConfig).toHaveBeenCalledWith({enabled: true, redemption_enabled: false, reward_source: 'locket_gold'}));
});
