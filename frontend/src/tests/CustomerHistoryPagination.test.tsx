import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {WalletView} from '../pages/dashboard/WalletView';
import {ActivationOrdersHistory} from '../pages/dashboard/ActivationOrdersHistory';
import {fetchUserOrders, fetchWalletTransactions} from '../api/endpoints';
import {ToastProvider} from '../context/ToastContext';
import {deferred} from './netflixTestSupport';

vi.mock('../api/endpoints', () => ({fetchUserOrders: vi.fn(), fetchWalletTransactions: vi.fn(), createTopupPayment: vi.fn(), renewPayment: vi.fn()}));
vi.mock('../hooks/usePaymentPolling', () => ({usePaymentPolling: () => ({status: 'pending', refetchStatus: vi.fn()})}));
vi.mock('../pages/dashboard/ActivationOrderDetails', () => ({ActivationOrderDetails: () => null}));
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

it('keeps the wallet size control available for an empty ledger', async () => {
  vi.mocked(fetchWalletTransactions).mockResolvedValue({success: true, items: [], pagination: {total: 0, limit: 5, offset: 0, has_more: false}});
  render(<ToastProvider><WalletView balance={0} isLoadingBalance={false} onRefreshBalance={vi.fn()} /></ToastProvider>);
  await screen.findByText('Ví của bạn chưa có giao dịch');
  expect(fetchWalletTransactions).toHaveBeenCalledWith(5, 0);
  expect(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'})).toHaveValue('5');
  expect(screen.getByRole('button', {name: 'Trang sau'})).toBeDisabled();
  expect(screen.getByText('Hiển thị 0–0 / 0 giao dịch')).toBeInTheDocument();
});

it('resets wallet pagination and rejects a previous page response after resizing', async () => {
  const slow = deferred<Awaited<ReturnType<typeof fetchWalletTransactions>>>();
  const tx = {id: 1, user_id: 1, type: 'topup' as const, amount_coin: 10, balance_before: 0, balance_after: 10, description: 'Old wallet row', created_at: 1};
  const list = (description: string, total = 21) => ({success: true, items: [{...tx, description}], pagination: {total, limit: 5, offset: 0, has_more: true}});
  vi.mocked(fetchWalletTransactions).mockImplementation((limit, offset) => offset ? slow.promise : Promise.resolve(list(limit === 10 ? 'New wallet row' : 'Old wallet row')));
  render(<ToastProvider><WalletView balance={0} isLoadingBalance={false} onRefreshBalance={vi.fn()} /></ToastProvider>);
  await screen.findByText('Trang 1/5 · 21 giao dịch');
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  expect(screen.queryByText('Old wallet row')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '10'}});
  await waitFor(() => expect(fetchWalletTransactions).toHaveBeenLastCalledWith(10, 0));
  await screen.findByText('Trang 1/3 · 21 giao dịch');
  await act(async () => slow.resolve(list('Stale wallet row', 99)));
  expect(screen.queryByText('Stale wallet row')).not.toBeInTheDocument();
  expect(screen.getByText('Trang 1/3 · 21 giao dịch')).toBeInTheDocument();
});

it('resets activation pagination and ignores the former size request', async () => {
  const slow = deferred<Awaited<ReturnType<typeof fetchUserOrders>>>();
  const list = (total: number) => ({success: true, items: [], pagination: {total, limit: 5, offset: 0, has_more: true}});
  vi.mocked(fetchUserOrders).mockImplementation((_limit, offset) => offset ? slow.promise : Promise.resolve(list(21)));
  render(<ActivationOrdersHistory service="locket" refreshVersion={0} />);
  await screen.findByText('Trang 1/5 · 21 đơn');
  expect(fetchUserOrders).toHaveBeenCalledWith(5, 0);
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '15'}});
  await waitFor(() => expect(fetchUserOrders).toHaveBeenLastCalledWith(15, 0));
  await screen.findByText('Trang 1/2 · 21 đơn');
  await act(async () => slow.resolve(list(99)));
  expect(screen.getByText('Trang 1/2 · 21 đơn')).toBeInTheDocument();
});
