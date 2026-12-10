import React, {useEffect, useId, useState} from 'react';
import {createPortal} from 'react-dom';
import {motion, useReducedMotion} from 'motion/react';
import {useLocation, useNavigate} from 'react-router-dom';
import {BookOpen, ChevronRight, ClipboardList, HelpCircle, LifeBuoy, LogIn, Sparkles, UserPlus, X, type LucideIcon} from 'lucide-react';
import {useOverlay} from '../../context/OverlayContext';
import {ModalPortal} from '../../components/common/ModalPortal';
import {SupportChannels} from '../../components/support/SupportLauncher';
import {usePurchaseGuide} from './PurchaseGuideProvider';
import {currentGuideStep, guideDestination, guideFaq, guideSteps} from './steps';
import {GuideSpotlight} from './GuideSpotlight';
import type {GuideJourney} from './model';
import {ProTrialOffer,PRO_TRIAL_DESTINATION,hasFreeTrialOffer} from '../proTrial/ProTrialOffer';
import type {ProTrialStatus} from '../proTrial/useProTrial';

function Sprite({expression = 'welcome', className = 'h-16 w-16'}: {expression?: 'welcome' | 'point' | 'waiting' | 'complete'; className?: string}) {
  const id = useId().replace(/:/g, '');
  return <svg viewBox="0 0 80 80" aria-hidden="true" className={`${className} shrink-0 drop-shadow-md`}>
    <defs><linearGradient id={id} x2="0.8" y2="1"><stop stopColor="#fff3af"/><stop offset="1" stopColor="#f59e0b"/></linearGradient></defs>
    <ellipse cx="20" cy="43" rx="11" ry="18" transform="rotate(-35 20 43)" fill="#a7f3d0" fillOpacity=".85"/>
    <ellipse cx="60" cy="43" rx="11" ry="18" transform="rotate(35 60 43)" fill="#fef3c7" fillOpacity=".95"/>
    <path d="M25 65Q40 43 55 65Q40 76 25 65" fill="#fbbf24"/><circle cx="40" cy="35" r="22" fill={`url(#${id})`}/>
    <path d="M21 27Q28 6 48 15L60 28Q45 28 41 17Q34 30 21 27" fill="#92400e"/>
    <path d="m29 12 4-8 7 7 8-6 3 10" fill="#fbbf24" stroke="#fef3c7" strokeWidth="2"/>
    {expression === 'complete' ? <g stroke="#78350f" strokeWidth="2.5" strokeLinecap="round" fill="none"><path d="m29 34 4-3 4 3"/><path d="m44 34 4-3 4 3"/></g> : <g fill="#78350f"><ellipse cx="32" cy="34" rx="2.3" ry={expression === 'waiting' ? 1 : 3.2}/><ellipse cx="48" cy="34" rx="2.3" ry={expression === 'waiting' ? 1 : 3.2}/></g>}
    <ellipse cx="26" cy="42" rx="4" ry="2.5" fill="#fb7185" fillOpacity=".45"/><ellipse cx="54" cy="42" rx="4" ry="2.5" fill="#fb7185" fillOpacity=".45"/>
    <path d="M35 44Q40 49 45 44" fill="none" stroke="#92400e" strokeWidth="2" strokeLinecap="round"/>
    <path d={expression === 'point' ? 'm55 57 12-17' : 'm58 61 9-21'} stroke="#92400e" strokeWidth="2"/>
    <path d="m67 31 2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#fcd34d" stroke="#fff7d6"/>
    <path d="m10 14 1.5 4L16 20l-4.5 1.5L10 26l-1.5-4.5L4 20l4.5-2z" fill="#fbbf24"/>
  </svg>;
}

type Panel = 'account' | 'dashboard' | 'menu' | 'choose' | 'faq' | 'support';
const choices: Array<{label: string; journey: GuideJourney; product: 'locket' | 'netflix'}> = [
  {label: 'Nâng cấp Locket Pro', journey: 'activation', product: 'locket'},
  {label: 'Nâng cấp Locket Gold', journey: 'keyshop', product: 'locket'},
  {label: 'Mua key Netflix', journey: 'keyshop', product: 'netflix'},
];

export const GuideCompanion: React.FC<{authenticated: boolean; loading?: boolean; unavailable?: boolean;suppressDashboardWelcome?:boolean;trialPromotion?:ProTrialStatus|null}> = ({authenticated, loading = false, unavailable = false,suppressDashboardWelcome=false,trialPromotion}) => {
  const guide = usePurchaseGuide();
  const {hasActiveOverlay} = useOverlay();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const [view, setView] = useState<Panel | null>(null);
  const [answer, setAnswer] = useState<number | null>(null);
  const [welcomeReady, setWelcomeReady] = useState(false);
  const titleId = useId();
  const isLandingGuest = !authenticated && location.pathname === '/';
  const isCustomerDashboard = authenticated && (location.pathname === '/dashboard' || location.pathname.startsWith('/dashboard/'));
  const automaticPanel = isLandingGuest ? 'account' : isCustomerDashboard && !suppressDashboardWelcome ? 'dashboard' : null;
  const enabled = import.meta.env.VITE_PURCHASE_GUIDE_ENABLED !== '0';
  const welcomeAllowed = guide?.welcomeAllowed ?? false;
  const acknowledge = guide?.acknowledge;
  const busy = guide?.progress?.pendingPayment || guide?.progress?.uncertain;
  const showTrial = isCustomerDashboard && !unavailable && !busy
    && !['payment','review','completed'].includes(guide?.progress?.stage||'') && hasFreeTrialOffer(trialPromotion);
  const openTrial = () => {guide?.acknowledge();setView(null);navigate(PRO_TRIAL_DESTINATION);};
  // Let already mounted dialogs register before opening an automatic welcome.
  useEffect(() => {setWelcomeReady(true);}, []);
  useEffect(() => {setView(null);setAnswer(null);}, [location.pathname, location.search]);
  useEffect(()=>{if(suppressDashboardWelcome) setView(previous=>previous==='dashboard'?null:previous);},[suppressDashboardWelcome]);
  useEffect(() => {
    if (!welcomeReady || !automaticPanel || !enabled || loading || unavailable || busy || !welcomeAllowed || hasActiveOverlay || view || !acknowledge) return;
    acknowledge();
    setView(automaticPanel);
  }, [welcomeReady, automaticPanel, enabled, loading, unavailable, busy, welcomeAllowed, hasActiveOverlay, view, acknowledge]);
  if (!guide || loading || location.pathname.startsWith('/admin') || !enabled) return null;
  const {state, progress} = guide;
  const tour = state.journey ? guideSteps[state.journey] : null;
  const step = state.journey ? currentGuideStep(state.journey, progress) : null;
  const showWelcome = !automaticPanel && !(isCustomerDashboard && suppressDashboardWelcome) && guide.welcomeAllowed && !hasActiveOverlay && !unavailable && !busy && !view;
  const currentTab = new URLSearchParams(location.search).get('tab');
  const compactLauncher = isCustomerDashboard;
  const inGuideModule = authenticated
    ? isCustomerDashboard && (state.journey === 'activation' ? currentTab === 'wizard' : currentTab === state.product)
    : isLandingGuest;
  const showCoach = state.status === 'guiding' && inGuideModule && !!step && !hasActiveOverlay && !unavailable && !busy && !view;
  const isWelcomePanel = view === 'account' || view === 'dashboard';
  const expression = progress?.orderStatus === 'completed' ? 'complete' : busy || ['paid', 'queued', 'processing', 'awaiting_reconciliation'].includes(progress?.orderStatus || '') ? 'waiting' : showCoach ? 'point' : 'welcome';
  const start = (journey: GuideJourney, product: 'locket' | 'netflix') => {
    guide.start(journey, product);setView(null);
    if (authenticated) navigate(guideDestination(journey, product));
  };
  const goOrders = () => {setView(null);navigate(authenticated ? '/dashboard?tab=orders' : '/login?returnTo=%2Fdashboard%3Ftab%3Dorders');};
  const goWallet = () => {setView(null);navigate('/dashboard?tab=wallet');};
  const goToAuth = (action: 'login' | 'register') => {
    const destination = state.journey ? guideDestination(state.journey, state.product) : '/dashboard';
    guide.acknowledge();setView(null);
    navigate(`/${action}?returnTo=${encodeURIComponent(destination)}`);
  };
  const menu: Array<{label: string; icon: LucideIcon; action: () => void}> = [
    ...(!authenticated ? [
      {label: 'Đăng nhập', icon: LogIn, action: () => goToAuth('login')},
      {label: 'Đăng ký tài khoản', icon: UserPlus, action: () => goToAuth('register')},
    ] : []),
    {label: 'Hướng dẫn mua', icon: BookOpen, action: () => setView('choose')},
    {label: 'Câu hỏi thường gặp', icon: HelpCircle, action: () => setView('faq')},
    {label: 'Đơn của tôi', icon: ClipboardList, action: goOrders},
    {label: 'Liên hệ hỗ trợ', icon: LifeBuoy, action: () => setView('support')},
  ];
  const launcher = !hasActiveOverlay && !showCoach ? <motion.button type="button" aria-label="Mở tinh linh hướng dẫn" title={showTrial ? `Còn ${trialPromotion!.free_remaining}/2 suất dùng thử Pro miễn phí` : 'Hướng dẫn mua và hỗ trợ'} onClick={() => {guide.acknowledge();setView('menu');}}
    initial={reduceMotion ? false : {opacity: 0}} animate={{opacity: 1}}
    className={`seasonal-companion flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-gradient-to-br from-white to-amber-100 shadow-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/50 dark:border-amber-700 dark:from-zinc-800 dark:to-amber-950 ${compactLauncher ? 'relative h-11 w-11 justify-center' : 'fixed bottom-5 right-4 z-50 h-14 pr-3 md:right-6'}`}>
    <Sprite expression={expression} className={compactLauncher ? 'h-10 w-10' : 'h-14 w-14'}/>
    <span className={compactLauncher ? 'sr-only' : 'text-left text-[11px] font-extrabold leading-4 text-amber-900 dark:text-amber-200'}>Tinh linh<small className="block text-[10px] font-medium text-zinc-500 dark:text-zinc-400">{showTrial ? `Còn ${trialPromotion!.free_remaining} suất miễn phí` : 'Hướng dẫn & hỗ trợ'}</small></span>
    {showTrial && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{trialPromotion!.free_remaining}</span>}
  </motion.button> : null;
  return <>
    {showWelcome && <aside aria-label="Lời chào tinh linh" className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] left-3 right-3 z-50 max-h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-3xl border border-amber-300/70 bg-white p-4 shadow-xl dark:border-amber-800 dark:bg-zinc-900 sm:left-auto sm:right-6 sm:w-80 md:bottom-24">
      <div className="flex items-start gap-3"><Sparkles className="mt-1 h-5 w-5 shrink-0 text-amber-500"/><div><p className="text-sm font-extrabold text-zinc-900 dark:text-white">Mình giúp bạn chọn gói nhé?</p><p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">Cùng xem đúng gói, đúng thông tin rồi hãy xác nhận mua.</p></div></div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => {guide.acknowledge();setView('choose');}} className="seasonal-action min-h-11 rounded-xl bg-amber-500 px-3 text-xs font-extrabold text-zinc-950">Hướng dẫn mình</button>
        <button type="button" onClick={guide.dismiss} className="min-h-11 rounded-xl bg-zinc-100 px-3 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Mình tự khám phá</button>
        <button type="button" onClick={guide.snoozeWelcome} className="col-span-2 min-h-11 rounded-xl border border-zinc-200 px-3 text-xs font-semibold text-zinc-500 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">Tạm ẩn trong 2 giờ</button>
      </div>
    </aside>}
    {showCoach && step && tour && <GuideSpotlight target={guide.anchors.current.get(step.anchor) || null} step={step} index={state.step} total={tour.length}
      canNext={guide.reached > state.step || progress?.orderStatus === 'completed'} onPrevious={() => guide.dispatch({type: 'previous'})}
      onNext={() => state.step === tour.length - 1 ? guide.finish() : guide.dispatch({type: 'next', allowed: guide.reached > state.step, last: tour.length - 1})}
      onDismiss={guide.dismiss} login={!authenticated ? () => goToAuth('login') : undefined} register={!authenticated ? () => goToAuth('register') : undefined}/>}
    {isCustomerDashboard && guide.launcherTarget ? createPortal(launcher, guide.launcherTarget) : launcher}
    {view && <ModalPortal isOpen onClose={() => setView(null)} className="max-w-md overflow-y-hidden" ariaLabelledBy={titleId}>
      <div className="flex shrink-0 items-center gap-2 border-b border-amber-100 bg-gradient-to-br from-amber-50 to-white p-3 dark:border-amber-900/40 dark:from-amber-950/30 dark:to-zinc-900 sm:gap-3 sm:p-4">
        <Sprite expression={expression} className={isWelcomePanel ? 'h-14 w-14 sm:h-16 sm:w-16' : 'h-10 w-10 sm:h-16 sm:w-16'}/>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">{isWelcomePanel ? 'Tinh linh đồng hành' : 'Bạn đồng hành mua gói'}</p>
          <h2 id={titleId} className="break-words text-base font-extrabold leading-snug text-zinc-900 dark:text-white sm:text-lg">{view === 'account' ? 'Mình giúp bạn bắt đầu nhé!' : view === 'dashboard' ? 'Mình hướng dẫn bạn dùng trang nhé!' : view === 'support' ? 'Hỗ trợ trực tiếp' : view === 'faq' ? 'Câu hỏi thường gặp' : view === 'choose' ? 'Bạn muốn mình hướng dẫn gì?' : 'Tinh linh hướng dẫn'}</h2>
        </div>
        <button aria-label="Đóng tinh linh" type="button" onClick={() => setView(null)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/70 text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:bg-zinc-800"><X className="h-4 w-4"/></button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5">
        {showTrial && (view==='dashboard' || view==='menu') && <ProTrialOffer status={trialPromotion} onOpen={openTrial}/>}
        {view === 'dashboard' && <>
          <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">Mình sẽ giúp bạn chọn đúng gói, kiểm tra thông tin trước khi mua và theo dõi đơn sau thanh toán.</p>
          <button type="button" onClick={() => setView('choose')} className="seasonal-action flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-zinc-950 hover:bg-amber-400"><BookOpen className="h-5 w-5"/>Hướng dẫn mình</button>
          <ol aria-label="Các bước sử dụng dịch vụ" className="space-y-3 rounded-2xl bg-zinc-50 p-3 dark:bg-zinc-800">
            {[
              ['Chọn dịch vụ và gói phù hợp', 'Locket Gold, Locket Pro hoặc Netflix. Xem kỹ quyền lợi và thời hạn trước khi chọn.'],
              ['Kiểm tra rồi xác nhận thanh toán', 'Chọn Coin hoặc VietQR, xem lại thông tin và tổng tiền trước khi xác nhận.'],
              ['Theo dõi trong Đơn của tôi', 'Xem trạng thái đơn, hướng dẫn nâng cấp và kết quả bàn giao sau thanh toán.'],
            ].map(([title, description], index) => <li key={title} className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-extrabold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{index + 1}</span>
              <div className="min-w-0"><p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{title}</p><p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{description}</p></div>
            </li>)}
          </ol>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-label="Mở ví Coin" onClick={goWallet} className="min-h-11 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Ví Coin &amp; Nạp</button>
            <button type="button" onClick={goOrders} className="min-h-11 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Đơn của tôi</button>
          </div>
        </>}
        {view === 'account' && <>
          <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">Bạn đã có tài khoản trên website chưa? Đăng nhập hoặc đăng ký để chọn gói, thanh toán và theo dõi đơn nâng cấp Locket Gold.</p>
          <button type="button" aria-label="Đăng nhập" onClick={() => goToAuth('login')} className="seasonal-action flex min-h-16 w-full items-center gap-3 rounded-2xl bg-amber-500 p-3 text-left text-zinc-950 hover:bg-amber-400">
            <LogIn className="h-6 w-6 shrink-0"/>
            <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">Đăng nhập</span><span className="mt-1 block text-xs leading-5">Đã có tài khoản? Dùng email hoặc username và mật khẩu website.</span></span>
            <ChevronRight className="h-4 w-4 shrink-0"/>
          </button>
          <button type="button" aria-label="Đăng ký tài khoản" onClick={() => goToAuth('register')} className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-left text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100 dark:hover:bg-amber-950/50">
            <UserPlus className="h-6 w-6 shrink-0"/>
            <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">Đăng ký tài khoản</span><span className="mt-1 block text-xs leading-5">Chưa có tài khoản? Tạo mới bằng email, username và mật khẩu của bạn.</span></span>
            <ChevronRight className="h-4 w-4 shrink-0"/>
          </button>
          <p className="rounded-xl bg-zinc-50 p-3 text-xs leading-5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Đây là tài khoản website để quản lý đơn hàng. Bạn không cần cung cấp tài khoản, mật khẩu iCloud hay mã xác minh Apple.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setView('choose')} className="min-h-11 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Xem hướng dẫn mua gói</button>
            <button type="button" onClick={() => setView('faq')} className="min-h-11 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Câu hỏi thường gặp</button>
          </div>
        </>}
        {isWelcomePanel && <div className="grid grid-cols-2 gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          <button type="button" onClick={() => {guide.dismiss();setView(null);}} className="min-h-11 rounded-xl px-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400">{view === 'dashboard' ? 'Mình tự khám phá' : 'Xem trang trước'}</button>
          <button type="button" onClick={() => {guide.snoozeWelcome();setView(null);}} className="min-h-11 rounded-xl border border-zinc-200 px-2 text-xs font-semibold text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">Tạm ẩn trong 2 giờ</button>
        </div>}
        {unavailable && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">Web đang tạm thời chưa sẵn sàng mua hàng. Bạn có thể xem hướng dẫn hoặc liên hệ hỗ trợ.</p>}
        {busy && <button type="button" onClick={goOrders} className="min-h-11 w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-sm font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">Tiếp tục đơn đang chờ · Xem lịch sử</button>}
        {view === 'menu' && menu.map(({label, icon: Icon, action}) => <button key={label} type="button" onClick={action} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-zinc-200 p-3 text-left text-sm font-bold text-zinc-800 hover:border-amber-400 hover:bg-amber-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-amber-950/30"><Icon className="h-5 w-5 text-amber-600"/>{label}<ChevronRight className="ml-auto h-4 w-4 text-zinc-400"/></button>)}
        {view === 'choose' && choices.map(({label, journey, product}) => <button key={label} disabled={unavailable || !!busy} onClick={() => start(journey, product)} type="button" className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-zinc-200 p-4 text-left text-sm font-bold text-zinc-800 hover:border-amber-400 disabled:opacity-50 dark:border-zinc-700 dark:text-white"><span className="min-w-0 break-words">{label}</span><ChevronRight className="h-4 w-4 shrink-0 text-amber-600"/></button>)}
        {view === 'faq' && guideFaq.map(([question, response], index) => <div key={question} className="rounded-2xl border border-zinc-200 dark:border-zinc-700"><button type="button" aria-expanded={answer === index} onClick={() => setAnswer(answer === index ? null : index)} className="min-h-12 w-full p-3 text-left text-sm font-bold text-zinc-800 dark:text-zinc-100">{question}</button>{answer === index && <p className="px-3 pb-4 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{response}</p>}</div>)}
        {view === 'support' && <SupportChannels/>}
        {view !== 'menu' && !isWelcomePanel && <button type="button" onClick={() => {setView('menu');setAnswer(null);}} className="min-h-11 w-full text-xs font-bold text-zinc-500">Về menu tinh linh</button>}
      </div>
    </ModalPortal>}
  </>;
};
