import {apiClient} from '../../api/client';
import type {CouponTargets, PackageCouponOffer} from './types';
import type {ValidateCouponResponse} from '../../types/api';
export const validateProductCoupon = (code:string,product_code:string) => apiClient<ValidateCouponResponse & {coupon_id?:number;ends_at?:number|null;show_on_catalog?:boolean}>('/api/coupons/validate', {method:'POST',cache:'no-store',body:JSON.stringify({code,product_code})});
export const fetchPackageCouponOffers = () => apiClient<{success: boolean; offers: PackageCouponOffer[]}>('/api/coupons/offers', {cache: 'no-store'});
export const fetchAdminCouponTargets = () => apiClient<CouponTargets>('/api/admin/coupons/targets', {cache: 'no-store'});
