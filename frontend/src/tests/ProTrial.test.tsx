import React from 'react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {OverlayProvider} from '../context/OverlayContext';
import {ActivationWizard} from '../pages/dashboard/ActivationWizard';
import {fetchPurchaseReview} from '../api/checkoutReview';
import {apiClient} from '../api/client';
import * as api from '../api/endpoints';
import {makeReview} from './purchaseReviewTestSupport';
import type {PlanItem} from '../types/api';

vi.mock('../api/client', async importOriginal => ({...await importOriginal<typeof import('../api/client')>(), apiClient: vi.fn()}));
vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({success: vi.fn()})}));
vi.mock('../api/endpoints', () => ({fetchPlatformConfig: vi.fn(), lunakeyLookup: vi.fn(), fetchUserInfo: vi.fn(),
  fetchGoldCheck: vi.fn(), clearGoldCheckCache: vi.fn(), purchasePlanWithCoin: vi.fn(), createPlanPayment: vi.fn(),
  validateCoupon: vi.fn(), renewPayment: vi.fn(), cancelPayment: vi.fn(), fetchQueueStatus: vi.fn(),
  fetchOrderDetail: vi.fn(), fetchPaymentStatus: vi.fn(), createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn()}));

const plan: PlanItem = {id: 9, name: 'Dùng thử Pro', slug: 'trial', duration_days: 1, price_vnd: 5000,
  price_coin: 5, supported_platforms: 'ios', ios_fulfillment_mode: 'manual_contact',
  android_fulfillment_mode: 'disabled', activation_provider: 'manual_locket_pro', features: []};

function status(free_remaining = 2, used = false) {
  return {success: true, trial: {free_remaining, daily_limit: 2, used, pending: false, eligible: !used,
    day: '2026-12-10', server_time: Date.now()/1000, resets_at: Date.now()/1000+3600,
    price_vnd: free_remaining && !used ? 0 : 5000,
    message: used ? 'Bạn đã sử dụng lượt dùng thử duy nhất. Vui lòng chọn gói Pro chính thức.'
      : free_remaining ? `Hôm nay còn ${free_remaining}/2 suất dùng thử miễn phí.`
      : 'Hôm nay đã đủ 2 suất dùng thử miễn phí. Bạn có thể dùng thử với giá 5.000đ.'}};
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(apiClient).mockResolvedValue(status());
  vi.mocked(api.fetchPlatformConfig).mockResolvedValue({success: true} as any);
  vi.mocked(api.purchasePlanWithCoin).mockResolvedValue({success: true, activation_order_id: 77, status: 'paid', order: {is_free_trial: 1}} as any);
  vi.mocked(fetchPurchaseReview).mockImplementation(async draft => ({success: true,
    review: makeReview(draft, {original_vnd: 5000, discount_vnd: 5000, total_vnd: 0, total_coin: 0,
      balance_coin: 0, balance_after_coin: 0, trial: {is_free: true, day: '2026-12-10', free_remaining: 2}})}));
});
afterEach(cleanup);

function show() {
  render(<OverlayProvider><ActivationWizard plans={[plan]} isLoadingPlans={false} userCoinBalance={0}
    onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);
}
async function ready() {
  show();
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Dùng thử Pro/}));
  const select = await screen.findByRole('button', {name: /Chọn gói này/i});
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.click(select);
  fireEvent.change(screen.getByLabelText(/Username hoặc link Locket/i), {target: {value: 'trial.user'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục nhập liên hệ/}));
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/), {target: {value: '0912345678'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
}

it('keeps the trial card compact and checks availability only after opening its details', async () => {
  show();
  const card = screen.getByRole('button', {name: /Xem chi tiết gói Dùng thử Pro/}).closest('article')!;
  expect(within(card).getByText('5.000 VNĐ')).toBeInTheDocument();
  expect(within(card).getByText('hoặc 5 Coin')).toBeInTheDocument();
  expect(within(card).getByText('Dùng thử ngay')).toBeInTheDocument();
  expect(within(card).queryByText(/suất dùng thử|Mỗi tài khoản|00:00|Miễn phí · 0đ/)).not.toBeInTheDocument();
  expect(apiClient).not.toHaveBeenCalled();
  fireEvent.click(card);
  expect(await within(screen.getByRole('dialog')).findByText(/Hôm nay còn 2\/2 suất dùng thử miễn phí/)).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).getByText('0 VNĐ')).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).getByText('0 Coin')).toBeInTheDocument();
  expect(apiClient).toHaveBeenCalledWith('/api/pro-trial/status', {cache: 'no-store'});
});

it('confirms a zero-price trial without funding or QR', async () => {
  await ready();
  const claim = await screen.findByRole('button', {name: /^Nhận dùng thử miễn phí$/});
  expect(screen.queryByRole('button', {name: /Nạp thêm/})).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /VietQR Tự động/})).not.toBeInTheDocument();
  fireEvent.click(claim);
  const confirm = await screen.findByRole('button', {name: /Xác nhận nhận miễn phí/});
  expect(screen.getByRole('dialog')).toHaveTextContent('0 đ');
  expect(api.purchasePlanWithCoin).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(api.purchasePlanWithCoin).toHaveBeenCalledWith(expect.objectContaining({review_token: 'test-review-token'})));
  expect(api.createPlanPayment).not.toHaveBeenCalled();
});

it('explains the 5,000 VND price when both free slots are gone', async () => {
  vi.mocked(apiClient).mockResolvedValue(status(0));
  await ready();
  expect(await screen.findByText(/Hôm nay đã đủ 2 suất/)).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /^Nhận dùng thử miễn phí$/})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: /VietQR Tự động/})).toBeInTheDocument();
});

it('shows the lifetime restriction and disables trial selection after either free or paid use', async () => {
  vi.mocked(apiClient).mockResolvedValue(status(2, true));
  show();
  expect(screen.queryByText(/Bạn đã sử dụng lượt dùng thử duy nhất/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Dùng thử Pro/}));
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByText(/Bạn đã sử dụng lượt dùng thử duy nhất/)).toBeInTheDocument();
  expect(within(dialog).getByRole('button', {name: /Chọn gói này/i})).toBeDisabled();
});
