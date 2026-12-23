export interface PackageCouponOffer {
  show_on_catalog?: boolean;
  coupon_id: number; code: string; name: string;
  target_type: 'plan' | 'key'; plan_id?: number | null; plan_code?: string | null;
  discount_type: 'percent' | 'fixed_vnd' | 'fixed'; discount_value: number;
  original_vnd: number; original_coin: number; discount_vnd: number; discount_coin: number;
  final_vnd: number; final_coin: number; ends_at: number | null;
}
export interface CouponTargets {
  success: boolean;
  plans: Array<{id: number; name: string; price_vnd: number; price_coin: number}>;
  products: Array<{plan_code: string; name: string; price_vnd: number; price_coin: number; product_type: 'locket' | 'netflix'}>;
}
