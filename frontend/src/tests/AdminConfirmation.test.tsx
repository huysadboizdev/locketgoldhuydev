import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminUsers } from '../pages/admin/AdminUsers';
import { OverlayProvider } from '../context/OverlayContext';
import * as api from '../api/adminEndpoints';
import { ConfirmDialog } from '../components/admin/ConfirmDialog';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminUsers: vi.fn(), fetchAdminUserDetail: vi.fn(), updateAdminUserStatus: vi.fn(),
  updateAdminUserRole: vi.fn(), adjustAdminUserWallet: vi.fn(),
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));
afterEach(cleanup);

it('shows a failed role change inside the confirmation dialog', async () => {
  vi.mocked(api.fetchAdminUsers).mockResolvedValue({
    success: true, items: [{ id: 2, username: 'buyer', display_name: 'Buyer', email: 'buyer@example.invalid', role: 'user', is_active: true }],
    pagination: { total: 1, pages: 1, page: 1, limit: 10 },
  } as Awaited<ReturnType<typeof api.fetchAdminUsers>>);
  vi.mocked(api.updateAdminUserRole).mockRejectedValue(new Error('Server cannot update this account'));
  render(<OverlayProvider><AdminUsers /></OverlayProvider>);
  fireEvent.click(await screen.findByTitle('Bấm để đổi quyền'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận đổi quyền' }));
  await waitFor(() => expect(api.updateAdminUserRole).toHaveBeenCalled());
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server cannot update this account');
});

it('keeps a confirmation open while the request is still running', () => {
  const close = vi.fn();
  render(<OverlayProvider><ConfirmDialog isOpen onClose={close} onConfirm={vi.fn()}
    title="Confirm operation" message="Request in progress" isLoading /></OverlayProvider>);
  expect(screen.getByRole('button', { name: 'Đóng', exact: true })).toBeDisabled();
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Đóng', exact: true }));
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('disables every way to close the wallet form while its adjustment is pending', async () => {
  vi.mocked(api.fetchAdminUsers).mockResolvedValue({ success: true,
    items: [{ id: 2, username: 'buyer', email: 'buyer@example.invalid', role: 'user', is_active: true }],
    pagination: { total: 1, pages: 1, page: 1, limit: 10 },
  } as Awaited<ReturnType<typeof api.fetchAdminUsers>>);
  let finish!: (value: any) => void;
  vi.mocked(api.adjustAdminUserWallet).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<OverlayProvider><AdminUsers /></OverlayProvider>);
  fireEvent.click(await screen.findByTitle('Điều chỉnh số dư ví'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Adjustment fixture' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  await waitFor(() => expect(api.adjustAdminUserWallet).toHaveBeenCalled());
  expect(within(dialog).getByRole('button', { name: 'Hủy bỏ' })).toBeDisabled();
  expect(within(dialog).getByRole('button', { name: 'Đóng', exact: true })).toBeDisabled();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await act(async () => { finish({ success: true, balance_coin: 10 }); });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
