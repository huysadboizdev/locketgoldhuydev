import React from 'react';
import {
  LayoutDashboard,
  Users,
  PackageCheck,
  CreditCard,
  Tag,
  Ticket,
  Clock,
  Star,
  BadgeCheck,
  Settings,
  History,
  Tv,
  ShieldCheck,
  ExternalLink,
  X,
  Image,
} from 'lucide-react';
import { Link } from 'react-router-dom';

export type AdminTab =
  | 'overview'
  | 'users'
  | 'orders'
  | 'frame-requests'
  | 'payments'
  | 'plans'
  | 'netflix'
  | 'coupons'
  | 'queue'
  | 'reviews'
  | 'creators'
  | 'system'
  | 'audit-logs';

interface AdminSidebarProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  pendingPaymentsCount?: number;
  queueCount?: number;
  onCloseMobile?: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeTab,
  onSelectTab,
  pendingPaymentsCount = 0,
  queueCount = 0,
  onCloseMobile,
}) => {
  const menuItems = [
    {
      id: 'overview' as AdminTab,
      label: 'Tổng quan',
      icon: LayoutDashboard,
    },
    {
      id: 'users' as AdminTab,
      label: 'Người dùng',
      icon: Users,
    },
    {
      id: 'orders' as AdminTab,
      label: 'Đơn Locket thủ công',
      icon: PackageCheck,
    },
    {id:'frame-requests' as AdminTab,label:'Yêu cầu đổi khung',icon:Image},
    {
      id: 'payments' as AdminTab,
      label: 'Giao dịch',
      icon: CreditCard,
      badge: pendingPaymentsCount > 0 ? pendingPaymentsCount : undefined,
      badgeVariant: 'amber',
    },
    {
      id: 'netflix' as AdminTab,
      label: 'Netflix & Locket key',
      icon: Tv,
    },
    {
      id: 'plans' as AdminTab,
      label: 'Gói dịch vụ',
      icon: Tag,
    },
    {
      id: 'coupons' as AdminTab,
      label: 'Mã giảm giá',
      icon: Ticket,
    },
    {
      id: 'queue' as AdminTab,
      label: 'Hàng đợi',
      icon: Clock,
      badge: queueCount > 0 ? queueCount : undefined,
      badgeVariant: 'blue',
    },
    {
      id: 'reviews' as AdminTab,
      label: 'Đánh giá',
      icon: Star,
    },
    {
      id: 'creators' as AdminTab,
      label: 'TikToker / KOL',
      icon: BadgeCheck,
    },
    {
      id: 'system' as AdminTab,
      label: 'Hệ thống',
      icon: Settings,
    },
    {
      id: 'audit-logs' as AdminTab,
      label: 'Nhật ký thao tác',
      icon: History,
    },
  ];

  return (
    <aside className="admin-sidebar flex h-full min-h-0 w-full flex-col border-r border-zinc-800/80 bg-zinc-950 select-none">
      {/* Brand Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-zinc-800/80 px-4 py-5">
        <img
          src="/logo-locket.png"
          alt=""
          aria-hidden="true"
          className="h-11 w-11 shrink-0 object-contain drop-shadow-[0_5px_12px_rgba(244,114,182,0.32)]"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold tracking-tight text-white">Locket Gold</p>
          <p className="mt-1 text-[11px] text-zinc-500">Huy Dev <span className="text-amber-400">/ Admin</span></p>
        </div>
        {onCloseMobile && <button type="button" onClick={onCloseMobile} aria-label="Đóng menu"
          data-autofocus="true" className="admin-icon-button shrink-0"><X className="h-5 w-5" /></button>}
      </div>

      {/* Navigation Links */}
      <nav aria-label="Các mục quản trị" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1.5">
        <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          Phân Hệ Quản Lý
        </div>

        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                onSelectTab(item.id);
                if (onCloseMobile) onCloseMobile();
              }}
              className={`admin-nav-item flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-xs font-semibold transition-all ${
                isActive
                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30 shadow-sm'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <Icon className={`h-4 w-4 ${isActive ? 'text-amber-400' : 'text-zinc-400'}`} />
                <span>{item.label}</span>
              </div>

              {item.badge !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    item.badgeVariant === 'amber'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer / Quick Links */}
      <div className="shrink-0 p-3 border-t border-zinc-800/80 space-y-2">
        <Link
          to="/dashboard"
          onClick={onCloseMobile}
          className="flex w-full items-center justify-between rounded-xl bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 text-xs font-semibold text-zinc-300 hover:text-white transition-colors"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Về Dashboard User</span>
          </div>
          <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
        </Link>
      </div>
    </aside>
  );
};
