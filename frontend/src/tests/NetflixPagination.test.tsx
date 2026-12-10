import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {AdminKeyOrders} from '../pages/admin/AdminKeyOrders';
import * as api from '../api/netflix';
import type {AdminNetflixOrder} from '../api/netflix';
import {deferred, history, order, payment, setupNetflixMocks} from './netflixTestSupport';

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn(),
  fetchAdminNetflix: vi.fn(), fetchAdminNetflixOrders: vi.fn(), reconcileAdminNetflixOrder: vi.fn(), refundAdminNetflixOrder: vi.fn(),
  resumeAdminNetflixProvider: vi.fn(), retryAdminNetflixOrder: vi.fn(), syncAdminNetflixCatalog: vi.fn(), updateAdminNetflixProduct: vi.fn()}));
beforeEach(setupNetflixMocks);
afterEach(cleanup);

it('opens an older customer key on the next history page', async () => {
  const old = {...order, id: 1, order_code: 'NF-OLDEST', status: 'completed' as const};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, offset) => Promise.resolve(history(offset ? [old] : [order], 31)));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: {...old, key: 'OLDER-KEY'}});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Trang sau'}));
  fireEvent.click(await screen.findByRole('button', {name: /NF-OLDEST/}));
  await screen.findByText('OLDER-KEY');
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(5, 5);
});

it('keeps an active QR visible when changing history page', async () => {
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, offset) => Promise.resolve(history(offset ? [{...order, id: 122}] : [pending], 31)));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  await waitFor(() => expect(api.fetchNetflixOrders).toHaveBeenCalledWith(5, 5));
  expect(screen.getByText('NF042')).toBeInTheDocument();
});

it('loads older admin reconciliation orders and stays on their page after retry', async () => {
  const old: AdminNetflixOrder = {id: 1, order_code: 'NF-ADMIN-OLD', user_id: 1, username: 'buyer', email: 'buyer@example.invalid',
    plan_code: '1m', plan_name_snapshot: 'Netflix Test', amount_vnd: 10000, coin_amount: 10, payment_method: 'qr',
    status: 'awaiting_reconciliation', provider_request_id: 'REQUEST-OLD', created_at: 1, updated_at: 1};
  vi.mocked(api.fetchAdminNetflix).mockResolvedValue({success: true, status: {enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false, pause_reason: null}, products: [], jobs: {}});
  vi.mocked(api.fetchAdminNetflixOrders).mockImplementation((_limit, offset) => Promise.resolve({success: true, items: offset === 90 ? [old] : [], total: 101, limit: 30, offset: offset || 0}));
  vi.mocked(api.retryAdminNetflixOrder).mockResolvedValue({success: true});
  render(<AdminKeyOrders />);
  const next = await screen.findByRole('button', {name: 'Trang sau'});
  for (let i = 0; i < 3; i++) {
    await waitFor(() => expect(next).not.toBeDisabled());
    await act(async () => fireEvent.click(next));
  }
  await screen.findByText('NF-ADMIN-OLD');
  fireEvent.click(screen.getByRole('button', {name: /Thử lại/}));
  await waitFor(() => expect(api.retryAdminNetflixOrder).toHaveBeenCalledWith(1));
  await waitFor(() => expect(api.fetchAdminNetflixOrders).toHaveBeenLastCalledWith(30, 90));
});

it('shows multiple bank receipts to the administrator', async () => {
  vi.mocked(api.fetchAdminNetflix).mockResolvedValue({success: true, status: {enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false, pause_reason: null}, products: [], jobs: {}});
  vi.mocked(api.fetchAdminNetflixOrders).mockResolvedValue({success: true, total: 1, items: [{...order, user_id: 1, username: 'buyer', email: 'buyer@example.invalid', provider_request_id: 'TEST', payment_review: {
    reason: 'multiple_paid_payments', payments: [{id: 1, payment_code: 'PAY-1', amount_vnd: 10000, bank_transaction_id: 'BANK-EXTRA-1', paid_at: 1},
      {id: 2, payment_code: 'PAY-2', amount_vnd: 10000, bank_transaction_id: 'BANK-EXTRA-2', paid_at: 2}],
  }}]});
  render(<AdminKeyOrders />);
  await screen.findByText(/Có nhiều khoản thanh toán/);
  expect(screen.getByText(/BANK-EXTRA-2/)).toBeInTheDocument();
});

it('ignores an old history request after navigating to a newer page', async () => {
  const slow = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const older = {...order, id: 2, order_code: 'NF-PAGE2', status: 'completed' as const};
  let requests = 0;
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit) => limit === 30 ? Promise.resolve(history([], 31))
    : ++requests === 1 ? Promise.resolve(history([order], 31)) : requests === 2 ? slow.promise : Promise.resolve(history([older], 31)));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /NF-TEST123/});
  fireEvent.click(screen.getByRole('button', {name: 'Làm mới danh mục'}));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '10'}});
  await screen.findByRole('button', {name: /NF-PAGE2/});
  await waitFor(() => expect(screen.getByRole('button', {name: 'Trang sau'})).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  await screen.findByRole('button', {name: /NF-PAGE2/});
  await act(async () => slow.resolve(history([order], 31)));
  expect(screen.getByRole('button', {name: /NF-PAGE2/})).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-TEST123/})).not.toBeInTheDocument();
});


it('changes key history size while an older page is loading without replacing current results', async () => {
  const slow = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const fresh = {...order, id: 22, order_code: 'NF-SIZE15'};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit, offset) => offset ? slow.promise : Promise.resolve(history(limit === 15 ? [fresh] : [order], 31)));
  render(<NetflixStore historyOnly onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /NF-TEST123/});
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '15'}});
  await screen.findByRole('button', {name: /NF-SIZE15/});
  expect(api.fetchNetflixOrders).toHaveBeenLastCalledWith(15, 0);
  await act(async () => slow.resolve(history([order], 99)));
  expect(screen.getByText('Trang 1/3 · 31 đơn')).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-TEST123/})).not.toBeInTheDocument();
});

it('keeps the new history loading when an obsolete manual refresh fails', async () => {
  let rejectOld!: (error: Error) => void;
  const oldRefresh = new Promise<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>((_resolve, reject) => {rejectOld = reject;});
  const nextSize = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  let requests = 0;
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit) => limit === 30 ? Promise.resolve(history([], 31))
    : ++requests === 1 ? Promise.resolve(history([order], 31)) : requests === 2 ? oldRefresh : nextSize.promise);
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /NF-TEST123/});
  fireEvent.click(screen.getByRole('button', {name: 'Làm mới danh mục'}));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '15'}});
  await act(async () => rejectOld(new Error('old refresh failure')));
  expect(screen.getByText('Đang tải lịch sử đơn...')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => nextSize.resolve(history([], 0)));
  expect(screen.getByText('Trang 1/1 · 0 đơn')).toBeInTheDocument();
});

it('restores a pending QR ranked seventh while displaying only the first five history rows', async () => {
  const recent = Array.from({length: 6}, (_, index) => ({...order, id: 200 + index, order_code: `NF-RECENT-${index}`, status: 'completed' as const}));
  const pending = {...order, id: 300, order_code: 'NF-SEVENTH', status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit) => Promise.resolve(history([...recent, pending].slice(0, limit), 7)));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(5, 0);
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 0);
  expect(screen.getByText('Trang 1/2 · 7 đơn')).toBeInTheDocument();
  expect(screen.getByRole('button', {name: /NF-RECENT-4/})).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-RECENT-5|NF-SEVENTH/})).not.toBeInTheDocument();
});

it('discards a recovery QR from the former product section', async () => {
  const recovery = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit, _offset, kind) => limit === 30 ? recovery.promise : Promise.resolve(history(kind === 'locket' ? [] : [order], kind === 'locket' ? 0 : 7)));
  const view = render(<NetflixStore productType="netflix" onBalanceChanged={vi.fn()} />);
  await waitFor(() => expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 0, 'netflix'));
  view.rerender(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} />);
  await screen.findByText('Trang 1/1 · 0 đơn');
  await act(async () => recovery.resolve(history([pending], 7)));
  expect(screen.queryByRole('heading', {name: 'Thanh toán VietQR'})).not.toBeInTheDocument();
});

it('discards an obsolete recovery after resizing and restores only the new size recovery', async () => {
  const recovery = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  let recoveries = 0;
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit) => limit === 30
    ? ++recoveries === 1 ? recovery.promise : Promise.resolve(history([], 20))
    : Promise.resolve(history([order], 20)));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await waitFor(() => expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 0));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '10'}});
  await screen.findByText('Trang 1/2 · 20 đơn');
  await act(async () => recovery.resolve(history([pending], 20)));
  expect(screen.queryByRole('heading', {name: 'Thanh toán VietQR'})).not.toBeInTheDocument();
});

it.each(['active first page', 'small history', 'history only', 'detail only'])('avoids a recovery query for %s', async (scenario) => {
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([scenario === 'active first page' ? pending : order], scenario === 'small history' ? 1 : 20));
  render(<NetflixStore onBalanceChanged={vi.fn()} historyOnly={scenario === 'history only'} detailOnly={scenario === 'detail only'} detailOrder={scenario === 'detail only' ? order : undefined} />);
  await act(async () => {});
  expect(vi.mocked(api.fetchNetflixOrders).mock.calls.some(([limit]) => limit === 30)).toBe(false);
});

it('keeps the current QR when a delayed recovery finds another payment', async () => {
  const recovery = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrders>>>();
  const currentPayment = {...payment, payment_id: 987, payment_code: 'NF-CURRENT', transfer_code: 'CURRENT987'};
  const currentOrder = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment: currentPayment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((limit) => limit === 30 ? recovery.promise : Promise.resolve(history([order], 20)));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: currentOrder});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: /NF-TEST123/}));
  await screen.findByText('CURRENT987');
  await act(async () => recovery.resolve(history([{...currentOrder, id: 555, payment}], 20)));
  expect(screen.getByText('CURRENT987')).toBeInTheDocument();
  expect(screen.queryByText('NF042')).not.toBeInTheDocument();
});
