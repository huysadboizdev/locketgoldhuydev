import React, { useId } from 'react';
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
  Gift,
} from 'lucide-react';
import { Link } from 'react-router-dom';

export type AdminTab =
  | 'overview'
  | 'users'
  | 'referrals'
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
  const navigationId = useId();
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
    {id:'referrals' as AdminTab,label:'Giới thiệu & thưởng',icon:Gift},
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

  const groups: { id: string; label: string; tabs: AdminTab[] }[] = [
    { id: 'operations', label: 'Vận hành', tabs: ['overview', 'users', 'orders', 'frame-requests', 'referrals', 'payments', 'queue'] },
    { id: 'catalog', label: 'Danh mục', tabs: ['netflix', 'plans', 'coupons', 'reviews', 'creators'] },
    { id: 'system', label: 'Hệ thống', tabs: ['system', 'audit-logs'] },
  ];

  return (
    <aside className="admin-sidebar">
      {/* Brand Header */}
      <div className="admin-brand">
        <img
          src="/logo-locket.png"
          alt=""
          aria-hidden="true"
          className="admin-brand-logo"
        />
        <div className="min-w-0 flex-1">
          <p className="admin-brand-name">Locket Gold</p>
          <p className="admin-brand-description">Huy Dev <span>/ Admin</span></p>
        </div>
        {onCloseMobile && <button type="button" onClick={onCloseMobile} aria-label="Đóng menu"
          data-autofocus="true" className="admin-icon-button shrink-0"><X className="h-5 w-5" /></button>}
      </div>

      {/* Navigation Links */}
      <nav aria-label="Các mục quản trị" className="admin-navigation">
        {groups.map(group => (
          <section key={group.id} className="admin-nav-group" aria-labelledby={`${navigationId}-${group.id}`}>
            <h2 id={`${navigationId}-${group.id}`} className="admin-nav-group-title">{group.label}</h2>
            <ul className="admin-nav-list">
              {menuItems.filter(item => group.tabs.includes(item.id)).map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;

                return (
                  <li key={item.id}>
                    <button type="button" className="admin-nav-item"
                      aria-label={`${item.label}${item.badge !== undefined ? ` ${item.badge}` : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        onSelectTab(item.id);
                        onCloseMobile?.();
                      }}>
                      <span className="admin-nav-label">
                        <Icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className={`admin-nav-badge admin-nav-badge-${item.badgeVariant}`}>{item.badge}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>

      {/* Footer / Quick Links */}
      <div className="admin-sidebar-footer">
        <Link
          to="/dashboard"
          onClick={onCloseMobile}
          className="admin-dashboard-link"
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
