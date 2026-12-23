import type {LoginNoticeCoupon,NoticeProduct} from './types';
export type OfferKind='pro'|'locket'|'netflix';
export interface PendingOffer {userId:number;code:string;planIds:number[];products:NoticeProduct[];expiresAt:number|null}
export function offerDestinations(coupon:LoginNoticeCoupon) {
  const destinations:Array<{kind:OfferKind;label:string;url:string}>=[];
  if(coupon.eligible_plan_ids.length) destinations.push({kind:'pro',label:'Pro 6in1',url:'/dashboard?tab=wizard'});
  for(const kind of ['locket','netflix'] as const) if(coupon.eligible_products?.some(product=>product.product_type===kind))
    destinations.push({kind,label:kind==='locket'?'Locket Gold':'Netflix',url:`/dashboard?tab=${kind}`});
  return destinations;
}
const key='login-notice:pending-offer';
export function savePendingOffer(userId:number,coupon:LoginNoticeCoupon,kind?:OfferKind) {
  try {sessionStorage.setItem(key,JSON.stringify({userId,code:coupon.code,planIds:kind&&kind!=='pro'?[]:coupon.eligible_plan_ids,
    products:(coupon.eligible_products||[]).filter(product=>!kind||product.product_type===kind),expiresAt:coupon.ends_at!=null?coupon.ends_at*1000:null}));}catch{/* Coupon remains available for manual copy. */}
}
export function readPendingOffer(userId:number):PendingOffer|null {
  try {
    const value=JSON.parse(sessionStorage.getItem(key)||'null');
    if(!value || value.userId!==userId || typeof value.code!=='string' || !/^[A-Z0-9_-]{2,30}$/.test(value.code)
      || !Array.isArray(value.planIds) || !value.planIds.every((id:unknown)=>Number.isInteger(id)&&Number(id)>0)
      || value.expiresAt!==null && (typeof value.expiresAt!=='number'||!Number.isFinite(value.expiresAt)||value.expiresAt<=Date.now())) return null;
    const products=value.products??[];
    if(!Array.isArray(products)||!products.every(product=>product&&typeof product.plan_code==='string'&&product.plan_code.length>0&&product.plan_code.length<=200&&['locket','netflix'].includes(product.product_type)&&typeof product.name==='string')
      ||(!value.planIds.length&&!products.length)) return null;
    return {...value,products};
  }catch{return null;}
}
export function clearPendingOffer(userId:number) {try {const value=JSON.parse(sessionStorage.getItem(key)||'null');if(value?.userId===userId) sessionStorage.removeItem(key);}catch{/* Optional metadata. */}}
