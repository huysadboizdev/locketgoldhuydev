import { apiClient } from './client';
import type { PlansResponse, OrdersListResponse, OrderDetailResponse, CoinPurchaseResponse, PlanPaymentResponse, PaymentStatusResponse } from '../types/api';

export interface SpotifyPurchaseInput {
  plan_id: number;
  spotify_uid: string;
  contact_zalo?: string;
  contact_facebook?: string;
  idempotency_key: string;
  coupon_code?: string;
}

export const fetchSpotifyPlans = () => apiClient<PlansResponse>('/api/spotify/plans');
export const purchaseSpotifyWithCoin = (data: SpotifyPurchaseInput) => apiClient<CoinPurchaseResponse>('/api/spotify/orders/coin', { method: 'POST', body: JSON.stringify(data) });
export const createSpotifyPayment = (data: SpotifyPurchaseInput) => apiClient<PlanPaymentResponse>('/api/spotify/payments', { method: 'POST', body: JSON.stringify(data) });
export const fetchSpotifyOrders = (limit = 20, offset = 0) => apiClient<OrdersListResponse>(`/api/spotify/orders?limit=${limit}&offset=${offset}`, { cache: 'no-store' });
export const fetchSpotifyOrder = (id: number) => apiClient<OrderDetailResponse>(`/api/spotify/orders/${id}`, { cache: 'no-store' });
export const fetchSpotifyPaymentStatus = (ref: string) => apiClient<PaymentStatusResponse>(`/api/spotify/payments/${encodeURIComponent(ref)}`, { cache: 'no-store' });
export const cancelSpotifyPayment = (ref: string) => apiClient<{ success: boolean }>(`/api/spotify/payments/${encodeURIComponent(ref)}/cancel`, { method: 'POST' });
export const renewSpotifyPayment = (ref: string) => apiClient<PlanPaymentResponse>(`/api/spotify/payments/${encodeURIComponent(ref)}/renew`, { method: 'POST' });
