import React, { useEffect, useRef, useState } from 'react';
import '../../styles/admin.css';
import '../../styles/admin-shell.css';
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
  const previousTab = useRef(activeTab);
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    // Wait for the drawer to restore its opener before moving into the new page.
    const frame = requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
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
    <div className="admin-shell admin-layout antialiased">
      <a href="#admin-main" className="admin-skip-link">Đến nội dung chính</a>
      <div className="admin-desktop-sidebar"><AdminSidebar {...sidebarProps} /></div>
      <ModalPortal isOpen={mobileOpen} onClose={() => setMobileOpen(false)}
        ariaLabel="Điều hướng quản trị" overlayClassName="admin-shell admin-drawer-overlay"
        backdropClassName="bg-zinc-950/60 backdrop-blur-sm" className="admin-drawer">
        <AdminSidebar {...sidebarProps} onCloseMobile={() => setMobileOpen(false)} />
      </ModalPortal>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <div className="admin-heading">
            <button type="button" onClick={() => setMobileOpen(true)} className="admin-icon-button admin-menu-button"
              aria-label="Mở menu" aria-expanded={mobileOpen} aria-haspopup="dialog"><Menu className="h-5 w-5" /></button>
            <div className="admin-heading-copy">
              <p className="admin-eyebrow">Quản trị / Locket Gold</p>
              <h1 className="admin-page-title" title={title}>{title}</h1>
              {subtitle && <p className="admin-page-description">{subtitle}</p>}
            </div>
          </div>
          <div className="admin-header-tools">
            <div className="admin-profile">
              <div className="admin-profile-avatar">
                {user?.avatar_url ? <img src={user.avatar_url} alt="" /> : <User className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <p className="admin-profile-name" title={displayName}>{displayName}</p>
                <p className="admin-profile-role">Quản trị viên</p>
              </div>
            </div>
            <div className="admin-header-actions">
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
        <main ref={mainRef} id="admin-main" tabIndex={-1} className="admin-main">
          <div className="admin-content">{children}</div>
        </main>
      </div>
    </div>
  );
};
