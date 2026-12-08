import type {LoginNoticeCoupon} from './types';
export interface PendingOffer {userId:number;code:string;planIds:number[];expiresAt:number|null}
const key='login-notice:pending-offer';
export function savePendingOffer(userId:number,coupon:LoginNoticeCoupon) {
  try {sessionStorage.setItem(key,JSON.stringify({userId,code:coupon.code,planIds:coupon.eligible_plan_ids,expiresAt:coupon.ends_at ? coupon.ends_at*1000:null}));}catch{/* Coupon remains available for manual copy. */}
}
export function readPendingOffer(userId:number):PendingOffer|null {
  try {
    const value=JSON.parse(sessionStorage.getItem(key)||'null');
    if(!value || value.userId!==userId || typeof value.code!=='string' || !/^[A-Z0-9_-]{2,30}$/.test(value.code)
      || !Array.isArray(value.planIds) || value.planIds.length===0 || !value.planIds.every((id:unknown)=>Number.isInteger(id)&&Number(id)>0)
      || value.expiresAt!==null && (typeof value.expiresAt!=='number'||!Number.isFinite(value.expiresAt)||value.expiresAt<=Date.now())) return null;
    return value;
  }catch{return null;}
}
export function clearPendingOffer(userId:number) {try {const value=JSON.parse(sessionStorage.getItem(key)||'null');if(value?.userId===userId) sessionStorage.removeItem(key);}catch{/* Optional metadata. */}}
