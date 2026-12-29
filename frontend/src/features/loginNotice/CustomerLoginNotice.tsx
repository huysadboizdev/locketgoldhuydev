import {useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {ArrowRight,X} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import {renderPopupIcon} from '../../components/common/AnnouncementDialog';
import {useAuth} from '../../hooks/useAuth';
import {useToast} from '../../hooks/useToast';
import {useOverlay} from '../../context/OverlayContext';
import {usePurchaseGuide} from '../purchaseGuide/PurchaseGuideProvider';
import {fetchLoginNotice} from './api';
import {claimNotice,noticeSeen} from './session';
import {savePendingOffer,offerDestinations,type OfferKind} from './offer';
import {NoticeCouponCards,noticeCoupons} from './NoticeCouponCards';
import type {LoginNotice,LoginNoticeCoupon} from './types';
import {ProTrialOffer,PRO_TRIAL_DESTINATION} from '../proTrial/ProTrialOffer';
import type {ProTrialStatus} from '../proTrial/useProTrial';
import './loginNotice.css';

export function CustomerLoginNotice({enabled,unavailable=false,trialPromotion}:{enabled:boolean;unavailable?:boolean;trialPromotion?:ProTrialStatus|null}) {
  const {user,isAuthenticated,isLoading,loginSessionId}=useAuth();
  const {hasAuthToast}=useToast();const {hasBlockingDialog,hasActiveOverlay}=useOverlay();
  const guide=usePurchaseGuide();const location=useLocation();const navigate=useNavigate();
  const [notice,setNotice]=useState<LoginNotice|null>(null);
  const [visible,setVisible]=useState(false);const [acting,setActing]=useState(false);
  const [copiedCode,setCopiedCode]=useState<string|null>(null);const [error,setError]=useState('');
  const [deadline,setDeadline]=useState<number|null>(null);
  const lastChecked=useRef(0);
  const refreshRef=useRef<((initial?:boolean)=>Promise<void>)|null>(null);
  const generation=useRef(0);const visibleRef=useRef(false);visibleRef.current=visible;
  const userId=user?.id;
  const eligible=enabled && isAuthenticated && !isLoading && !!userId && !!loginSessionId && user?.role!=='admin';
  useEffect(()=>{
    generation.current+=1;
    setNotice(null);setVisible(false);setActing(false);setError('');setCopiedCode(null);setDeadline(null);
    if(!eligible || !userId || !loginSessionId) return;
    let loading=false;
    const refresh=async()=>{
      if(loading) return;
      const ticket=generation.current;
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
        if(!visibleRef.current && noticeSeen(userId,loginSessionId,noticeCoupons(next).map(c=>c.id))) {
          setNotice(null);setDeadline(null);return;
        }
        setNotice(next);
        if(!next) setVisible(false);
      }catch{/* A failed greeting must not block the dashboard or checkout. */}
      finally{loading=false;}
    };
    refreshRef.current=refresh;
    void refresh();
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
    if(!eligible || !notice || blocked || !userId || !loginSessionId) return;
    const ids=noticeCoupons(notice).map(c=>c.id);
    if(visible) {claimNotice(userId,loginSessionId,ids);return;}
    if(hasActiveOverlay) return;
    if(Date.now()-lastChecked.current>2000) {void refreshRef.current?.(true);return;}
    const timer=window.setTimeout(()=>{if((deadline===null || Date.now()<deadline) && claimNotice(userId,loginSessionId,ids)) setVisible(true);},300);
    return ()=>clearTimeout(timer);
  },[eligible,notice,visible,blocked,hasActiveOverlay,userId,loginSessionId,deadline]);
  const close=()=>{generation.current+=1;setVisible(false);setNotice(null);setDeadline(null);setActing(false);};
  const copy=async(coupon:LoginNoticeCoupon)=>{
    if(!noticeCoupons(notice).some(item=>item.id===coupon.id)) return;
    const ticket=generation.current;
    try {await navigator.clipboard.writeText(coupon.code);if(ticket===generation.current) {setCopiedCode(coupon.code);setError('');}}
    catch{if(ticket===generation.current) setError('Chưa sao chép được. Bạn có thể chọn mã bên trên để sao chép thủ công.');}
  };
  const act=async(kind?:OfferKind,couponId?:number)=>{
    if(!notice || acting) return;
    const selected=noticeCoupons(notice).find(coupon=>coupon.id===couponId);
    if(couponId!==undefined&&!selected) {setError('Mã không còn khả dụng.');return;}
    if(selected && userId) {
      setActing(true);setError('');const ticket=generation.current;
      try {
        const fresh=await fetchLoginNotice();if(ticket!==generation.current) return;
        const freshCoupon=noticeCoupons(fresh.notice).find(coupon=>coupon.id===selected.id);
        if(!fresh.success || !fresh.notice || fresh.notice.id!==notice.id || !freshCoupon) {
          if(fresh.success && fresh.notice?.id===notice.id) setNotice(fresh.notice);
          setError('Ưu đãi đã thay đổi hoặc không còn áp dụng. Hãy kiểm tra lại mã trước khi thanh toán.');return;
        }
        const destination=offerDestinations(freshCoupon).find(item=>!kind||item.kind===kind);
        if(!destination) {setError('Ưu đãi không còn áp dụng cho nhóm gói này.');return;}
        savePendingOffer(userId,freshCoupon,destination.kind);close();navigate(destination.url);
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
  const coupons=noticeCoupons(notice);
  return <ModalPortal isOpen onClose={close} layerKind="announcement" ariaLabel="Lời chào sau đăng nhập" ariaLabelledBy="login-notice-title"
    className="login-notice-dialog max-w-lg" backdropClassName="bg-black/45 backdrop-blur-sm">
    <div className="login-notice" data-notice-season={notice.theme||'ordinary'}>
      <header className="login-notice-header"><div className="login-notice-art" aria-hidden="true">
        {notice.theme?<img src={`/seasonal/${notice.theme}-icon.svg`} alt="" width="72" height="72"/>:renderPopupIcon(notice.icon)}
      </div><button type="button" className="login-notice-close" aria-label="Đóng lời chào" onClick={close}><X size={20}/></button>
      <span className="login-notice-eyebrow">{coupons.length ? notice.title : 'Một lời chào dành cho bạn'}</span><h2 id="login-notice-title">{coupons.length ? `Bạn có ${coupons.length} mã giảm giá` : notice.title}</h2></header>
      <div className="login-notice-body"><p className="login-notice-message">{notice.message}</p>
      <NoticeCouponCards coupons={coupons} copiedCode={copiedCode} acting={acting} onCopy={coupon=>void copy(coupon)} onChoose={(coupon,kind)=>void act(kind,coupon.id)}/>
      <ProTrialOffer status={trialPromotion} onOpen={()=>{close();navigate(PRO_TRIAL_DESTINATION);}}/>
      {error&&<p role="alert" className="login-notice-error">{error}</p>}</div>
      <footer className="login-notice-footer">{!coupons.length&&notice.button_text&&notice.button_url&&<button type="button" onClick={()=>void act()} className="login-notice-primary"><ArrowRight size={18}/><span>{notice.button_text}</span></button>}
        <button type="button" className="login-notice-secondary" onClick={close}>Mình tự khám phá</button></footer>
    </div>
  </ModalPortal>;
}
