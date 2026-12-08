import { expect, vi } from 'vitest';
import * as api from '../api/netflix';
import type { NetflixOrder, NetflixPayment, NetflixProduct } from '../types/netflix';
import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {OverlayProvider} from '../context/OverlayContext';
import * as reviewApi from '../api/checkoutReview';
import {makeReview} from './purchaseReviewTestSupport';

export const renderWithOverlay = (ui: React.ReactNode) => render(ui, {wrapper: OverlayProvider});
export async function confirmPurchase() {
  fireEvent.click(await screen.findByRole('button', {name: /^Xác nhận (mua|tạo QR) ·/}));
  await waitFor(() => expect(screen.queryByRole('button', {name: /^Xác nhận (mua|tạo QR) ·/})).not.toBeInTheDocument());
}

export const product: NetflixProduct = {plan: '1m', product: 'netflix', name: 'Netflix Test', months: 1, price: 10000, stock: 10, available: true};
export const order: NetflixOrder = {id: 123, order_code: 'NF-TEST123', plan_code: '1m', plan_name_snapshot: 'Netflix Test', months_snapshot: 1,
  unit_price_vnd: 10000, amount_vnd: 10000, coin_amount: 10, payment_method: 'coin', payment_order_id: null,
  status: 'queued', created_at: 1795680000, updated_at: 1795680000, activation_url: 'https://example.invalid/'};
export const payment: NetflixPayment = {payment_id: 42, payment_code: 'NF-PAY42', transfer_code: 'NF042', amount_vnd: 10000,
  qr_url: 'https://example.invalid/qr.png', status: 'pending', expires_at: Date.now() / 1000 + 600};
export const history = (items: NetflixOrder[], total = items.length) => ({success: true, items, total, limit: 30, offset: 0});
export function setupNetflixMocks() {
  vi.resetAllMocks();
  vi.spyOn(reviewApi, 'fetchPurchaseReview').mockImplementation(async (draft) => ({success: true, review: makeReview(draft)}));
  vi.mocked(api.fetchNetflixProducts).mockResolvedValue({success: true, data: {products: [product], currency: 'VND', enabled: true}});
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order});
}
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {resolve = done;});
  return {promise, resolve};
}
