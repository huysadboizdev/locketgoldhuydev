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
  expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 30);
});

it('keeps an active QR visible when changing history page', async () => {
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.fetchNetflixOrders).mockImplementation((_limit, offset) => Promise.resolve(history(offset ? [{...order, id: 122}] : [pending], 31)));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  await waitFor(() => expect(api.fetchNetflixOrders).toHaveBeenCalledWith(30, 30));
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
  vi.mocked(api.fetchNetflixOrders).mockResolvedValueOnce(history([order], 31))
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValue(history([older], 31));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  await screen.findByRole('button', {name: /NF-TEST123/});
  fireEvent.click(screen.getByRole('button', {name: 'Làm mới danh mục'}));
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  await screen.findByRole('button', {name: /NF-PAGE2/});
  await act(async () => slow.resolve(history([order], 31)));
  expect(screen.getByRole('button', {name: /NF-PAGE2/})).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: /NF-TEST123/})).not.toBeInTheDocument();
});
