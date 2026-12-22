import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminLayout } from '../components/admin/AdminLayout';
import { OverlayProvider } from '../context/OverlayContext';
import { AdminSidebar, type AdminTab } from '../components/admin/AdminSidebar';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({
  user: { username: 'admin', display_name: 'Quản trị viên' }, logout: vi.fn(),
}) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }) }));
afterEach(cleanup);

function renderLayout(onSelectTab = vi.fn()) {
  return render(<MemoryRouter><OverlayProvider>
    <AdminLayout activeTab="overview" onSelectTab={onSelectTab}
      title="Bảng điều khiển tổng quan" onRefresh={vi.fn()}>
      <button type="button">Nội dung trang</button>
    </AdminLayout>
  </OverlayProvider></MemoryRouter>);
}

describe('Admin compact navigation', () => {
  it('groups every destination and keeps pending counts with the relevant action', () => {
    render(<MemoryRouter><AdminSidebar activeTab="payments" onSelectTab={vi.fn()}
      pendingPaymentsCount={7} queueCount={3} /></MemoryRouter>);
    const navigation = screen.getByRole('navigation', { name: 'Các mục quản trị' });
    const operations = within(navigation).getByRole('region', { name: 'Vận hành' });
    const catalog = within(navigation).getByRole('region', { name: 'Danh mục' });
    const system = within(navigation).getByRole('region', { name: 'Hệ thống' });
    expect(within(navigation).getAllByRole('button')).toHaveLength(14);
    expect(within(operations).getByRole('button', {name: 'Giới thiệu & thưởng'})).toBeInTheDocument();
    expect(within(operations).getByRole('button', { name: 'Giao dịch 7' })).toHaveAttribute('aria-current', 'page');
    expect(within(operations).getByRole('button', { name: 'Hàng đợi 3' })).toBeInTheDocument();
    expect(within(catalog).getByRole('button', { name: 'Netflix & Locket key' })).toBeInTheDocument();
    expect(within(system).getByRole('button', { name: 'Nhật ký thao tác' })).toBeInTheDocument();
  });

  it('moves focus to the content after a drawer navigation changes the page', async () => {
    function NavigableLayout() {
      const [tab, setTab] = React.useState<AdminTab>('overview');
      return <AdminLayout activeTab={tab} onSelectTab={setTab} title={tab}>
        <p>{tab} content</p>
      </AdminLayout>;
    }
    render(<MemoryRouter><OverlayProvider><NavigableLayout /></OverlayProvider></MemoryRouter>);
    const main = screen.getByRole('main');
    main.scrollTop = 300;
    fireEvent.click(screen.getByRole('button', { name: 'Mở menu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Điều hướng quản trị' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Người dùng' }));
    await waitFor(() => expect(main).toHaveFocus());
    expect(main.scrollTop).toBe(0);
    expect(screen.getByRole('heading', { name: 'users' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a labeled dialog and restores keyboard focus after Escape', async () => {
    renderLayout();
    const opener = screen.getByRole('button', { name: 'Mở menu' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Điều hướng quản trị' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('marks the current section and closes the drawer after selection', async () => {
    const select = vi.fn();
    renderLayout(select);
    fireEvent.click(screen.getByRole('button', { name: 'Mở menu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Điều hướng quản trị' });
    expect(within(dialog).getByRole('button', { name: 'Tổng quan' })).toHaveAttribute('aria-current', 'page');
    expect(within(dialog).getByRole('button', { name: 'Đơn Locket thủ công' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Netflix & Locket key' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Người dùng' }));
    expect(select).toHaveBeenCalledWith('users');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
