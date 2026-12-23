import {apiClient} from '../../api/client';
import type {CouponTargets, PackageCouponOffer} from './types';
export const fetchPackageCouponOffers = () => apiClient<{success: boolean; offers: PackageCouponOffer[]}>('/api/coupons/offers', {cache: 'no-store'});
export const fetchAdminCouponTargets = () => apiClient<CouponTargets>('/api/admin/coupons/targets', {cache: 'no-store'});
