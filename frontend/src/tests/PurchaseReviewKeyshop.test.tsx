import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {apiClient} from '../api/client';
import * as api from '../api/netflix';

vi.mock('../api/client', async (original) => ({...await original<typeof import('../api/client')>(), apiClient: vi.fn()}));
vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));

const product = {plan: 'locket-30', product: 'locket' as const, name: 'Locket Gold key 30 ngày', months: 1,
  duration_days: 30, price: 20000, stock: 5, available: true};
const order = {id: 91, order_code: 'LK-TEST91', plan_code: product.plan, plan_name_snapshot: product.name,
  product_type: 'locket' as const, months_snapshot: 1, duration_days_snapshot: 30, unit_price_vnd: 20000,
  amount_vnd: 20000, coin_amount: 20, payment_method: 'coin' as const, payment_order_id: null,
  status: 'queued' as const, created_at: 1, updated_at: 1, activation_url: 'https://example.invalid/'};
const payment = {payment_id: 22, payment_code: 'TEST22', transfer_code: 'TEST022', amount_vnd: 20000,
  qr_url: 'https://example.invalid/qr.png', status: 'pending', expires_at: Date.now() / 1000 + 600};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchNetflixProducts).mockResolvedValue({success: true, data: {products: [product], currency: 'VND', enabled: true}});
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue({success: true, items: [], total: 0, limit: 30, offset: 0});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order});
  vi.mocked(api.purchaseNetflixWithCoin).mockResolvedValue({success: true, order, remaining_balance: 80, idempotent: false});
  vi.mocked(api.createNetflixPayment).mockResolvedValue({success: true, order: {...order, status: 'awaiting_payment', payment_method: 'qr', payment}, payment});
  vi.mocked(apiClient).mockImplementation(async (_url, options) => {
    const draft = JSON.parse(String(options?.body));
    return {success: true, review: {review_token: 'review-key-91', expires_at: Date.now() / 1000 + 180,
      server_time: Date.now() / 1000, source: 'keyshop', method: draft.method, product: 'locket', name: product.name,
      duration: {value: 30, unit: 'days'}, fulfillment: 'key_delivery', recipient: {label: 'Nhận key', value: 'buyer'},
      platform: null, contact: {zalo: null, facebook: null}, features: ['Nhận key trong tài khoản web'], original_vnd: 20000,
      discount_vnd: 0, total_vnd: 20000, total_coin: 20, coupon_code: null, balance_coin: 100,
      balance_after_coin: draft.method === 'coin' ? 80 : null, notices: ['Chờ nhà cung cấp bàn giao key.']}} as any;
  });
});
afterEach(cleanup);
const mount = () => render(<OverlayProvider><NetflixStore productType="locket" onBalanceChanged={vi.fn()} /></OverlayProvider>);

it.each(['coin', 'qr'] as const)('requires package review before creating a %s purchase', async (method) => {
  mount();
  fireEvent.click(await screen.findByRole('button', {name: method === 'coin' ? 'Mua bằng Coin' : 'VietQR'}));
  expect(api.purchaseNetflixWithCoin).not.toHaveBeenCalled();
  expect(api.createNetflixPayment).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog', {name: /kiểm tra.*gói/i});
  expect(dialog).toHaveTextContent(product.name);
  expect(dialog).toHaveTextContent('30 ngày');
  expect(dialog).toHaveTextContent('buyer');
  fireEvent.click(within(dialog).getByRole('button', {name: method === 'coin' ? /Xác nhận mua.*20 Coin/i : /Xác nhận tạo QR/i}));
  await waitFor(() => expect(method === 'coin' ? api.purchaseNetflixWithCoin : api.createNetflixPayment)
    .toHaveBeenCalledWith(product.plan, expect.any(String), 'review-key-91'));
});

it('returning from the review never creates an order or reserves a QR', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', {name: 'VietQR'}));
  const dialog = await screen.findByRole('dialog', {name: /kiểm tra.*gói/i});
  fireEvent.click(within(dialog).getByRole('button', {name: 'Quay lại chỉnh sửa'}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(api.purchaseNetflixWithCoin).not.toHaveBeenCalled();
  expect(api.createNetflixPayment).not.toHaveBeenCalled();
});
