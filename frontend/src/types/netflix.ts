export type NetflixStatus =
  | 'awaiting_payment'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'awaiting_reconciliation'
  | 'refund_pending'
  | 'refunded'
  | 'cancelled';

export type KeyProductType = 'netflix' | 'locket';

export interface NetflixProduct {
  plan: string;
  product: KeyProductType;
  duration_days?: number | null;
  name: string;
  months: number;
  price: number;
  stock: number;
  available: boolean;
}

export interface NetflixOrder {
  original_price_vnd_snapshot?: number | null;
  discount_vnd_snapshot?: number;
  coupon_id?: number | null;
  coupon_code_snapshot?: string | null;
  funding_source?: 'purchase' | 'referral';
  referral_redemption_id?: number | null;
  id: number;
  order_code: string;
  plan_code: string;
  plan_name_snapshot: string;
  months_snapshot: number;
  product_type?: KeyProductType;
  duration_days_snapshot?: number | null;
  unit_price_vnd: number;
  amount_vnd: number;
  coin_amount: number;
  payment_method: 'coin' | 'qr';
  payment_order_id: number | null;
  status: NetflixStatus;
  provider_trans_id?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  created_at: number;
  updated_at: number;
  completed_at?: number | null;
  activation_url: string;
  payment?: NetflixPayment;
  key?: string;
}

export interface NetflixPayment {
  payment_id: number;
  payment_code: string;
  transfer_code: string;
  amount_vnd: number;
  qr_url: string;
  status: string;
  expires_at: number;
}
