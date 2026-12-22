import {useEffect, useState} from 'react';
import {Apple, Coins, Crown, Gift, Image, LayoutDashboard, MessageSquareHeart, MoreHorizontal, ShoppingBag, Tv, User, X, Zap} from 'lucide-react';
import type {DashboardTab} from '../../pages/DashboardPage';
import {ModalPortal} from '../common/ModalPortal';
import {ThemeToggle} from './ThemeToggle';

const primary = [
  {tab: 'overview', label: 'Tổng quan', short: 'Tổng quan', icon: LayoutDashboard},
  {tab: 'locket', label: 'Locket Gold', short: 'Gold', icon: Crown},
  {tab: 'wizard', label: 'Locket Gold Pro 6 in 1', short: 'Pro 6 in 1', icon: Zap},
  {tab: 'orders', label: 'Đơn hàng', short: 'Đơn hàng', icon: ShoppingBag},
] as const;
const secondary = [
  {tab: 'referrals', label: 'Giới thiệu bạn bè', icon: Gift},
  {tab: 'frames', label: 'Khung Locket', icon: Image},
  {tab: 'netflix', label: 'Netflix', icon: Tv},
  {tab: 'wallet', label: 'Ví Coin & Nạp', icon: Coins},
  {tab: 'dns', label: 'Cài đặt DNS', icon: Apple},
  {tab: 'feedback', label: 'Feedback & ảnh', icon: MessageSquareHeart},
  {tab: 'account', label: 'Tài khoản', icon: User},
] as const;

export function DashboardMobileNavigation({activeTab, activeOrdersCount, onChange}: {
  activeTab: DashboardTab; activeOrdersCount: number; onChange: (tab: DashboardTab) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {setOpen(false);}, [activeTab]);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {if (query.matches) setOpen(false);};
    query.addEventListener('change', closeOnDesktop);
    return () => query.removeEventListener('change', closeOnDesktop);
  }, []);
  const choose = (tab: DashboardTab) => {setOpen(false); onChange(tab);};
  const moreActive = secondary.some(item => item.tab === activeTab);
  return <>
    <nav aria-label="Thanh điều hướng di động" className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/95 md:hidden">
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 gap-1 px-2">
        {primary.map(({tab, label, short, icon: Icon}) => <button key={tab} type="button" aria-label={label} aria-current={activeTab === tab ? 'page' : undefined} onClick={() => choose(tab)}
          className={`relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[10px] ${activeTab === tab ? 'font-extrabold text-amber-700 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
          <Icon className="h-5 w-5"/><span>{short}</span>
          {tab === 'orders' && activeOrdersCount > 0 && <span className="absolute right-2 top-1 rounded-full bg-rose-600 px-1.5 text-[9px] font-bold text-white">{activeOrdersCount}</span>}
        </button>)}
        <button type="button" aria-label="Thêm" aria-haspopup="dialog" aria-expanded={open} aria-current={moreActive ? 'page' : undefined} onClick={() => setOpen(true)}
          className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[10px] ${moreActive ? 'font-extrabold text-amber-700 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-400'}`}><MoreHorizontal className="h-5 w-5"/><span>Thêm</span></button>
      </div>
    </nav>
    {open && <ModalPortal isOpen onClose={() => setOpen(false)} ariaLabel="Thêm tiện ích" className="max-w-md !rounded-3xl">
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><div className="min-w-0 flex-1"><h2 className="font-extrabold">Thêm tiện ích</h2><p className="mt-1 text-xs text-zinc-500">Dịch vụ và tài khoản của bạn</p></div><ThemeToggle/><button type="button" aria-label="Đóng menu" onClick={() => setOpen(false)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-zinc-200 dark:border-zinc-700"><X className="h-4 w-4"/></button></div>
        <div className="grid grid-cols-2 gap-2">
          {secondary.map(({tab, label, icon: Icon}) => <button key={tab} type="button" aria-current={activeTab === tab ? 'page' : undefined} onClick={() => choose(tab)}
            className={`flex min-h-20 min-w-0 flex-col items-start justify-center gap-2 rounded-2xl border p-3 text-left text-xs font-semibold ${activeTab === tab ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200' : 'border-zinc-200 bg-zinc-50/60 hover:bg-amber-50 dark:border-zinc-700 dark:bg-zinc-800/50'}`}><Icon className="h-5 w-5 text-amber-600"/><span>{label}</span></button>)}
        </div>
      </div>
    </ModalPortal>}
  </>;
}
