import React, {useEffect} from 'react';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {ActivationWizard} from '../pages/dashboard/ActivationWizard';
import {PurchaseGuideProvider, usePurchaseGuide} from '../features/purchaseGuide/PurchaseGuideProvider';
import {GuideCompanion} from '../features/purchaseGuide/GuideCompanion';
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

const plan: PlanItem = {id: 99, name: 'Locket Pro được hướng dẫn', slug: 'pro-guide', duration_days: 30,
  price_vnd: 10000, price_coin: 10, supported_platforms: 'ios', ios_fulfillment_mode: 'manual_contact',
  android_fulfillment_mode: 'disabled', activation_provider: 'manual_locket_pro', features: ['Hỗ trợ thủ công']};

function StartGuide() {
  const start = usePurchaseGuide()!.start;
  useEffect(() => {start('activation');}, [start]);
  return null;
}
beforeEach(() => {
  vi.clearAllMocks();localStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 150, 250, 80));
  vi.mocked(api.fetchPlatformConfig).mockResolvedValue({success: true} as any);
  vi.mocked(api.lunakeyLookup).mockResolvedValue({success: true, lookup_token: 'lookup-proof', profile: {uid: 'uid-1', username: 'photo.user', name: 'Photo User', has_gold: false}});
  vi.mocked(fetchPurchaseReview).mockImplementation(async draft => ({success: true, review: makeReview(draft, {name: plan.name})}));
});
afterEach(() => {cleanup();vi.restoreAllMocks();});

it('follows recipient input, contact and payment actions without requiring a lookup', async () => {
  const unrelated = vi.fn();
  render(<MemoryRouter initialEntries={['/dashboard?tab=wizard&service=pro']}><OverlayProvider><PurchaseGuideProvider scope="user:71">
    <StartGuide/><button onClick={unrelated}>Đổi module khác</button>
    <ActivationWizard plans={[plan]} isLoadingPlans={false} userCoinBalance={100}
      onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} />
    <GuideCompanion authenticated />
  </PurchaseGuideProvider></OverlayProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Locket Pro được hướng dẫn/}));
  fireEvent.click(await screen.findByRole('button', {name: /Chọn gói này/i}));
  expect(await screen.findByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.username');
  fireEvent.click(screen.getByRole('button', {name: 'Đổi module khác'}));
  expect(unrelated).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', {name: /^Tiếp$/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: /Chưa biết lấy link hoặc username/}));
  const helpDialog = await screen.findByRole('dialog', {name: 'Cách lấy link hoặc username Locket'});
  expect(screen.queryByTestId('purchase-guide-spotlight')).not.toBeInTheDocument();
  fireEvent.click(within(helpDialog).getByRole('button', {name: 'Đã hiểu, quay lại nhập'}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.username'));
  fireEvent.change(screen.getByPlaceholderText(/huydev/), {target: {value: 'photo.user'}});
  expect(api.lunakeyLookup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục.*liên hệ/}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.contact'));
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/), {target: {value: '123'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
  expect(screen.getByText('Số điện thoại Zalo phải có từ 9 đến 15 chữ số.')).toBeInTheDocument();
  expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.contact');
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/), {target: {value: '0912345678'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.payment-method'));
  fireEvent.click(screen.getByRole('button', {name: 'Quay lại', exact: true}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.contact'));
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.payment-method'));
  fireEvent.click(screen.getByRole('button', {name: /Ví xu Locket/}));
  await waitFor(() => expect(screen.getByTestId('purchase-guide-spotlight')).toHaveAttribute('data-guide-target', 'activation.payment-review'));
  fireEvent.click(screen.getByRole('button', {name: /Xác nhận thanh toán ngay/}));
  const dialog = await screen.findByRole('dialog', {name: /kiểm tra.*gói/i});
  const confirm = await within(dialog).findByRole('button', {name: /Xác nhận mua.*10 Coin/i});
  expect(confirm).toHaveAttribute('data-guide-confirm', 'true');
  expect(api.purchasePlanWithCoin).not.toHaveBeenCalled();
  expect(api.createPlanPayment).not.toHaveBeenCalled();
});
