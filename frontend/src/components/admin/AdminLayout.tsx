import React, { useEffect, useRef, useState } from 'react';
import '../../styles/admin.css';
import { AdminSidebar, AdminTab } from './AdminSidebar';
import { ModalPortal } from '../common/ModalPortal';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../context/ThemeContext';
import { Menu, LogOut, User, RefreshCw, Sun, Moon } from 'lucide-react';

interface AdminLayoutProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  pendingPaymentsCount?: number;
  queueCount?: number;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  activeTab, onSelectTab, children, title, subtitle,
  pendingPaymentsCount = 0, queueCount = 0, onRefresh, isRefreshing = false,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [activeTab]);

  useEffect(() => {
    if (!mobileOpen || !window.matchMedia) return;
    const desktop = window.matchMedia('(min-width: 1280px)');
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    closeOnDesktop();
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [mobileOpen]);

  const sidebarProps = { activeTab, onSelectTab, pendingPaymentsCount, queueCount };
  const displayName = user?.display_name || user?.username || 'Quản trị viên';

  return (
    <div className="admin-shell admin-layout bg-zinc-950 text-zinc-100 antialiased font-sans">
      <a href="#admin-main" className="admin-skip-link">Đến nội dung chính</a>
      <div className="admin-desktop-sidebar"><AdminSidebar {...sidebarProps} /></div>
      <ModalPortal isOpen={mobileOpen} onClose={() => setMobileOpen(false)}
        ariaLabel="Điều hướng quản trị" overlayClassName="admin-shell admin-drawer-overlay"
        backdropClassName="bg-zinc-950/60 backdrop-blur-sm" className="admin-drawer">
        <AdminSidebar {...sidebarProps} onCloseMobile={() => setMobileOpen(false)} />
      </ModalPortal>
      <div className="admin-workspace">
        <header className="admin-topbar border-b border-zinc-800/80 bg-zinc-900/60 backdrop-blur-md">
          <div className="admin-heading">
            <button type="button" onClick={() => setMobileOpen(true)} className="admin-icon-button admin-menu-button"
              aria-label="Mở menu" aria-expanded={mobileOpen} aria-haspopup="dialog"><Menu className="h-5 w-5" /></button>
            <div className="min-w-0">
              <p className="admin-eyebrow text-amber-400">KHÔNG GIAN QUẢN TRỊ</p>
              <h1 className="admin-page-title text-white">{title}</h1>
              {subtitle && <p className="admin-page-description text-zinc-400">{subtitle}</p>}
            </div>
          </div>
          <div className="admin-header-tools">
            <div className="admin-profile">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400">
                {user?.avatar_url ? <img src={user.avatar_url} alt="" className="h-full w-full rounded-xl object-cover" /> : <User className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-zinc-200" title={displayName}>{displayName}</p>
                <p className="text-[10px] text-zinc-500">Quản trị viên</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={toggleTheme}
                title={theme === 'dark' ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'}
                aria-label={theme === 'dark' ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'}
                aria-pressed={theme === 'light'} className="admin-icon-button">
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              {onRefresh && <button type="button" onClick={onRefresh} disabled={isRefreshing}
                title="Làm mới dữ liệu" aria-label="Làm mới dữ liệu" className="admin-icon-button">
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-amber-400' : ''}`} />
              </button>}
              <button type="button" onClick={() => logout()} title="Đăng xuất" aria-label="Đăng xuất"
                className="admin-icon-button admin-logout-button"><LogOut className="h-4 w-4" /></button>
            </div>
          </div>
        </header>
        <main ref={mainRef} id="admin-main" tabIndex={-1} className="admin-main bg-zinc-950">
          <div className="admin-content">{children}</div>
        </main>
      </div>
    </div>
  );
};
