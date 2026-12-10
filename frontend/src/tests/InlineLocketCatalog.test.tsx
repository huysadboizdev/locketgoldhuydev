import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ActivationWizard} from '../pages/dashboard/ActivationWizard';
import {OverlayProvider} from '../context/OverlayContext';
import type {PlanItem} from '../types/api';
import * as api from '../api/netflix';
import {fetchPlatformConfig, purchasePlanWithCoin} from '../api/endpoints';
import {confirmPurchase, order, payment, product, setupNetflixMocks} from './netflixTestSupport';
vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
vi.mock('../api/endpoints', async (importOriginal) => ({...await importOriginal<typeof import('../api/endpoints')>(),
  fetchPlatformConfig: vi.fn().mockResolvedValue({success: true}), purchasePlanWithCoin: vi.fn()}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({success: vi.fn(), error: vi.fn()})}));

const gold = {...product, product: 'locket' as const, plan: 'exact-supplier-locket', name: 'Locket Gold thường từ API', price: 247000, stock: 23};
const pro: PlanItem = {id: 9, name: 'Pro admin supplied', slug: 'pro-admin', duration_days: 365,
  price_vnd: 100000, price_coin: 100, features: ['Admin supplied benefit'], supported_platforms: 'ios',
  service_type: 'locket', activation_provider: 'manual_locket_pro', ios_fulfillment_mode: 'manual_contact'};
const pending = {...order, product_type: 'locket' as const, plan_code: gold.plan, plan_name_snapshot: gold.name,
  status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
const renderWizard = () => render(<OverlayProvider><ActivationWizard plans={[pro]} isLoadingPlans={false}
  includeLocketKeys userCoinBalance={1000} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);

beforeEach(() => {
  setupNetflixMocks();
  vi.mocked(fetchPlatformConfig).mockResolvedValue({success: true} as Awaited<ReturnType<typeof fetchPlatformConfig>>);
  vi.mocked(api.fetchNetflixProducts).mockResolvedValue({success: true,
    data: {products: [gold, product], currency: 'VND', enabled: true}});
});
afterEach(cleanup);

it('shows ordinary Locket alongside Pro in the same grid and filters locally', async () => {
  renderWizard();
  const title = await screen.findByRole('heading', {name: gold.name});
  const card = title.closest('article')!;
  const manual = screen.getByRole('button', {name: /Xem chi tiết gói Pro admin supplied/});
  expect(card.parentElement).toBe(manual.closest('article')!.parentElement);
  expect(within(card).getByText('247.000 ₫')).toBeInTheDocument();
  expect(within(card).getByText('Còn 23')).toBeInTheDocument();
  expect(screen.queryByRole('heading', {name: product.name})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Locket Gold'}));
  expect(screen.getByRole('heading', {name: gold.name})).toBeInTheDocument();
  expect(screen.queryByText(pro.name)).not.toBeInTheDocument();
  expect(screen.getByText(/Lựa chọn gói dịch vụ/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Locket Gold Pro 4 in 1'}));
  expect(screen.queryByRole('heading', {name: gold.name})).not.toBeInTheDocument();
  expect(screen.getByText(pro.name)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Tất cả'}));
  expect(screen.getByRole('heading', {name: gold.name})).toBeInTheDocument();
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(5, 0, 'locket');
});

it('opens the dedicated Pro module without a mixed catalog or Gold filters', () => {
  render(<OverlayProvider><ActivationWizard plans={[pro, {...pro, id: 12, name: 'Ordinary manual Gold', activation_provider: 'legacy'}]} isLoadingPlans={false} serviceScope="pro"
    includeLocketKeys userCoinBalance={1000} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} /></OverlayProvider>);
  expect(screen.getByRole('button', {name: /Xem chi tiết gói Pro admin supplied/})).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'Tất cả'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'Locket Gold', exact: true})).not.toBeInTheDocument();
  expect(screen.queryByText('Ordinary manual Gold')).not.toBeInTheDocument();
  expect(api.fetchNetflixProducts).not.toHaveBeenCalled();
});

it('uses the exact key product for QR and preserves payment across local filters', async () => {
  vi.mocked(api.createNetflixPayment).mockResolvedValue({success: true, order: pending, payment});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: pending});
  renderWizard();
  const card = (await screen.findByRole('heading', {name: gold.name})).closest('article')!;
  fireEvent.click(within(card).getByRole('button', {name: 'VietQR'}));
  await confirmPurchase();
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  expect(api.createNetflixPayment).toHaveBeenCalledWith(gold.plan, expect.any(String), 'test-review-token');
  fireEvent.click(screen.getByRole('button', {name: 'Locket Gold Pro 4 in 1'}));
  fireEvent.click(screen.getByRole('button', {name: 'Locket Gold'}));
  expect(screen.getByText(payment.transfer_code)).toBeInTheDocument();
  expect(api.createNetflixPayment).toHaveBeenCalledTimes(1);
  expect(api.cancelNetflixPayment).not.toHaveBeenCalled();
  expect(purchasePlanWithCoin).not.toHaveBeenCalled();
});

it('continues the manual Pro wizard without purchasing an API key', async () => {
  renderWizard();
  await screen.findByRole('heading', {name: gold.name});
  fireEvent.click(screen.getByRole('button', {name: /Xem chi tiết gói Pro admin supplied/}));
  fireEvent.click(await screen.findByRole('button', {name: /Chọn gói này/i}));
  expect(await screen.findByPlaceholderText(/huydev/)).toBeInTheDocument();
  expect(api.purchaseNetflixWithCoin).not.toHaveBeenCalled();
  expect(api.createNetflixPayment).not.toHaveBeenCalled();
});

it('keeps manual Pro plans available when loading the key API fails', async () => {
  vi.mocked(api.fetchNetflixProducts).mockRejectedValue(new Error('offline'));
  renderWizard();
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(screen.getByRole('button', {name: /Xem chi tiết gói Pro admin supplied/})).toBeInTheDocument();
});

it('keeps the key purchase retry identity when selecting Pro during an uncertain purchase', async () => {
  let rejectPurchase!: (reason: Error) => void;
  const slow = new Promise<Awaited<ReturnType<typeof api.purchaseNetflixWithCoin>>>((_resolve, reject) => {rejectPurchase = reject;});
  const created = {...order, product_type: 'locket' as const, plan_code: gold.plan, plan_name_snapshot: gold.name};
  vi.mocked(api.purchaseNetflixWithCoin).mockReturnValueOnce(slow).mockResolvedValue({success: true,
    order: created, remaining_balance: 753, idempotent: true});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: created});
  renderWizard();
  const card = (await screen.findByRole('heading', {name: gold.name})).closest('article')!;
  fireEvent.click(within(card).getByRole('button', {name: 'Mua bằng Coin'}));
  fireEvent.click(await screen.findByRole('button', {name: /^Xác nhận mua ·/}));
  const manual = screen.getByRole('button', {name: /Xem chi tiết gói Pro admin supplied/});
  fireEvent.click(manual);
  expect(screen.getByRole('dialog', {name: /kiểm tra.*gói/i})).toBeInTheDocument();
  await act(async () => rejectPurchase(new Error('purchase response lost')));
  fireEvent.click(manual);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'}));
  await waitFor(() => expect(api.purchaseNetflixWithCoin).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.purchaseNetflixWithCoin).mock.calls[1]).toEqual(vi.mocked(api.purchaseNetflixWithCoin).mock.calls[0]);
  await waitFor(() => expect(screen.queryByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'})).not.toBeInTheDocument());
  fireEvent.click(manual);
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});
