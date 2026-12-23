import { apiClient } from './client';
import type { KeyProductType, NetflixOrder, NetflixPayment, NetflixProduct } from '../types/netflix';

export const fetchNetflixProducts = () => apiClient<{success: boolean; data: {products: NetflixProduct[]; currency: string; enabled: boolean}}>('/api/netflix/products', { cache: 'no-store' });
export const fetchNetflixOrders = (limit = 30, offset = 0, productType?: KeyProductType) => apiClient<{success: boolean; items: NetflixOrder[]; total: number; limit: number; offset: number}>(`/api/netflix/orders?limit=${limit}&offset=${offset}${productType ? `&product_type=${productType}` : ''}`, { cache: 'no-store' });
export const fetchNetflixOrder = (id: number) => apiClient<{success: boolean; order: NetflixOrder}>(`/api/netflix/orders/${id}`, { cache: 'no-store' });
export const purchaseNetflixWithCoin = (plan: string, idempotency_key: string, review_token?: string, coupon_code?: string) => apiClient<{success: boolean; order: NetflixOrder; remaining_balance: number; idempotent: boolean}>('/api/netflix/orders/coin', { method: 'POST', body: JSON.stringify({plan, idempotency_key, review_token, ...(coupon_code ? {coupon_code} : {})}) });
export const createNetflixPayment = (plan: string, idempotency_key: string, review_token?: string, coupon_code?: string) => apiClient<{success: boolean; order: NetflixOrder; payment: NetflixPayment}>('/api/netflix/payments', { method: 'POST', body: JSON.stringify({plan, idempotency_key, review_token, ...(coupon_code ? {coupon_code} : {})}) });
export const fetchNetflixPaymentStatus = (ref: string) => apiClient<{success: boolean; payment: {status: string}; order: NetflixOrder}>(`/api/netflix/payments/${encodeURIComponent(ref)}`, { cache: 'no-store' });
export const cancelNetflixPayment = (ref: string) => apiClient<{success: boolean}>(`/api/netflix/payments/${encodeURIComponent(ref)}/cancel`, { method: 'POST' });
export const renewNetflixPayment = (ref: string) => apiClient<{success: boolean; payment: NetflixPayment; order: NetflixOrder}>(`/api/netflix/payments/${encodeURIComponent(ref)}/renew`, { method: 'POST' });

export interface AdminNetflixProduct {
  product_type?: KeyProductType;
  duration_days?: number | null;
  plan_code: string;
  display_name: string;
  months: number;
  retail_price_vnd: number;
  is_enabled: number;
  provider_price_vnd: number | null;
  provider_stock: number;
  provider_available: number;
}

export interface AdminNetflixOrder {
  product_type?: KeyProductType;
  duration_days_snapshot?: number | null;
  id: number;
  order_code: string;
  user_id: number;
  username: string;
  email: string;
  plan_code: string;
  plan_name_snapshot: string;
  amount_vnd: number;
  coin_amount: number;
  payment_method: 'coin' | 'qr';
  status: NetflixOrder['status'];
  provider_request_id: string;
  provider_trans_id?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  created_at: number;
  updated_at: number;
  completed_at?: number | null;
  settled_payment_order_id?: number | null;
  payment_review?: {reason: 'multiple_paid_payments'; payments: Array<{
    id: number; payment_code: string; amount_vnd: number; bank_transaction_id: string | null; paid_at: number | null;
  }>} | null;
  provider_job?: {status: string; attempt_count: number; next_attempt_at: number; last_error_code: string | null; last_error_message: string | null};
}

export interface AdminNetflixNotifications {
  enabled: boolean;
  paid_enabled: boolean;
  delivered_enabled: boolean;
  configured: boolean;
  worker_enabled?: boolean;
  counts: Record<'pending' | 'sending' | 'sent' | 'failed' | 'unclear' | 'skipped', number>;
  recent: Array<{
    id: number; order_code: string; event_type: 'paid' | 'delivered';
    status: 'pending' | 'sending' | 'sent' | 'failed' | 'unclear' | 'skipped';
    attempt_count: number; telegram_message_id: number | null; last_error_code: string | null; updated_at: number;
  }>;
}

export const fetchAdminNetflix = () => apiClient<{success: boolean; status: {enabled: boolean; worker_enabled: boolean; configured: boolean; encryption_configured: boolean; paused: boolean; pause_reason: string | null}; products: AdminNetflixProduct[]; jobs: Record<string, number>; notifications?: AdminNetflixNotifications}>('/api/admin/netflix/status', { cache: 'no-store' });
export const syncAdminNetflixCatalog = () => apiClient<{success: boolean; products: AdminNetflixProduct[]}>('/api/admin/netflix/catalog/sync', { method: 'POST' });
export const resumeAdminNetflixProvider = () => apiClient<{success: boolean}>('/api/admin/netflix/provider/resume', { method: 'POST', body: '{}' });
export const updateAdminNetflixProduct = (code: string, data: {display_name: string; retail_price_vnd: number; is_enabled: boolean}) => apiClient<{success: boolean; product: AdminNetflixProduct}>(`/api/admin/netflix/products/${encodeURIComponent(code)}`, { method: 'PUT', body: JSON.stringify(data) });
export const fetchAdminNetflixOrders = (limit = 30, offset = 0) => apiClient<{success: boolean; items: AdminNetflixOrder[]; total: number; limit: number; offset: number}>(`/api/admin/netflix/orders?limit=${limit}&offset=${offset}`, { cache: 'no-store' });
export const retryAdminNetflixOrder = (id: number) => apiClient<{success: boolean}>(`/api/admin/netflix/orders/${id}/retry`, { method: 'POST', body: '{}' });
export const reconcileAdminNetflixOrder = (id: number) => apiClient<{success: boolean; found: boolean}>(`/api/admin/netflix/orders/${id}/reconcile`, { method: 'POST', body: '{}' });
export const refundAdminNetflixOrder = (id: number, refund_reference: string) => apiClient<{success: boolean}>(`/api/admin/netflix/orders/${id}/refund`, { method: 'POST', body: JSON.stringify({refund_reference}) });
