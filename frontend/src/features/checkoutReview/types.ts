export type PurchaseDraft = {
  source: 'activation';
  method: 'coin' | 'qr';
  plan_id: number;
  platform: 'ios' | 'android';
  username: string;
  lookup_token?: string;
  contact_zalo?: string;
  contact_facebook?: string;
  coupon_code?: string;
} | {
  source: 'keyshop';
  method: 'coin' | 'qr';
  plan: string;
  coupon_code?: string;
};

export interface PurchaseReview {
  trial?: {is_free: boolean; day: string; free_remaining: number};
  review_token: string;
  expires_at: number;
  server_time: number;
  source: PurchaseDraft['source'];
  method: PurchaseDraft['method'];
  product: 'locket' | 'netflix';
  name: string;
  duration: {value: number; unit: 'days' | 'months'};
  fulfillment: 'manual_contact' | 'key_delivery' | 'auto_activation' | 'apk_download';
  recipient: {label: string; value: string};
  platform: 'ios' | 'android' | null;
  contact: {zalo: string | null; facebook: string | null};
  features: string[];
  original_vnd: number;
  discount_vnd: number;
  total_vnd: number;
  total_coin: number;
  coupon_code: string | null;
  balance_coin: number;
  balance_after_coin: number | null;
  notices: string[];
}

export type PurchaseExecution = 'created' | 'uncertain';
