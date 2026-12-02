import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminUsers } from '../pages/admin/AdminUsers';
import { OverlayProvider } from '../context/OverlayContext';
import * as api from '../api/adminEndpoints';
import { ApiError } from '../api/client';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));
vi.mock('../api/adminEndpoints', () => ({
  fetchAdminUsers: vi.fn(), fetchAdminUserDetail: vi.fn(), updateAdminUserStatus: vi.fn(),
  updateAdminUserRole: vi.fn(), adjustAdminUserWallet: vi.fn(),
}));
const buyer = { id: 2, username: 'buyer', display_name: 'Buyer', email: 'buyer@example.invalid', role: 'user', is_active: true, balance_coin: 0 };
beforeEach(() => {
  sessionStorage.clear(); vi.resetAllMocks();
  vi.mocked(api.fetchAdminUsers).mockResolvedValue({ success: true, items: [buyer], pagination: { total: 1, pages: 1, page: 1, limit: 10 } } as any);
  vi.mocked(api.fetchAdminUserDetail).mockResolvedValue({ success: true, user: buyer, wallet_transactions: [], activation_orders: [], payments: [], reviews: [] } as any);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });
const mount = () => render(<OverlayProvider><AdminUsers /></OverlayProvider>);
async function openAndFill() {
  fireEvent.click(await screen.findByTitle('Điều chỉnh số dư ví'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'One adjustment' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  await waitFor(() => expect(api.adjustAdminUserWallet).toHaveBeenCalledTimes(1));
  return dialog;
}

it('reuses the entire operation after a committed adjustment loses its response', async () => {
  const ledger = new Map<string, number>();
  let attempts = 0;
  vi.mocked(api.adjustAdminUserWallet).mockImplementation(async (_id, amount, _reason, key) => {
    ledger.set(key!, amount);
    if (++attempts === 1) throw new Error('Lost response');
    return { success: true, balance_coin: 10 };
  });
  mount();
  const dialog = await openAndFill();
  await within(dialog).findByText(/Lost response/);
  fireEvent.click(within(dialog).getByRole('button', { name: /Cập nhật số dư|Thử lại cùng thao tác/ }));
  await waitFor(() => expect(api.adjustAdminUserWallet).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.adjustAdminUserWallet).mock.calls[1]).toEqual(vi.mocked(api.adjustAdminUserWallet).mock.calls[0]);
  expect(ledger.size).toBe(1);
  expect([...ledger.values()].reduce((a, b) => a + b, 0)).toBe(10);
});

it('restores the unresolved operation after remount and locks its original payload', async () => {
  vi.mocked(api.adjustAdminUserWallet).mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue({ success: true, balance_coin: 10 });
  const first = mount();
  const dialog = await openAndFill();
  await within(dialog).findByText(/Lost response/);
  first.unmount();
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục thao tác ví' }));
  const restored = await screen.findByRole('dialog');
  expect(within(restored).getByRole('spinbutton')).toHaveValue(10);
  expect(within(restored).getByRole('spinbutton')).toBeDisabled();
  expect(within(restored).getByLabelText(/Lý do điều chỉnh/)).toHaveValue('One adjustment');
  expect(within(restored).getByLabelText(/Lý do điều chỉnh/)).toBeDisabled();
  fireEvent.click(within(restored).getByRole('button', { name: 'Thử lại cùng thao tác' }));
  await waitFor(() => expect(api.adjustAdminUserWallet).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.adjustAdminUserWallet).mock.calls[1]).toEqual(vi.mocked(api.adjustAdminUserWallet).mock.calls[0]);
});

it('does not send a request when it cannot persist the operation', async () => {
  mount();
  fireEvent.click(await screen.findByTitle('Điều chỉnh số dư ví'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Fixture' } });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Chưa gửi yêu cầu');
  expect(api.adjustAdminUserWallet).not.toHaveBeenCalled();
});

it('creates a new key only after the first operation is acknowledged', async () => {
  vi.mocked(api.adjustAdminUserWallet).mockResolvedValue({ success: true, balance_coin: 10 });
  mount();
  await openAndFill();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(sessionStorage.getItem('admin-wallet-operation:1')).toBeNull();
  fireEvent.click(screen.getByTitle('Điều chỉnh số dư ví'));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'One adjustment' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  await waitFor(() => expect(api.adjustAdminUserWallet).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.adjustAdminUserWallet).mock.calls[0][3]).not.toEqual(vi.mocked(api.adjustAdminUserWallet).mock.calls[1][3]);
});

it('unlocks a rejected operation after a definitive insufficient-balance response', async () => {
  vi.mocked(api.adjustAdminUserWallet).mockRejectedValue(new ApiError('Insufficient balance', 400, { error: 'insufficient_balance' }));
  mount();
  const dialog = await openAndFill();
  await within(dialog).findByText('Insufficient balance');
  expect(sessionStorage.getItem('admin-wallet-operation:1')).toBeNull();
  expect(within(dialog).getByRole('spinbutton')).toBeEnabled();
});

it('keeps a corrupt pending record and blocks a new adjustment', async () => {
  sessionStorage.setItem('admin-wallet-operation:1', '{broken');
  mount();
  fireEvent.click(await screen.findByTitle('Điều chỉnh số dư ví'));
  await screen.findByText(/Không đọc được thao tác ví chưa xác nhận/);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(api.adjustAdminUserWallet).not.toHaveBeenCalled();
  expect(sessionStorage.getItem('admin-wallet-operation:1')).toBe('{broken');
});

it('keeps the pending payload on close/reopen and blocks switching to another user', async () => {
  vi.mocked(api.fetchAdminUsers).mockResolvedValue({ success: true, items: [buyer, { ...buyer, id: 3, username: 'other' }], pagination: { total: 2, pages: 1, page: 1, limit: 10 } } as any);
  vi.mocked(api.adjustAdminUserWallet).mockRejectedValue(new Error('Lost response'));
  mount();
  const openers = await screen.findAllByTitle('Điều chỉnh số dư ví');
  fireEvent.click(openers[0]);
  let dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Keep original payload' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  await within(dialog).findByText('Lost response');
  const record = sessionStorage.getItem('admin-wallet-operation:1');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy bỏ' }));
  fireEvent.click(openers[1]);
  await screen.findByText(/Hãy tiếp tục thao tác ví chưa xác nhận/);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(openers[0]);
  dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('spinbutton')).toHaveValue(10);
  expect(within(dialog).getByRole('spinbutton')).toBeDisabled();
  expect(within(dialog).getByLabelText(/Lý do điều chỉnh/)).toHaveValue('Keep original payload');
  expect(sessionStorage.getItem('admin-wallet-operation:1')).toBe(record);
  expect(api.adjustAdminUserWallet).toHaveBeenCalledTimes(1);
});

it('rejects fractional amounts instead of silently truncating them', async () => {
  mount();
  fireEvent.click(await screen.findByTitle('Điều chỉnh số dư ví'));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '1.5' } });
  fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Fixture' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật số dư' }));
  expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  expect(api.adjustAdminUserWallet).not.toHaveBeenCalled();
});
