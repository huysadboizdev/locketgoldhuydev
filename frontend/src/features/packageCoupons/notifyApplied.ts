import type {ToastContextValue} from '../../context/ToastContext';
import type {AppliedCoupon} from './useKeyCouponSelection';
export function notifyCouponApplied(toast:Pick<ToastContextValue,'success'>,quote:AppliedCoupon,scope:string) {
  const money=(value:number)=>`${value.toLocaleString('vi-VN')}đ`;
  toast.success('Áp dụng mã thành công',`${quote.code}: Giảm ${money(quote.discount_vnd)} · Còn ${money(quote.final_vnd)}.`,
    {duration:4000,dedupeKey:`coupon-applied:${scope}:${quote.code}:${quote.final_vnd}`});
}
