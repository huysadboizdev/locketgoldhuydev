import {ArrowRight,Check,Copy,Loader2,Ticket} from 'lucide-react';
import {offerDestinations,type OfferKind} from './offer';
import type {LoginNotice,LoginNoticeCoupon} from './types';
import './loginNotice.css';

export const noticeCoupons=(notice:LoginNotice|null):LoginNoticeCoupon[]=>notice?.coupons??(notice?.coupon?[notice.coupon]:[]);
const money=(amount:number)=>`${amount.toLocaleString('vi-VN')}đ`;
export function NoticeCouponCards({coupons,copiedCode,acting=false,preview=false,onCopy,onChoose}:{
  coupons:LoginNoticeCoupon[];copiedCode?:string|null;acting?:boolean;preview?:boolean;
  onCopy?:(coupon:LoginNoticeCoupon)=>void;onChoose?:(coupon:LoginNoticeCoupon,kind:OfferKind)=>void;
}) {
  if(!coupons.length)return null;
  return <section aria-label="Ưu đãi dành cho bạn" className="mt-4 space-y-3">
    <h3 className="text-base font-bold">Hôm nay có mã giảm giá</h3>
    {coupons.map(coupon=>{
      const destinations=offerDestinations(coupon);
      return <article key={coupon.id} aria-label={`Ưu đãi ${coupon.code}`} className="login-notice-coupon !mt-0">
        <div className="login-notice-offer-title"><Ticket size={18}/><strong>{coupon.discount_type==='percent'?`Giảm ${coupon.discount_value}%`:`Giảm ${money(coupon.discount_value)}`}</strong></div>
        <div className="login-notice-code-row"><code>{coupon.code}</code><button type="button" disabled={preview} onClick={()=>onCopy?.(coupon)} aria-label={coupons.length>1?`Sao chép mã ${coupon.code}`:'Sao chép mã giảm giá'}>{copiedCode===coupon.code?<Check size={17}/>:<Copy size={17}/>}<span>{copiedCode===coupon.code?'Đã chép':'Sao chép'}</span></button></div>
        <p>{coupon.name}</p><p>Áp dụng {destinations.map(item=>item.label).join(', ')} phù hợp · Đơn từ {money(coupon.min_order_vnd)}{coupon.max_discount_vnd?` · Giảm tối đa ${money(coupon.max_discount_vnd)}`:''}.</p>
        {coupon.ends_at!=null&&<p>Hết hạn: {new Date(coupon.ends_at*1000).toLocaleString('vi-VN')}</p>}
        <div className="mt-3 space-y-2">{destinations.map(destination=><button key={destination.kind} type="button" disabled={preview||acting} onClick={()=>onChoose?.(coupon,destination.kind)} className="login-notice-primary w-full">
          {acting?<Loader2 size={18} className="animate-spin"/>:<ArrowRight size={18}/>}<span>{coupons.length>1?`Dùng mã ${coupon.code}${destinations.length>1?` · ${destination.label}`:''}`:destinations.length>1?`Dùng ưu đãi ${destination.label}`:'Dùng ưu đãi'}</span>
        </button>)}</div>
      </article>;
    })}
    <p className="login-notice-small">Giá và điều kiện được kiểm tra lại trước thanh toán. Chỉ áp dụng cho gói được chọn; không áp dụng nạp ví hoặc quà giới thiệu.</p>
  </section>;
}
