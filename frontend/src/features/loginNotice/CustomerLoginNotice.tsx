import {useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {Copy,Check,ArrowRight,Loader2,X,Ticket} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import {renderPopupIcon} from '../../components/common/AnnouncementDialog';
import {useAuth} from '../../hooks/useAuth';
import {useToast} from '../../hooks/useToast';
import {useOverlay} from '../../context/OverlayContext';
import {usePurchaseGuide} from '../purchaseGuide/PurchaseGuideProvider';
import {fetchLoginNotice} from './api';
import {claimNotice,noticeSeen} from './session';
import {savePendingOffer,offerDestinations,type OfferKind} from './offer';
import type {LoginNotice} from './types';
import {ProTrialOffer,PRO_TRIAL_DESTINATION} from '../proTrial/ProTrialOffer';
import type {ProTrialStatus} from '../proTrial/useProTrial';
import './loginNotice.css';

const money=(amount:number)=>new Intl.NumberFormat('vi-VN').format(amount)+'đ';
export function CustomerLoginNotice({enabled,unavailable=false,trialPromotion}:{enabled:boolean;unavailable?:boolean;trialPromotion?:ProTrialStatus|null}) {
  const {user,isAuthenticated,isLoading,loginSessionId}=useAuth();
  const {hasAuthToast}=useToast();const {hasBlockingDialog}=useOverlay();
  const guide=usePurchaseGuide();const location=useLocation();const navigate=useNavigate();
  const [notice,setNotice]=useState<LoginNotice|null>(null);
  const [visible,setVisible]=useState(false);const [acting,setActing]=useState(false);
  const [copied,setCopied]=useState(false);const [error,setError]=useState('');
  const [deadline,setDeadline]=useState<number|null>(null);
  const lastChecked=useRef(0);
  const refreshRef=useRef<((initial?:boolean)=>Promise<void>)|null>(null);
  const generation=useRef(0);const visibleRef=useRef(false);visibleRef.current=visible;
  const currentNotice=useRef(notice);currentNotice.current=notice;
  const userId=user?.id;
  const eligible=enabled && isAuthenticated && !isLoading && !!userId && !!loginSessionId && user?.role!=='admin';
  useEffect(()=>{
    const ticket=++generation.current;
    setNotice(null);setVisible(false);setActing(false);setError('');setCopied(false);setDeadline(null);
    if(!eligible || !userId || !loginSessionId || noticeSeen(userId,loginSessionId)) return;
    let loading=false;
    const refresh=async(initial=false)=>{
      if(loading || !initial && !visibleRef.current) return;
      loading=true;
      try {
        const response=await fetchLoginNotice();if(ticket!==generation.current) return;
        if(!response.success) return;
        lastChecked.current=Date.now();
        const next=response.notice;
        const boundary=next?.valid_until?Date.parse(next.valid_until):NaN;
        const serverNow=response.server_now?Date.parse(response.server_now):Date.now();
        const remaining=Number.isFinite(boundary)&&Number.isFinite(serverNow)?boundary-serverNow:null;
        setDeadline(remaining!==null?Date.now()+Math.max(0,remaining):null);
        if(remaining!==null && remaining<=0) {setNotice(null);return;}
        if(!initial && next?.id!==currentNotice.current?.id) {setVisible(false);setNotice(null);return;}
        setNotice(next);
        if(!next) setVisible(false);
      }catch{/* A failed greeting must not block the dashboard or checkout. */}
      finally{loading=false;}
    };
    refreshRef.current=refresh;
    void refresh(true);
    const timer=window.setInterval(()=>void refresh(),30000);
    const onFocus=()=>void refresh();window.addEventListener('focus',onFocus);
    return ()=>{generation.current+=1;refreshRef.current=null;clearInterval(timer);window.removeEventListener('focus',onFocus);};
  },[eligible,userId,loginSessionId]);
  useEffect(()=>{
    if(deadline===null) return;
    const expire=()=>{setNotice(null);setDeadline(null);void refreshRef.current?.(true);};
    const remaining=deadline-Date.now();
    if(remaining<=0) {expire();return;}
    const timer=window.setTimeout(expire,Math.min(remaining,2_147_000_000));
    return ()=>clearTimeout(timer);
  },[deadline]);
  const busy=!!guide?.progress?.pendingPayment || !!guide?.progress?.uncertain
    || ['payment','review','completed'].includes(guide?.progress?.stage||'');
  const allowedRoute=location.pathname==='/dashboard' || location.pathname.startsWith('/dashboard/');
  const blocked=unavailable || hasAuthToast || hasBlockingDialog || busy || !allowedRoute;
  useEffect(()=>{
    if(!eligible || !notice || visible || blocked || !userId || !loginSessionId) return;
    if(Date.now()-lastChecked.current>2000) {void refreshRef.current?.(true);return;}
    const timer=window.setTimeout(()=>{if((deadline===null || Date.now()<deadline) && claimNotice(userId,loginSessionId)) setVisible(true);},300);
    return ()=>clearTimeout(timer);
  },[eligible,notice,visible,blocked,userId,loginSessionId,deadline]);
  const close=()=>{generation.current+=1;setVisible(false);setNotice(null);setDeadline(null);setActing(false);};
  const copy=async()=>{
    if(!notice?.coupon) return;
    const ticket=generation.current;
    try {await navigator.clipboard.writeText(notice.coupon.code);if(ticket===generation.current) {setCopied(true);setError('');}}
    catch{if(ticket===generation.current) setError('Chưa sao chép được. Bạn có thể chọn mã bên trên để sao chép thủ công.');}
  };
  const act=async(kind?:OfferKind)=>{
    if(!notice || acting) return;
    if(notice.coupon && userId) {
      setActing(true);setError('');const ticket=generation.current;
      try {
        const fresh=await fetchLoginNotice();if(ticket!==generation.current) return;
        if(!fresh.success || !fresh.notice || fresh.notice.id!==notice.id || fresh.notice.coupon?.id!==notice.coupon.id) {
          if(fresh.success && fresh.notice?.id===notice.id) setNotice(fresh.notice);
          setError('Ưu đãi đã thay đổi hoặc không còn áp dụng. Hãy kiểm tra lại mã trước khi thanh toán.');return;
        }
        const destination=offerDestinations(fresh.notice.coupon).find(item=>!kind||item.kind===kind);
        if(!destination) {setError('Ưu đãi không còn áp dụng cho nhóm gói này.');return;}
        savePendingOffer(userId,fresh.notice.coupon,destination.kind);close();navigate(destination.url);
      }catch{if(ticket===generation.current) setError('Chưa kiểm tra được ưu đãi. Vui lòng thử lại.');}
      finally{if(ticket===generation.current) setActing(false);}
      return;
    }
    const url=notice.button_url;
    if(!url || /[\u0000-\u0020\u007f\\]/.test(url)) return;
    if(url.startsWith('/')&&!url.startsWith('//')) {close();navigate(url);}
    else if(url.startsWith('https://')) {window.open(url,'_blank','noopener,noreferrer');close();}
  };
  if(!eligible || !notice || !visible || blocked) return null;
  const coupon=notice.coupon;
  const destinations=coupon?offerDestinations(coupon):[];
  return <ModalPortal isOpen onClose={close} layerKind="announcement" ariaLabel="Lời chào sau đăng nhập" ariaLabelledBy="login-notice-title"
    className="login-notice-dialog max-w-lg" backdropClassName="bg-black/45 backdrop-blur-sm">
    <div className="login-notice" data-notice-season={notice.theme||'ordinary'}>
      <header className="login-notice-header"><div className="login-notice-art" aria-hidden="true">
        {notice.theme?<img src={`/seasonal/${notice.theme}-icon.svg`} alt="" width="72" height="72"/>:renderPopupIcon(notice.icon)}
      </div><button type="button" className="login-notice-close" aria-label="Đóng lời chào" onClick={close}><X size={20}/></button>
      <span className="login-notice-eyebrow">Một lời chào dành cho bạn</span><h2 id="login-notice-title">{notice.title}</h2></header>
      <div className="login-notice-body"><p className="login-notice-message">{notice.message}</p>
      <ProTrialOffer status={trialPromotion} onOpen={()=>{close();navigate(PRO_TRIAL_DESTINATION);}}/>
      {coupon&&<section className="login-notice-coupon" aria-label="Ưu đãi dành cho bạn"><div className="login-notice-offer-title"><Ticket size={18}/><strong>{coupon.discount_type==='percent'?`Giảm ${coupon.discount_value}%`:`Giảm ${money(coupon.discount_value)}`}</strong></div>
        <div className="login-notice-code-row"><code>{coupon.code}</code><button type="button" onClick={()=>void copy()} aria-label="Sao chép mã giảm giá">{copied?<Check size={17}/>:<Copy size={17}/>}<span>{copied?'Đã chép':'Sao chép'}</span></button></div>
        <p>{coupon.name}</p><p>Áp dụng {destinations.map(item=>item.label).join(', ')} phù hợp · Đơn từ {money(coupon.min_order_vnd)}{coupon.max_discount_vnd?` · Giảm tối đa ${money(coupon.max_discount_vnd)}`:''}.</p>
        {coupon.ends_at&&<p>Hết hạn: {new Date(coupon.ends_at*1000).toLocaleString('vi-VN')}</p>}
        <p className="login-notice-small">Giá và điều kiện được kiểm tra lại trước thanh toán. Chỉ áp dụng cho gói được chọn; không áp dụng nạp ví hoặc quà giới thiệu.</p>
      </section>}
      {error&&<p role="alert" className="login-notice-error">{error}</p>}</div>
      <footer className="login-notice-footer">{coupon?destinations.map(destination=><button key={destination.kind} type="button" disabled={acting} onClick={()=>void act(destination.kind)} className="login-notice-primary">{acting?<Loader2 size={18} className="animate-spin"/>:<ArrowRight size={18}/>}<span>{destinations.length>1?`Dùng ưu đãi ${destination.label}`:'Dùng ưu đãi'}</span></button>):notice.button_text&&notice.button_url&&<button type="button" onClick={()=>void act()} className="login-notice-primary"><ArrowRight size={18}/><span>{notice.button_text}</span></button>}
        <button type="button" className="login-notice-secondary" onClick={close}>Mình tự khám phá</button></footer>
    </div>
  </ModalPortal>;
}
