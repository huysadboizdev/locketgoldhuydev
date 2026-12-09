import {Check,Gift} from 'lucide-react';
import {splitProBenefits} from './benefits';
import {AppIcon} from './AppIcon';
import './proCatalog.css';
export function ProBenefits({features}:{features:string[]}) {
  const {benefits,gifts}=splitProBenefits(features);
  return <div className="pro-benefits">
    {benefits.length>0&&<ul className="pro-benefits-list" aria-label="Quyền lợi Locket Pro">{benefits.map((text,index)=><li key={index}><span className="pro-benefit-check" aria-hidden="true"><Check size={15}/></span><span>{text}</span></li>)}</ul>}
    {gifts.length>0&&<section className="pro-gifts" aria-label="Quà tặng kèm theo"><div className="pro-gift-heading"><h4><Gift size={16} aria-hidden="true"/>Quà tặng kèm theo</h4><span>+{gifts.length} App</span></div>
      <ul aria-label="Ứng dụng đi kèm">{gifts.map((gift,index)=><li key={index}><AppIcon app={gift.app}/><span className="pro-gift-name">{gift.text}</span><span className="pro-gift-label">{gift.free?'FREE':'Kèm theo'}</span></li>)}</ul>
    </section>}
    {!features.length&&<p className="pro-benefits-empty">Chưa có thông tin quyền lợi bổ sung.</p>}
  </div>;
}
