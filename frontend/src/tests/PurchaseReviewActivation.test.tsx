import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {ActivationWizard} from '../pages/dashboard/ActivationWizard';
import {fetchPurchaseReview} from '../api/checkoutReview';
import * as api from '../api/endpoints';
import {makeReview} from './purchaseReviewTestSupport';
import type {PlanItem} from '../types/api';

vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({success: vi.fn()})}));
vi.mock('../api/endpoints', () => ({fetchPlatformConfig: vi.fn(), lunakeyLookup: vi.fn(), fetchUserInfo: vi.fn(),
  fetchGoldCheck: vi.fn(), clearGoldCheckCache: vi.fn(), purchasePlanWithCoin: vi.fn(), createPlanPayment: vi.fn(),
  validateCoupon: vi.fn(), renewPayment: vi.fn(), cancelPayment: vi.fn(), fetchQueueStatus: vi.fn(),
  fetchOrderDetail: vi.fn(), fetchPaymentStatus: vi.fn(), createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn()}));

const plan: PlanItem = {id: 99, name: 'Locket Pro đã chọn', slug: 'pro-review', duration_days: 30,
  price_vnd: 10000, price_coin: 10, supported_platforms: 'ios', ios_fulfillment_mode: 'manual_contact',
  android_fulfillment_mode: 'disabled', activation_provider: 'manual_locket_pro', features: ['Hỗ trợ thủ công']};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchPlatformConfig).mockResolvedValue({success: true} as any);
  vi.mocked(api.lunakeyLookup).mockResolvedValue({success: true, lookup_token: 'lookup-proof', profile: {uid: 'uid-1', username: 'photo.user', name: 'Photo User', has_gold: false}});
  vi.mocked(fetchPurchaseReview).mockImplementation(async (draft) => ({success: true, review: makeReview(draft, {name: plan.name})}));
  vi.mocked(api.purchasePlanWithCoin).mockResolvedValue({success: true, activation_order_id: 7, status: 'paid', fulfillment_mode: 'manual_contact'} as any);
  vi.mocked(api.createPlanPayment).mockResolvedValue({success: true, payment_id: 2, payment_code: 'PAY2', activation_order_id: 7,
    transfer_code: 'PAY002', amount_vnd: 10000, coin_amount: 10, qr_url: 'https://example.invalid/qr', expires_at: Date.now() / 1000 + 600} as any);
});
afterEach(cleanup);

it('manual Pro accepts recipient input without a Gold lookup or renewal gate', async () => {
  render(<OverlayProvider><ActivationWizard plans={[plan]} isLoadingPlans={false} userCoinBalance={100}
    onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Locket Pro đã chọn/}));
  fireEvent.click(await screen.findByRole('button', {name: /Chọn gói này/i}));
  expect(screen.queryByRole('button', {name: /Tra cứu/})).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Username hoặc link Locket/i), {target: {value: 'https://locket.cam/huydev204'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục nhập liên hệ/}));
  expect(screen.getByLabelText(/Số điện thoại Zalo/)).toBeInTheDocument();
  expect(api.lunakeyLookup).not.toHaveBeenCalled();
  expect(api.fetchUserInfo).not.toHaveBeenCalled();
  expect(api.fetchGoldCheck).not.toHaveBeenCalled();
});

async function ready() {
  render(<OverlayProvider><ActivationWizard plans={[plan]} isLoadingPlans={false} userCoinBalance={100}
    onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Locket Pro đã chọn/}));
  fireEvent.click(await screen.findByRole('button', {name: /Chọn gói này/i}));
  fireEvent.change(screen.getByPlaceholderText(/huydev/), {target: {value: 'photo.user'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục.*liên hệ/}));
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/), {target: {value: '0912345678'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
}

it('only debits Coin after showing the actual recipient, contact and explicit confirmation', async () => {
  await ready();
  fireEvent.click(screen.getByRole('button', {name: /Xác nhận thanh toán ngay/}));
  expect(api.purchasePlanWithCoin).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog', {name: /kiểm tra.*gói/i});
  expect(dialog).toHaveTextContent('photo.user');
  expect(dialog).toHaveTextContent('0912345678');
  fireEvent.click(within(dialog).getByRole('button', {name: /Xác nhận mua.*10 Coin/i}));
  await waitFor(() => expect(api.purchasePlanWithCoin).toHaveBeenCalledWith(expect.objectContaining({review_token: 'test-review-token', lookup_token: undefined, username: 'photo.user'})));
  expect(api.lunakeyLookup).not.toHaveBeenCalled();
  const guide = await screen.findByRole('region', {name: 'Hướng dẫn cài đặt Pro'});
  expect(within(guide).getByRole('status')).toHaveTextContent('Admin sẽ gửi cho bạn một link DNS');
  expect(within(guide).getByText('Cài đặt → Đã tải hồ sơ → Cài đặt')).toBeVisible();
  expect(within(guide).getByText('Xóa Locket → App Store → Tải lại → Đăng nhập tài khoản cũ')).toBeVisible();
});

it('selecting VietQR never creates a payment until its separate review is confirmed', async () => {
  await ready();
  fireEvent.click(screen.getByRole('button', {name: /VietQR Tự động/}));
  await waitFor(() => expect(screen.getByRole('button', {name: /Kiểm tra gói.*tạo QR/i})).toBeInTheDocument());
  expect(api.createPlanPayment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: /Kiểm tra gói.*tạo QR/i}));
  const dialog = await screen.findByRole('dialog', {name: /kiểm tra.*gói/i});
  expect(api.createPlanPayment).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', {name: /Xác nhận tạo QR/i}));
  await waitFor(() => expect(api.createPlanPayment).toHaveBeenCalledWith(expect.objectContaining({review_token: 'test-review-token'})));
  await screen.findByText('PAY002');
  expect(screen.queryByRole('region', {name: 'Hướng dẫn cài đặt Pro'})).not.toBeInTheDocument();
});
