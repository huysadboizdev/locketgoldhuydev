import {useId,useState} from 'react';
import {Check,ChevronDown,Gift} from 'lucide-react';
import {splitProBenefits} from './benefits';
import {AppIcon} from './AppIcon';
import './proCatalog.css';
export function ProBenefits({features,compact=false}:{features:string[];compact?:boolean}) {
  const {benefits,gifts}=splitProBenefits(features);
  const [expanded,setExpanded]=useState(false);
  const contentId=useId();
  return <div className={`pro-benefits${compact?' pro-benefits--compact':''}`} data-expanded={expanded} onClick={compact?event=>event.stopPropagation():undefined}>
    {compact&&features.length>0&&<button type="button" className="pro-benefits-toggle" aria-expanded={expanded} aria-controls={contentId} onClick={()=>setExpanded(value=>!value)}>
      <span><strong>{expanded?'Thu gọn quyền lợi và quà tặng':'Xem quyền lợi và quà tặng'}</strong><span className="pro-benefits-count">{[benefits.length>0?`${benefits.length} quyền lợi`:null,gifts.length>0?`${gifts.length} app tặng kèm`:null].filter(Boolean).join(' · ')}</span></span><ChevronDown size={18} aria-hidden="true"/>
    </button>}
    <div id={contentId} className="pro-benefits-content">
    {benefits.length>0&&<ul className="pro-benefits-list" aria-label="Quyền lợi Locket Pro">{benefits.map((text,index)=><li key={index}><span className="pro-benefit-check" aria-hidden="true"><Check size={15}/></span><span>{text}</span></li>)}</ul>}
    {gifts.length>0&&<section className="pro-gifts" aria-label="Quà tặng kèm theo"><div className="pro-gift-heading"><h4><Gift size={16} aria-hidden="true"/>Quà tặng kèm theo</h4><span>+{gifts.length} App</span></div>
      <ul aria-label="Ứng dụng đi kèm">{gifts.map((gift,index)=><li key={index}><AppIcon app={gift.app}/><span className="pro-gift-name">{gift.text}</span><span className="pro-gift-label">{gift.free?'FREE':'Kèm theo'}</span></li>)}</ul>
    </section>}
    {!features.length&&<p className="pro-benefits-empty">Chưa có thông tin quyền lợi bổ sung.</p>}
    </div>
  </div>;
}
