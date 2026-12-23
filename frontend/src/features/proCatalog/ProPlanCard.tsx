import {Heart,ArrowRight,Apple,Smartphone} from 'lucide-react';
import type {PlanItem} from '../../types/api';
import {formatVND,formatCoin,formatDuration} from '../../pages/dashboard/PlanDetailsModal';
import {useSeasonal} from '../seasonal/SeasonalProvider';
import {ProBenefits} from './ProBenefits';
import {isProTrial} from '../proTrial/useProTrial';
import {CouponOffers} from '../packageCoupons/CouponOffers';
import type {PackageCouponOffer} from '../packageCoupons/types';
export function ProPlanCard({plan,selected,blocked,onOpen,couponOffers=[],onChooseCoupon}:{plan:PlanItem;selected:boolean;blocked:boolean;onOpen:(plan:PlanItem)=>void;couponOffers?:PackageCouponOffer[];onChooseCoupon?:(plan:PlanItem,offer:PackageCouponOffer)=>void}) {
  const {season}=useSeasonal();const popular=!!plan.is_popular,outOfStock=plan.inventory_status==='out_of_stock';
  const title=plan.name.replace(/^locket\s+gold\s+pro\s*[46]\s*(?:in|trong)\s*1\s*[-·:]?\s*/i,'').trim()||plan.name;
  return <article aria-label={`Gói ${plan.name}`} aria-disabled={blocked}
    data-selected={selected} className={`pro-plan-card${popular?' pro-plan-card--popular':''}${selected?' pro-plan-card--selected':''}${outOfStock?' pro-plan-card--unavailable':''}`}
    onClick={()=>{if(!blocked)onOpen(plan);}}>
    <svg className="pro-plan-paper" viewBox="0 0 400 22" preserveAspectRatio="none" aria-hidden="true"><path d="M0 7q20 19 42 4T84 8t44 2 45 0 45-1 45 4 45-2 46-2 46-2"/></svg>
    {(popular||outOfStock)&&<span className="pro-plan-ribbon">{outOfStock?'Tạm hết gói':'Phổ biến nhất'}</span>}
    <div className="pro-plan-heading"><div className="pro-locket-icon" aria-hidden="true"><Heart fill="currentColor" size={34}/>
      {season==='christmas'&&<svg className="pro-santa-hat" viewBox="0 0 46 34"><path d="M6 24C4 7 15 0 27 5l10 16z" fill="#bc2439" stroke="#33271d" strokeWidth="2"/><path d="m4 24 33-7 3 8-34 7z" fill="#fff9ec" stroke="#33271d" strokeWidth="2"/><circle cx="31" cy="6" r="5" fill="#fff9ec" stroke="#33271d" strokeWidth="2"/></svg>}</div>
      <div><p className="pro-plan-kicker">Locket Gold Pro 6 in 1</p><h3>{title}</h3><p className="pro-plan-duration">{formatDuration(plan.duration_days,plan.activation_provider)}</p></div></div>
    <div className="pro-plan-price"><strong>{formatVND(plan.price_vnd)}</strong><span>hoặc {formatCoin(plan.price_coin)}</span></div>
    {onChooseCoupon && <CouponOffers offers={couponOffers} disabled={blocked} onSelect={code => {const offer=couponOffers.find(item=>item.code===code);if(offer)onChooseCoupon(plan,offer);}}/>}
    {plan.short_description&&<p className="pro-plan-description">{plan.short_description}</p>}
    <div className="pro-plan-platform">{plan.supported_platforms!=='android'&&<Apple size={14}/>} {plan.supported_platforms!=='ios'&&<Smartphone size={14}/>}<span>{plan.supported_platforms==='ios'?'Chỉ iOS':plan.supported_platforms==='android'?'Android':'iOS & Android'} · Admin xử lý</span></div>
    <div className="pro-plan-bottom"><button type="button" className="pro-plan-cta" disabled={blocked} aria-label={`Xem chi tiết gói ${plan.name} - ${formatVND(plan.price_vnd)}`}>{outOfStock?'Xem thông tin gói':isProTrial(plan)?'Dùng thử ngay':'Nâng cấp ngay'}<ArrowRight size={19}/></button><span className="pro-plan-footnote">Xem chi tiết và xác nhận trước thanh toán</span></div>
    <ProBenefits features={Array.isArray(plan.features)?plan.features:[]} compact/>
  </article>;
}
