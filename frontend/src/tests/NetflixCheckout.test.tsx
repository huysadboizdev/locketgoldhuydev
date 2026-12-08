import React from 'react';
import {act, cleanup, fireEvent, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {ApiError} from '../api/client';
import * as api from '../api/netflix';
import {confirmPurchase, deferred, order, payment, setupNetflixMocks, renderWithOverlay as render} from './netflixTestSupport';

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));
beforeEach(setupNetflixMocks);
afterEach(cleanup);

it('keeps one attempt after a timeout and accepts its replayed order', async () => {
  vi.mocked(api.purchaseNetflixWithCoin).mockRejectedValueOnce(new ApiError('Response lost', 408))
    .mockResolvedValueOnce({success: true, order, remaining_balance: 990, idempotent: true});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  fireEvent.click(await screen.findByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'}));
  await screen.findByText('Mã đơn NF-TEST123');
  const calls = vi.mocked(api.purchaseNetflixWithCoin).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1][1]).toBe(calls[0][1]);
});

it('blocks a different payment method while a purchase result is unknown', async () => {
  vi.mocked(api.purchaseNetflixWithCoin).mockRejectedValue(new ApiError('Lost', 0));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  await screen.findByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'});
  expect(screen.getByRole('button', {name: 'VietQR'})).toBeDisabled();
  expect(api.createNetflixPayment).not.toHaveBeenCalled();
});

it('uses a new attempt for an intentional second purchase', async () => {
  vi.mocked(api.purchaseNetflixWithCoin).mockResolvedValue({success: true, order, remaining_balance: 990, idempotent: false});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  const buy = await screen.findByRole('button', {name: 'Mua bằng Coin'});
  fireEvent.click(buy);
  await confirmPurchase();
  await screen.findByText('Mã đơn NF-TEST123');
  await waitFor(() => expect(buy).not.toBeDisabled());
  fireEvent.click(buy);
  await confirmPurchase();
  await waitFor(() => expect(api.purchaseNetflixWithCoin).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.purchaseNetflixWithCoin).mock.calls;
  expect(calls[1][1]).not.toBe(calls[0][1]);
});

it('keeps a committed purchase successful when the following GET fails', async () => {
  vi.mocked(api.purchaseNetflixWithCoin).mockResolvedValue({success: true, order, remaining_balance: 990, idempotent: false});
  vi.mocked(api.fetchNetflixOrder).mockRejectedValue(new ApiError('Detail unavailable', 503));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  expect(await screen.findByRole('alert')).toHaveTextContent('Đã tạo đơn');
  expect(screen.queryByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'})).not.toBeInTheDocument();
});

it('does not submit twice for a double click before a response', async () => {
  const pending = deferred<Awaited<ReturnType<typeof api.purchaseNetflixWithCoin>>>();
  vi.mocked(api.purchaseNetflixWithCoin).mockReturnValue(pending.promise);
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  const buy = await screen.findByRole('button', {name: 'Mua bằng Coin'});
  fireEvent.click(buy);
  const confirm = await screen.findByRole('button', {name: /^Xác nhận mua ·/});
  act(() => {fireEvent.click(confirm); fireEvent.click(confirm);});
  expect(api.purchaseNetflixWithCoin).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({success: true, order, remaining_balance: 990, idempotent: false}));
});

it('reuses the QR attempt after a server error', async () => {
  const qrOrder = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  vi.mocked(api.createNetflixPayment).mockRejectedValueOnce(new ApiError('Unavailable', 503))
    .mockResolvedValueOnce({success: true, order: qrOrder, payment});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: qrOrder});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'VietQR'}));
  await confirmPurchase();
  fireEvent.click(await screen.findByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'}));
  await screen.findByRole('heading', {name: 'Thanh toán VietQR'});
  const calls = vi.mocked(api.createNetflixPayment).mock.calls;
  expect(calls[1][1]).toBe(calls[0][1]);
});

it('does not retry a rejected idempotency conflict automatically', async () => {
  vi.mocked(api.purchaseNetflixWithCoin).mockRejectedValue(new ApiError('Conflict', 409));
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Conflict');
  expect(api.purchaseNetflixWithCoin).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'})).not.toBeInTheDocument();
});

it('ignores a delayed cancellation of an older QR after a newer QR was opened', async () => {
  const oldOrder = {...order, status: 'awaiting_payment' as const, payment_method: 'qr' as const, payment};
  const newerPayment = {...payment, payment_id: 43, payment_code: 'NEW-QR43', transfer_code: 'NEW043'};
  const newerOrder = {...oldOrder, id: 124, order_code: 'NF-NEW124', payment: newerPayment};
  const cancelled = deferred<{success: boolean}>();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue({success: true, items: [oldOrder], total: 1, limit: 30, offset: 0});
  vi.mocked(api.cancelNetflixPayment).mockReturnValue(cancelled.promise);
  vi.mocked(api.createNetflixPayment).mockResolvedValue({success: true, order: newerOrder, payment: newerPayment});
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: newerOrder});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Hủy yêu cầu'}));
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue({success: true, items: [newerOrder], total: 2, limit: 30, offset: 0});
  fireEvent.click(screen.getByRole('button', {name: 'VietQR'}));
  await confirmPurchase();
  await screen.findByText('NEW043');
  await act(async () => cancelled.resolve({success: true}));
  expect(screen.getByText('NEW043')).toBeInTheDocument();
});

it('recovers the same purchase after timeout and a temporary provider pause', async () => {
  vi.mocked(api.purchaseNetflixWithCoin)
    .mockRejectedValueOnce(new ApiError('Response lost', 408))
    .mockRejectedValueOnce(new ApiError('Service paused', 503, {error_code: 'SERVICE_DISABLED'}))
    .mockResolvedValueOnce({success: true, order, remaining_balance: 990, idempotent: true});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: 'Mua bằng Coin'}));
  await confirmPurchase();
  fireEvent.click(await screen.findByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'}));
  await waitFor(() => expect(api.purchaseNetflixWithCoin).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'})).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'}));
  await screen.findByText('Mã đơn NF-TEST123');
  const calls = vi.mocked(api.purchaseNetflixWithCoin).mock.calls;
  expect(calls).toHaveLength(3);
  expect(new Set(calls.map((args) => args[1])).size).toBe(1);
  expect(screen.queryByRole('button', {name: 'Thử lại đơn đang chờ xác nhận'})).not.toBeInTheDocument();
});
