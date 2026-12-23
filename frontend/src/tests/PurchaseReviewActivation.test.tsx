import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {ActivationWizard} from '../pages/dashboard/ActivationWizard';
import {fetchPurchaseReview} from '../api/checkoutReview';
import * as api from '../api/endpoints';
import {makeReview} from './purchaseReviewTestSupport';
import type {PlanItem} from '../types/api';
import {fetchPackageCouponOffers} from '../features/packageCoupons/api';
vi.mock('../features/packageCoupons/api',()=>({fetchPackageCouponOffers:vi.fn()}));

vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));
const toastSuccess=vi.hoisted(()=>vi.fn());
vi.mock('../hooks/useToast', () => ({useToast: () => ({success: toastSuccess})}));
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

it('applies the coupon chosen on the Pro card to its review and purchase', async () => {
  vi.mocked(fetchPackageCouponOffers).mockResolvedValue({success:true,offers:[{coupon_id:3,code:'PROONCE',name:'Pro offer',target_type:'plan',plan_id:plan.id,discount_type:'percent',discount_value:10,original_vnd:10000,original_coin:10,discount_vnd:1000,discount_coin:1,final_vnd:9000,final_coin:9,ends_at:null}]});
  vi.mocked(api.validateCoupon).mockResolvedValue({success:true,valid:true,code:'PROONCE',original_vnd:10000,original_coin:10,discount_vnd:1000,discount_coin:1,final_vnd:9000,final_coin:9} as any);
  vi.mocked(fetchPurchaseReview).mockImplementation(async draft=>({success:true,review:makeReview(draft,{coupon_code:'PROONCE',discount_vnd:1000,total_vnd:9000,total_coin:9})}));
  render(<OverlayProvider><ActivationWizard currentUserId={1} plans={[plan]} isLoadingPlans={false} userCoinBalance={100} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()}/></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng mã PROONCE'}));
  fireEvent.click(screen.getByRole('button',{name:/Chọn gói này/i}));
  fireEvent.change(screen.getByPlaceholderText(/huydev/),{target:{value:'photo.user'}});
  fireEvent.click(screen.getByRole('button',{name:/Tiếp tục.*liên hệ/}));
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/),{target:{value:'0912345678'}});
  fireEvent.click(screen.getByRole('button',{name:/Tiếp tục thanh toán/}));
  await waitFor(()=>expect(api.validateCoupon).toHaveBeenCalledWith('PROONCE',plan.id));
  await screen.findByText(/Đã áp dụng mã/i);
  expect(toastSuccess).toHaveBeenCalledWith('Áp dụng mã thành công',expect.stringContaining('PROONCE'),expect.any(Object));
  fireEvent.click(screen.getByRole('button',{name:/Xác nhận thanh toán ngay/}));
  const dialog=await screen.findByRole('dialog',{name:/kiểm tra.*gói/i});
  expect(fetchPurchaseReview).toHaveBeenCalledWith(expect.objectContaining({coupon_code:'PROONCE',plan_id:plan.id}));
  fireEvent.click(within(dialog).getByRole('button',{name:/Xác nhận mua.*9 Coin/i}));
  await waitFor(()=>expect(api.purchasePlanWithCoin).toHaveBeenCalledWith(expect.objectContaining({coupon_code:'PROONCE',plan_id:plan.id})));
});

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

async function ready(currentUserId?:number) {
  const view=render(<OverlayProvider><ActivationWizard currentUserId={currentUserId} plans={[plan]} isLoadingPlans={false} userCoinBalance={100}
    onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Locket Pro đã chọn/}));
  fireEvent.click(await screen.findByRole('button', {name: /Chọn gói này/i}));
  fireEvent.change(screen.getByPlaceholderText(/huydev/), {target: {value: 'photo.user'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục.*liên hệ/}));
  fireEvent.change(screen.getByLabelText(/Số điện thoại Zalo/), {target: {value: '0912345678'}});
  fireEvent.click(screen.getByRole('button', {name: /Tiếp tục thanh toán/}));
  return view;
}

it('does not apply or notify a slow Pro quotation after the account changes',async()=>{
  let finish!:(value:any)=>void;
  vi.mocked(api.validateCoupon).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const view=await ready(1);
  fireEvent.change(screen.getByPlaceholderText(/Nhập mã ưu đãi/),{target:{value:'OLD20'}});
  fireEvent.click(screen.getByRole('button',{name:'Áp dụng'}));
  view.rerender(<OverlayProvider><ActivationWizard currentUserId={2} plans={[plan]} isLoadingPlans={false} userCoinBalance={100} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()}/></OverlayProvider>);
  await act(async()=>finish({success:true,valid:true,code:'OLD20',discount_vnd:2000,final_vnd:8000,original_vnd:10000,original_coin:10,discount_coin:2,final_coin:8}));
  expect(toastSuccess).not.toHaveBeenCalled();expect(screen.queryByText(/Đã áp dụng mã/i)).not.toBeInTheDocument();
});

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
