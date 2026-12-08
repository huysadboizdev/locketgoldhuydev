import React from 'react';
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {PurchaseReviewDialog} from '../features/checkoutReview/PurchaseReviewDialog';
import {useCheckoutReview} from '../features/checkoutReview/useCheckoutReview';
import {fetchPurchaseReview} from '../api/checkoutReview';
import {ApiError} from '../api/client';
import {makeReview} from './purchaseReviewTestSupport';
import type {PurchaseExecution} from '../features/checkoutReview/types';

vi.mock('../api/checkoutReview', () => ({fetchPurchaseReview: vi.fn()}));
const draft = {source: 'keyshop' as const, method: 'coin' as const, plan: '1m'};
const execute = vi.fn<() => Promise<PurchaseExecution>>();
function Harness({scope = '1'}: {scope?: string}) {
  const c = useCheckoutReview(scope);
  return <><button onClick={() => c.request(draft, execute)}>Mua</button><PurchaseReviewDialog controller={c}/></>;
}
const mount = (scope = '1') => render(<OverlayProvider><Harness scope={scope}/></OverlayProvider>);
beforeEach(() => {
  vi.resetAllMocks();
  execute.mockResolvedValue('created');
  vi.mocked(fetchPurchaseReview).mockResolvedValue({success: true, review: makeReview(draft)});
});
afterEach(() => {cleanup();vi.useRealTimers();});

it('does not execute twice when confirm is clicked before the first response', async () => {
  let done!: (value: PurchaseExecution) => void;
  execute.mockReturnValue(new Promise((resolve) => {done = resolve;}));
  mount(); fireEvent.click(screen.getByText('Mua'));
  const button = await screen.findByRole('button', {name: /Xác nhận mua/});
  act(() => {fireEvent.click(button);fireEvent.click(button);});
  expect(execute).toHaveBeenCalledTimes(1);
  await act(async () => done('created'));
});

it('prevents confirmation when the wallet cannot cover the amount', async () => {
  vi.mocked(fetchPurchaseReview).mockResolvedValue({success: true, review: makeReview(draft, {balance_coin: 2, balance_after_coin: -8})});
  mount();fireEvent.click(screen.getByText('Mua'));
  expect(await screen.findByRole('button', {name: /Xác nhận mua/})).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('8 Coin');
  expect(execute).not.toHaveBeenCalled();
});

it('drops a late preview after switching accounts or purchase scope', async () => {
  let done!: (value: Awaited<ReturnType<typeof fetchPurchaseReview>>) => void;
  vi.mocked(fetchPurchaseReview).mockReturnValue(new Promise((resolve) => {done = resolve;}));
  const view = mount(); fireEvent.click(screen.getByText('Mua'));
  view.rerender(<OverlayProvider><Harness scope="another-user"/></OverlayProvider>);
  await act(async () => done({success: true, review: makeReview(draft)}));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(execute).not.toHaveBeenCalled();
});

it('requires a fresh review after a definite price rejection', async () => {
  execute.mockRejectedValueOnce(new ApiError('Giá gói đã thay đổi.', 409, {error: 'PURCHASE_REVIEW_CHANGED'}));
  mount();fireEvent.click(screen.getByText('Mua'));
  fireEvent.click(await screen.findByRole('button', {name: /Xác nhận mua/}));
  expect(await screen.findByRole('alert')).toHaveTextContent('Giá gói đã thay đổi');
  expect(screen.queryByRole('button', {name: /Xác nhận mua/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Kiểm tra lại gói'}));
  await screen.findByRole('button', {name: /Xác nhận mua/});
  expect(execute).toHaveBeenCalledTimes(1);
  expect(fetchPurchaseReview).toHaveBeenCalledTimes(2);
});

it('uses server-relative expiry and prevents an expired confirmation', async () => {
  const now = Date.now();
  vi.mocked(fetchPurchaseReview).mockResolvedValue({success: true, review: makeReview(draft, {server_time: 100, expires_at: 110})});
  mount();fireEvent.click(screen.getByText('Mua'));
  const dialog = await screen.findByRole('dialog');
  const confirm = await within(dialog).findByRole('button', {name: /Xác nhận mua/});
  expect(confirm).toBeEnabled();
  vi.spyOn(Date, 'now').mockReturnValue(now + 12000);
  fireEvent.click(confirm);
  expect(await screen.findByRole('alert')).toHaveTextContent('hết hạn');
  expect(execute).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
