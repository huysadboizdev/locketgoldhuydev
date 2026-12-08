import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminLayout } from '../components/admin/AdminLayout';
import { OverlayProvider } from '../context/OverlayContext';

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
