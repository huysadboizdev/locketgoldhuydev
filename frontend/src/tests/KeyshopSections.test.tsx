import React from 'react';
import {act, cleanup, fireEvent, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import * as api from '../api/netflix';
import {confirmPurchase, deferred, history, order, payment, product, setupNetflixMocks, renderWithOverlay as render} from './netflixTestSupport';
vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
const gold = {...product, product: 'locket' as const, plan: 'supplier-locket-code', name: 'Supplier Locket', price: 247000, stock: 23};
beforeEach(() => {
  setupNetflixMocks();
  vi.mocked(api.fetchNetflixProducts).mockResolvedValue({success: true,
    data: {products: [product, gold], currency: 'VND', enabled: true}});
});
afterEach(() => {cleanup(); vi.useRealTimers();});

it('shows only the Locket catalog with the exact synchronized price, stock and purchase code', async () => {
  const owned = {...order, product_type: 'locket' as const, plan_code: gold.plan};
  vi.mocked(api.purchaseNetflixWithCoin).mockResolvedValue({success: true, order: owned, remaining_balance: 753, idempotent: false});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: owned});
  render(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);
  const card = (await screen.findByRole('heading', {name: gold.name})).closest('article')!;
  expect(screen.queryByRole('heading', {name: product.name})).not.toBeInTheDocument();
  expect(screen.getByRole('heading', {name: 'Locket Gold', level: 1})).toBeInTheDocument();
  expect(within(card).getByText('247.000 ₫')).toBeInTheDocument();
  expect(within(card).getByText('Còn 23')).toBeInTheDocument();
  fireEvent.click(within(card).getByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  await waitFor(() => expect(api.purchaseNetflixWithCoin).toHaveBeenCalledWith(gold.plan, expect.any(String), 'test-review-token'));
  expect(api.fetchNetflixProducts).toHaveBeenCalledWith();
});

it('shows only Netflix catalog cards in the Netflix section', async () => {
  render(<NetflixStore productType="netflix" onBalanceChanged={vi.fn()} />);
  await screen.findByRole('heading', {name: product.name});
  expect(screen.queryByRole('heading', {name: gold.name})).not.toBeInTheDocument();
  expect(screen.getByRole('heading', {name: 'Netflix', level: 1})).toBeInTheDocument();
});

it('preserves a Locket QR but hides it and its history in the Netflix section', async () => {
  const pending = {...order, product_type: 'locket' as const, plan_code: gold.plan,
    payment_method: 'qr' as const, status: 'awaiting_payment' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, _offset, kind) =>
    Promise.resolve(history(kind === 'netflix' ? [] : [pending])));
  vi.mocked(api.createNetflixPayment).mockResolvedValue({success: true, order: pending, payment});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: pending});
  const callback = vi.fn();
  const view = render(<NetflixStore productType="locket" onBalanceChanged={callback} />);
  const card = (await screen.findByRole('heading', {name: gold.name})).closest('article')!;
  fireEvent.click(within(card).getByRole('button', {name: 'VietQR'}));
  await confirmPurchase();
  await waitFor(() => expect(api.createNetflixPayment).toHaveBeenCalledWith(gold.plan, expect.any(String), 'test-review-token'));
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  view.rerender(<NetflixStore productType="netflix" onBalanceChanged={callback} />);
  await screen.findByText('Chưa có đơn Netflix.');
  expect(screen.queryByRole('heading', {name: 'Thanh toán VietQR'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-TEST123/})).not.toBeInTheDocument();
  view.rerender(<NetflixStore productType="locket" onBalanceChanged={callback} />);
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  expect(screen.getByText(payment.transfer_code)).toBeInTheDocument();
  expect(screen.getByRole('button', {name: /NF-TEST123/})).toBeInTheDocument();
  expect(api.createNetflixPayment).toHaveBeenCalledTimes(1);
  expect(api.cancelNetflixPayment).not.toHaveBeenCalled();
});

it('shows only history and totals for the current product instead of filtering a mixed page', async () => {
  const goldOrder = {...order, id: 700, order_code: 'LK-HISTORY', product_type: 'locket' as const, plan_name_snapshot: 'Owned Locket history'};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, _offset, kind) =>
    Promise.resolve(kind === 'locket' ? history([goldOrder], 1) : history([order], 35)));
  const view = render(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /LK-HISTORY/});
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 0, 'locket');
  expect(screen.getByText('Trang 1/1 · 1 đơn')).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-TEST123/})).not.toBeInTheDocument();
  view.rerender(<NetflixStore productType="netflix" onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /NF-TEST123/});
  expect(screen.queryByRole('button', {name: /LK-HISTORY/})).not.toBeInTheDocument();
  expect(screen.getByText('Trang 1/2 · 35 đơn')).toBeInTheDocument();
});

it('resets pagination and ignores the previous product response arriving late', async () => {
  const slow = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const goldOrder = {...order, id: 700, order_code: 'LK-ONLY', product_type: 'locket' as const};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, offset, kind) =>
    kind === 'locket' ? Promise.resolve(history([goldOrder], 1)) : offset ? slow.promise : Promise.resolve(history([order], 35)));
  const view = render(<NetflixStore productType="netflix" onBalanceChanged={vi.fn()} />);
  await screen.findByText('Trang 1/2 · 35 đơn');
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  await waitFor(() => expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 30, 'netflix'));
  view.rerender(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /LK-ONLY/});
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 0, 'locket');
  await act(async () => slow.resolve(history([{...order, order_code: 'NF-STALE'}], 35)));
  expect(screen.queryByRole('button', {name: /NF-STALE/})).not.toBeInTheDocument();
  expect(screen.getByText('Trang 1/1 · 1 đơn')).toBeInTheDocument();
});

it('keeps the Locket payment visible when polling reports an underpaid transfer', async () => {
  vi.useFakeTimers();
  const qr = {...payment, expires_at: Date.now() / 1000 + 600};
  const pending = {...order, product_type: 'locket' as const, status: 'awaiting_payment' as const,
    payment_method: 'qr' as const, payment: qr};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([pending]));
  vi.mocked(api.fetchNetflixPaymentStatus).mockResolvedValue({success: true, payment: {status: 'underpaid'}, order: pending});
  await act(async () => {render(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);});
  expect(screen.getByRole('heading', {name: 'Thanh toán VietQR'})).toBeInTheDocument();
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});
  expect(api.fetchNetflixPaymentStatus).toHaveBeenCalled();
  expect(screen.getByRole('heading', {name: 'Thanh toán VietQR'})).toBeInTheDocument();
});

it('ignores a Locket detail response arriving after Netflix restores its own QR', async () => {
  const slow = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrder>>>();
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  const goldOrder = {...pending, id: 700, order_code: 'LK-SLOW-DETAIL', product_type: 'locket' as const};
  const netflixOrder = {...pending, product_type: 'netflix' as const,
    payment: {...payment, payment_id: 701, payment_code: 'NF-OWN-QR', transfer_code: 'NETFLIX-OWN-TRANSFER'}};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, _offset, kind) =>
    Promise.resolve(history([kind === 'locket' ? goldOrder : netflixOrder])));
  vi.mocked(api.fetchNetflixOrder).mockReturnValue(slow.promise);
  const view = render(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: /LK-SLOW-DETAIL/}));
  view.rerender(<NetflixStore productType="netflix" onBalanceChanged={vi.fn()} />);
  await screen.findByText('NETFLIX-OWN-TRANSFER');
  await act(async () => slow.resolve({success: true, order: goldOrder}));
  expect(screen.getByRole('heading', {name: 'Thanh toán VietQR'})).toBeInTheDocument();
  expect(screen.getByText('NETFLIX-OWN-TRANSFER')).toBeInTheDocument();
});
