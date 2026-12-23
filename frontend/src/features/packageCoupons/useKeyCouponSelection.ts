import {useEffect,useRef,useState} from 'react';
import type {NetflixProduct,KeyProductType} from '../../types/netflix';
import {readPendingOffer,clearPendingOffer} from '../loginNotice/offer';
import {validateProductCoupon} from './api';
import type {PackageCouponOffer} from './types';

export type AppliedCoupon=Pick<PackageCouponOffer,'code'|'discount_vnd'|'final_vnd'>;
export function useKeyCouponSelection(userId:number|null|undefined,scope:KeyProductType|undefined,products:NetflixProduct[],enabled:boolean,onApplied?:(quote:AppliedCoupon)=>void) {
  const [quotes,setQuotes]=useState<Record<string,PackageCouponOffer>>({});
  const [selectedCoupons,setSelectedCoupons]=useState<Record<string,string>>({});
  const [checking,setChecking]=useState(false),[error,setError]=useState('');
  const generation=useRef(0),lock=useRef(false),pendingToken=useRef('');
  const current=useRef({userId,scope});current.current={userId,scope};
  const callback=useRef(onApplied);callback.current=onApplied;
  useEffect(()=>{
    generation.current++;lock.current=false;pendingToken.current='';setQuotes({});setSelectedCoupons({});setChecking(false);setError('');
    const invalidate=()=>{generation.current++;lock.current=false;setQuotes({});setSelectedCoupons({});setChecking(false);};
    window.addEventListener('package-coupon-offers-changed',invalidate);
    return()=>{generation.current++;window.removeEventListener('package-coupon-offers-changed',invalidate);};
  },[userId,scope]);

  const apply=async(codes:string[],code:string)=>{
    if(!userId||!enabled||lock.current)return;
    lock.current=true;setChecking(true);setError('');
    const ticket=++generation.current,owner=userId,group=scope;
    const results=await Promise.allSettled(codes.map(async plan=>{
      const result=await validateProductCoupon(code,plan);
      if(!result.success||!result.valid||result.code!==code||!Number.isSafeInteger(result.final_vnd)||!Number.isSafeInteger(result.discount_vnd)
        ||Number(result.final_vnd)<1000||Number(result.discount_vnd)<0||Number(result.original_vnd)!==Number(result.final_vnd)+Number(result.discount_vnd)
        ||Number(result.final_coin)*1000!==result.final_vnd) throw new Error(result.msg||result.message||'Mã không còn khả dụng.');
      return {show_on_catalog:result.show_on_catalog??true,coupon_id:result.coupon_id??0,code:result.code,name:result.coupon_name||code,target_type:'key',plan_code:plan,
        discount_type:result.discount_type||'percent',discount_value:result.discount_value||0,original_vnd:result.original_vnd!,original_coin:result.original_coin!,
        discount_vnd:result.discount_vnd!,discount_coin:result.discount_coin!,final_vnd:result.final_vnd!,final_coin:result.final_coin!,ends_at:result.ends_at??null} satisfies PackageCouponOffer;
    }));
    if(ticket!==generation.current||current.current.userId!==owner||current.current.scope!==group)return;
    const valid=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    if(valid.length){
      setQuotes(previous=>({...previous,...Object.fromEntries(valid.map(offer=>[offer.plan_code!,offer]))}));
      if(codes.length===1){setSelectedCoupons(previous=>({...previous,[valid[0].plan_code!]:code}));callback.current?.(valid[0]);}
      clearPendingOffer(owner);
    }
    else {const failed=results.find(result=>result.status==='rejected');setError(failed?.status==='rejected'&&failed.reason instanceof Error?failed.reason.message:'Không thể áp dụng mã lúc này.');}
    lock.current=false;setChecking(false);
  };
  const select=async(plan:string,code?:string)=>{
    if(!code){generation.current++;lock.current=false;setChecking(false);setError('');setSelectedCoupons(previous=>{const next={...previous};delete next[plan];return next;});return;}
    await apply([plan],code);
  };
  useEffect(()=>{
    if(!userId||!enabled||!products.length)return;
    const pending=readPendingOffer(userId);
    const targets=pending?.products.filter(product=>(!scope||product.product_type===scope)&&products.some(item=>item.plan===product.plan_code&&item.available&&item.stock>0))??[];
    if(!pending||!targets.length)return;
    const token=`${userId}:${scope}:${pending.code}:${targets.map(item=>item.plan_code).join(',')}`;
    if(pendingToken.current===token)return;
    pendingToken.current=token;void apply(targets.map(item=>item.plan_code),pending.code);
  },[userId,scope,products,enabled]);
  return {selectedCoupons,quotedOffers:Object.values(quotes),checking,error,select,
    clear:()=>{generation.current++;lock.current=false;setQuotes({});setSelectedCoupons({});setChecking(false);}};
}
