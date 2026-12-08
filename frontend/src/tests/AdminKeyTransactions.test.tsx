import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AdminNetflix} from '../pages/admin/AdminNetflix';
import {AdminKeyOrders} from '../pages/admin/AdminKeyOrders';
import {OverlayProvider} from '../context/OverlayContext';
import * as keys from '../api/netflix';
import {fetchAdminPayments} from '../api/adminEndpoints';
import type {AdminNetflixOrder} from '../api/netflix';

vi.mock('../api/netflix');
vi.mock('../api/adminEndpoints', () => ({fetchAdminPayments: vi.fn(), manuallyConfirmAdminPayment: vi.fn(), rejectAdminPayment: vi.fn()}));
const owned: AdminNetflixOrder = {id: 19, order_code: 'NF-TRANSACTION', user_id: 1, username: 'buyer', email: 'buyer@example.invalid',
  product_type: 'locket', plan_code: 'supplier-code', plan_name_snapshot: 'Locket key fixture', amount_vnd: 10000, coin_amount: 10,
  payment_method: 'qr', status: 'awaiting_reconciliation', provider_request_id: 'REQUEST-19', created_at: 1, updated_at: 1};
const history = (items: AdminNetflixOrder[], total = items.length) => ({success: true, items, total, limit: 30, offset: 0});
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(keys.fetchAdminNetflix).mockResolvedValue({success: true, products: [], jobs: {},
    status: {enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false, pause_reason: null}});
  vi.mocked(keys.fetchAdminNetflixOrders).mockResolvedValue(history([owned]));
  vi.mocked(fetchAdminPayments).mockResolvedValue({success: true, items: [], total: 0, page: 1, limit: 10, pages: 1,
    pagination: {total: 0, page: 1, limit: 10, pages: 1}});
});
afterEach(cleanup);
const renderTransactions = () => render(<OverlayProvider><AdminKeyOrders /></OverlayProvider>);

it('keeps only catalog management and a Transactions link on the key catalog page', async () => {
  const navigate = vi.fn();
  render(<AdminNetflix onGoToTransactions={navigate} />);
  await screen.findByRole('heading', {name: 'Cửa hàng key Netflix & Locket'});
  await waitFor(() => expect(keys.fetchAdminNetflix).toHaveBeenCalled());
  expect(keys.fetchAdminNetflixOrders).not.toHaveBeenCalled();
  expect(screen.queryByText('NF-TRANSACTION')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', {name: 'Đơn mua và đối soát'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Xem đơn trong Giao dịch'}));
  expect(navigate).toHaveBeenCalledOnce();
});

it('shows key orders in Transactions without fetching or showing a second payment history', async () => {
  renderTransactions();
  await screen.findByText('NF-TRANSACTION');
  expect(keys.fetchAdminNetflixOrders).toHaveBeenCalledWith(30, 0);
  expect(keys.fetchAdminNetflix).not.toHaveBeenCalled();
  expect(fetchAdminPayments).not.toHaveBeenCalled();
});

it('keeps the current key page after retry and uses the existing reconciliation endpoint', async () => {
  vi.mocked(keys.fetchAdminNetflixOrders).mockImplementation((_limit, offset) => Promise.resolve(history(offset ? [owned] : [], 31)));
  vi.mocked(keys.retryAdminNetflixOrder).mockResolvedValue({success: true});
  vi.mocked(keys.reconcileAdminNetflixOrder).mockResolvedValue({success: true, found: false});
  renderTransactions();
  fireEvent.click(await screen.findByRole('button', {name: 'Trang sau'}));
  await screen.findByText('NF-TRANSACTION');
  fireEvent.click(screen.getByRole('button', {name: /Thử lại/}));
  await waitFor(() => expect(keys.retryAdminNetflixOrder).toHaveBeenCalledWith(19));
  await waitFor(() => expect(keys.fetchAdminNetflixOrders).toHaveBeenLastCalledWith(30, 30));
  await waitFor(() => expect(screen.getByRole('button', {name: /Đối soát/})).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', {name: /Đối soát/}));
  await waitFor(() => expect(keys.reconcileAdminNetflixOrder).toHaveBeenCalledWith(19));
});

it('validates the refund reference and preserves duplicate-payment review in Transactions', async () => {
  vi.mocked(keys.fetchAdminNetflixOrders).mockResolvedValue(history([{...owned, status: 'refund_pending', payment_review: {
    reason: 'multiple_paid_payments', payments: [{id: 1, payment_code: 'PAID-1', amount_vnd: 10000, bank_transaction_id: 'BANK-REVIEW', paid_at: 1}]}}]));
  vi.mocked(keys.refundAdminNetflixOrder).mockResolvedValue({success: true});
  renderTransactions();
  await screen.findByText(/BANK-REVIEW/);
  fireEvent.click(screen.getByRole('button', {name: 'Đã hoàn VietQR'}));
  expect(keys.refundAdminNetflixOrder).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', {name: 'Mã giao dịch hoàn tiền'}), {target: {value: 'BANK-REFUND-19'}});
  fireEvent.click(screen.getByRole('button', {name: 'Đã hoàn VietQR'}));
  await waitFor(() => expect(keys.refundAdminNetflixOrder).toHaveBeenCalledWith(19, 'BANK-REFUND-19'));
});
