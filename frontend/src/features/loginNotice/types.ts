import type {SeasonId} from '../seasonal/types';

export type LoginNoticeScene = 'ordinary' | SeasonId | 'manual';
export interface Template {
  enabled: boolean;
  title: string;
  message: string;
  icon: string;
  button_text: string;
  button_url: string;
  coupon_id: number | null;
  coupon_required: boolean;
  coupon_year: number | null;
}
export interface LoginNoticeConfig {
  enabled: boolean;
  revision: number;
  ordinary: Template;
  events: Record<SeasonId, Template>;
  manual: Template & {start_at: string | null; end_at: string | null};
}
export interface LoginNoticeCoupon {
  id: number;
  code: string;
  name: string;
  discount_type: 'percent' | 'fixed_vnd' | 'fixed';
  discount_value: number;
  max_discount_vnd: number | null;
  min_order_vnd: number;
  ends_at: number | null;
  eligible_plan_ids: number[];
  eligible_products?: NoticeProduct[];
}
export interface NoticeProduct {plan_code:string; product_type:'locket'|'netflix'; name:string}
export interface LoginNotice {
  id: string;
  revision: number;
  theme: SeasonId | null;
  title: string;
  message: string;
  icon: string;
  button_text: string;
  button_url: string;
  coupon: LoginNoticeCoupon | null;
  coupons?: LoginNoticeCoupon[];
  valid_until: string | null;
}
export interface LoginNoticeResponse {success: boolean; notice: LoginNotice | null; reason?: string; preview?: boolean; server_now?: string}
