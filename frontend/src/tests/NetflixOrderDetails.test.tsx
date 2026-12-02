import React from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import * as api from '../api/netflix';
import {deferred, history, order, setupNetflixMocks} from './netflixTestSupport';

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
beforeEach(setupNetflixMocks);
afterEach(() => {cleanup(); vi.useRealTimers();});

it('automatically shows a delivered key in the open detail', async () => {
  vi.useFakeTimers();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([order]));
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: /NF-TEST123/}));});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: {...order, status: 'completed', key: 'DELIVERED-PRIVATE-KEY'}});
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});
  expect(screen.getByText('DELIVERED-PRIVATE-KEY')).toBeInTheDocument();
});

it('ignores the previous order response after another order is selected', async () => {
  const second = {...order, id: 124, order_code: 'NF-SECOND', status: 'completed' as const};
  const firstResponse = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrder>>>();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([order, second]));
  vi.mocked(api.fetchNetflixOrder).mockImplementation(id => id === order.id ? firstResponse.promise : Promise.resolve({success: true, order: {...second, key: 'SECOND-KEY'}}));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: /NF-TEST123/}));
  fireEvent.click(screen.getByRole('button', {name: /NF-SECOND/}));
  await screen.findByText('SECOND-KEY');
  await act(async () => firstResponse.resolve({success: true, order: {...order, status: 'completed', key: 'FIRST-KEY'}}));
  expect(screen.getByText('SECOND-KEY')).toBeInTheDocument();
  expect(screen.queryByText('FIRST-KEY')).not.toBeInTheDocument();
});

it('stops loading detail after it is closed', async () => {
  vi.useFakeTimers();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([order]));
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: /NF-TEST123/}));});
  fireEvent.click(screen.getByRole('button', {name: 'Đóng'}));
  const calls = vi.mocked(api.fetchNetflixOrder).mock.calls.length;
  await act(async () => {await vi.advanceTimersByTimeAsync(15000);});
  expect(api.fetchNetflixOrder).toHaveBeenCalledTimes(calls);
});

it('does not erase a completed key when an earlier detail response arrives late', async () => {
  vi.useFakeTimers();
  const slow = deferred<Awaited<ReturnType<typeof api.fetchNetflixOrder>>>();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([order]));
  vi.mocked(api.fetchNetflixOrder).mockReturnValueOnce(slow.promise)
    .mockResolvedValue({success: true, order: {...order, status: 'completed', key: 'LATEST-KEY'}});
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  fireEvent.click(screen.getByRole('button', {name: /NF-TEST123/}));
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});
  expect(screen.getByText('LATEST-KEY')).toBeInTheDocument();
  await act(async () => slow.resolve({success: true, order}));
  expect(screen.getByText('LATEST-KEY')).toBeInTheDocument();
});

it('stops showing a newer pending QR when the order was paid through an older QR', async () => {
  vi.useFakeTimers();
  const pendingPayment = {payment_id: 7, payment_code: 'NEW-QR', transfer_code: 'NEW007', amount_vnd: 10000,
    qr_url: 'https://example.invalid/qr', status: 'pending', expires_at: Date.now() / 1000 + 600};
  const pending = {...order, payment_method: 'qr' as const, status: 'awaiting_payment' as const, payment: pendingPayment};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([pending]));
  vi.mocked(api.fetchNetflixPaymentStatus).mockResolvedValue({success: true, payment: {status: 'pending'}, order: {...pending, status: 'queued'}});
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  expect(screen.getByRole('heading', {name: 'Thanh toán VietQR'})).toBeInTheDocument();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([{...pending, status: 'queued'}]));
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});
  expect(screen.queryByRole('heading', {name: 'Thanh toán VietQR'})).not.toBeInTheDocument();
});

it('updates the open order when payment is first discovered at QR expiry', async () => {
  vi.useFakeTimers();
  const qr = {payment_id: 7, payment_code: 'EXPIRING-QR', transfer_code: 'QR007', amount_vnd: 10000,
    qr_url: 'https://example.invalid/qr', status: 'pending', expires_at: Date.now() / 1000 + 1};
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment: qr};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([pending]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValueOnce({success: true, order: pending})
    .mockResolvedValue({success: true, order: {...pending, status: 'completed', key: 'EXPIRY-KEY'}});
  vi.mocked(api.fetchNetflixPaymentStatus).mockResolvedValue({success: true, payment: {status: 'paid'}, order: {...pending, status: 'completed'}});
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: /NF-TEST123/}));});
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([{...pending, status: 'completed'}]));
  await act(async () => {await vi.advanceTimersByTimeAsync(1000);});
  expect(screen.getByText('EXPIRY-KEY')).toBeInTheDocument();
});

it.each([
  {via: 'expiry', secondsToExpiry: 1, advance: 1000, status: 'queued' as const},
  {via: 'expiry', secondsToExpiry: 1, advance: 1000, status: 'completed' as const},
  {via: 'payment polling', secondsToExpiry: 600, advance: 5000, status: 'queued' as const},
  {via: 'payment polling', secondsToExpiry: 600, advance: 5000, status: 'completed' as const},
])('retries detail after payment is confirmed through $via with status $status', async ({secondsToExpiry, advance, status}) => {
  vi.useFakeTimers();
  const qr = {payment_id: 7, payment_code: 'EXPIRING-QR', transfer_code: 'QR007', amount_vnd: 10000,
    qr_url: 'https://example.invalid/qr', status: 'pending', expires_at: Date.now() / 1000 + secondsToExpiry};
  const pending = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment: qr};
  const completed = {...pending, status: 'completed' as const, key: 'EXPIRY-RETRY-KEY'};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([pending]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValueOnce({success: true, order: pending})
    .mockRejectedValueOnce(new Error('Temporary detail outage'))
    .mockResolvedValue({success: true, order: completed});
  vi.mocked(api.fetchNetflixPaymentStatus).mockResolvedValue({success: true, payment: {status: 'paid'}, order: {...pending, status}});
  await act(async () => {render(<NetflixStore onBalanceChanged={vi.fn()} />);});
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: /NF-TEST123/}));});

  await act(async () => {await vi.advanceTimersByTimeAsync(advance);});
  expect(api.fetchNetflixOrder).toHaveBeenCalledTimes(2);
  expect(api.fetchNetflixPaymentStatus).toHaveBeenCalledTimes(1);
  expect(screen.getByText(status === 'queued' ? 'Đang xếp hàng' : 'Đã giao key')).toBeInTheDocument();
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});

  expect(api.fetchNetflixOrder).toHaveBeenCalledTimes(3);
  expect(screen.getByText('EXPIRY-RETRY-KEY')).toBeInTheDocument();
});
