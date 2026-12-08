import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminUsers } from '../pages/admin/AdminUsers';
import { AdminBankPayments as AdminPayments } from '../pages/admin/AdminBankPayments';
import { AdminOverview } from '../pages/admin/AdminOverview';
import { AdminCreators } from '../pages/admin/AdminCreators';
import { AdminOrders } from '../pages/admin/AdminOrders';
import { OverlayProvider } from '../context/OverlayContext';
import { refreshAdminScreen } from '../hooks/useAdminRefresh';
import * as api from '../api/adminEndpoints';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminUsers: vi.fn(), fetchAdminUserDetail: vi.fn(), updateAdminUserStatus: vi.fn(),
  updateAdminUserRole: vi.fn(), adjustAdminUserWallet: vi.fn(),
  fetchAdminPayments: vi.fn(), manuallyConfirmAdminPayment: vi.fn(), rejectAdminPayment: vi.fn(),
  fetchAdminOverview: vi.fn(), fetchAdminCreators: vi.fn(), createAdminCreator: vi.fn(),
  updateAdminCreator: vi.fn(), deleteAdminCreator: vi.fn(),
  fetchAdminOrders: vi.fn(), fetchAdminProviderStatus: vi.fn(), retryAdminProviderJob: vi.fn(),
  reconcileAdminProviderJob: vi.fn(), startManualAdminOrder: vi.fn(), completeManualAdminOrder: vi.fn(),
  cancelManualAdminOrder: vi.fn(), refundManualAdminOrder: vi.fn(), resumeAdminProvider: vi.fn(),
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));

function deferred() {
  let resolve!: (value: any) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<any>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const users = (name: string, pages = 1) => ({ success: true,
  items: [{ id: 2, username: name, display_name: name, email: `${name}@example.invalid`, role: 'admin', is_active: true }],
  pagination: { total: pages * 10, pages, page: 1, limit: 10 },
});
beforeEach(() => { vi.resetAllMocks(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it.each(['success', 'error'] as const)('ignores old user-filter %s after the admin result', async outcome => {
  const old = deferred();
  vi.mocked(api.fetchAdminUsers).mockResolvedValueOnce(users('INITIAL') as any)
    .mockImplementationOnce(() => old.promise).mockResolvedValueOnce(users('NEW_ADMIN_RESULT') as any);
  await act(async () => { render(<OverlayProvider><AdminUsers /></OverlayProvider>); });
  const role = screen.getAllByRole('combobox')[0];
  fireEvent.change(role, { target: { value: 'user' } });
  await act(async () => { fireEvent.change(role, { target: { value: 'admin' } }); });
  expect(screen.getByText('NEW_ADMIN_RESULT')).toBeInTheDocument();
  await act(async () => {
    if (outcome === 'success') old.resolve(users('OLD_USER_RESULT', 99));
    else old.reject(new Error('OLD_USER_ERROR'));
  });
  expect(role).toHaveValue('admin');
  expect(screen.getByText('NEW_ADMIN_RESULT')).toBeInTheDocument();
  expect(screen.queryByText('OLD_USER_RESULT')).not.toBeInTheDocument();
  expect(screen.queryByText('OLD_USER_ERROR')).not.toBeInTheDocument();
});

it('does not let an old request finish the current loading state', async () => {
  const old = deferred();
  const current = deferred();
  vi.mocked(api.fetchAdminUsers).mockResolvedValueOnce(users('INITIAL') as any)
    .mockImplementationOnce(() => old.promise).mockImplementationOnce(() => current.promise);
  await act(async () => { render(<OverlayProvider><AdminUsers /></OverlayProvider>); });
  const role = screen.getAllByRole('combobox')[0];
  fireEvent.change(role, { target: { value: 'user' } });
  fireEvent.change(role, { target: { value: 'admin' } });
  await act(async () => { old.resolve(users('OLD_USER_RESULT')); });
  expect(screen.getByTitle('Tải lại')).toBeDisabled();
  await act(async () => { current.resolve(users('NEW_ADMIN_RESULT')); });
  expect(screen.getByTitle('Tải lại')).toBeEnabled();
});

it('keeps foreground payment refresh ownership when polling is due', async () => {
  vi.useFakeTimers();
  const current = deferred();
  const response = { success: true, items: [], pagination: { total: 0, pages: 1, page: 1, limit: 10 } };
  vi.mocked(api.fetchAdminPayments).mockResolvedValueOnce(response as any)
    .mockImplementationOnce(() => current.promise).mockResolvedValue(response as any);
  await act(async () => { render(<OverlayProvider><AdminPayments /></OverlayProvider>); });
  let refresh!: Promise<void>;
  await act(async () => { refresh = refreshAdminScreen(); });
  await act(async () => { vi.advanceTimersByTime(8_000); });
  expect(api.fetchAdminPayments).toHaveBeenCalledTimes(2);
  expect(screen.getByTitle('Tải lại')).toBeDisabled();
  await act(async () => { current.resolve(response); await refresh; });
  expect(screen.getByTitle('Tải lại')).toBeEnabled();
});

it('lets a foreground refresh replace an older payment poll', async () => {
  vi.useFakeTimers();
  const poll = deferred();
  const current = deferred();
  const response = { success: true, items: [], pagination: { total: 0, pages: 1, page: 1, limit: 10 } };
  vi.mocked(api.fetchAdminPayments).mockResolvedValueOnce(response as any)
    .mockImplementationOnce(() => poll.promise).mockImplementationOnce(() => current.promise);
  await act(async () => { render(<OverlayProvider><AdminPayments /></OverlayProvider>); });
  await act(async () => { vi.advanceTimersByTime(8_000); });
  let refresh!: Promise<void>;
  await act(async () => { refresh = refreshAdminScreen(); });
  await act(async () => { poll.resolve({ ...response, pagination: { ...response.pagination, total: 999, pages: 100 } }); });
  expect(screen.getByTitle('Tải lại')).toBeDisabled();
  await act(async () => { current.resolve(response); await refresh; });
  expect(screen.getByTitle('Tải lại')).toBeEnabled();
  expect(screen.queryByText(/999/)).not.toBeInTheDocument();
});

it('resets a page-two filter to page one and ignores the pending page-two result', async () => {
  const old = deferred();
  vi.mocked(api.fetchAdminUsers).mockResolvedValueOnce(users('INITIAL', 3) as any)
    .mockImplementationOnce(() => old.promise).mockResolvedValueOnce(users('FILTERED_PAGE_ONE') as any);
  await act(async () => { render(<OverlayProvider><AdminUsers /></OverlayProvider>); });
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  await act(async () => { fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'admin' } }); });
  expect(api.fetchAdminUsers).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'admin', page: 1 }));
  await act(async () => { old.resolve(users('OLD_PAGE_TWO', 99)); });
  expect(screen.getByText('FILTERED_PAGE_ONE')).toBeInTheDocument();
  expect(screen.queryByText('OLD_PAGE_TWO')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
});

it('keeps Overview data from the selected range after an old range finishes', async () => {
  const old = deferred();
  vi.mocked(api.fetchAdminOverview).mockImplementationOnce(() => old.promise)
    .mockResolvedValueOnce({ success: true, cards: { active_users: 2718 } } as any);
  await act(async () => { render(<AdminOverview onNavigateTab={vi.fn()} />); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '7 Ngày' })); });
  expect(api.fetchAdminOverview).toHaveBeenLastCalledWith('7d');
  await act(async () => { old.resolve({ success: true, cards: { active_users: 3141 } }); });
  expect(screen.getByText('2.718')).toBeInTheDocument();
  expect(screen.queryByText('3.141')).not.toBeInTheDocument();
});

it('keeps the latest applied Creators search when an old search fails', async () => {
  const old = deferred();
  vi.mocked(api.fetchAdminCreators).mockResolvedValueOnce({ items: [] } as any)
    .mockImplementationOnce(() => old.promise).mockResolvedValueOnce({ items: [] } as any);
  await act(async () => { render(<OverlayProvider><AdminCreators /></OverlayProvider>); });
  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'first' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
  fireEvent.change(search, { target: { value: 'second' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' })); });
  expect(api.fetchAdminCreators).toHaveBeenLastCalledWith({ q: 'second', page: 1, limit: 10 });
  await act(async () => { old.reject(new Error('OLD_CREATOR_ERROR')); });
  expect(search).toHaveValue('second');
  expect(screen.queryByText('OLD_CREATOR_ERROR')).not.toBeInTheDocument();
});

it.each(['retry', 'reconcile'])('forces a fresh order list after provider %s while an older poll is pending', async action => {
  vi.useFakeTimers();
  const poll = deferred();
  const order = { id: 1, user_id: 2, user_username: 'buyer', user_email: 'buyer@example.invalid',
    plan_name_snapshot: 'INITIAL_ORDER', duration_days_snapshot: 30, price_vnd_snapshot: 10000,
    price_coin_snapshot: 10, payment_method: 'coin', platform: 'ios', fulfillment_mode_snapshot: 'auto_activation',
    activation_provider_snapshot: 'lunakey', status: 'processing', created_at: 1 };
  const response = { success: true, items: [order], pagination: { total: 1, page: 1, pages: 1, limit: 10 } };
  vi.mocked(api.fetchAdminProviderStatus).mockResolvedValue({ success: true, provider: { paused: false } } as any);
  vi.mocked(api.fetchAdminOrders).mockResolvedValueOnce(response as any)
    .mockImplementationOnce(() => poll.promise)
    .mockResolvedValueOnce({ ...response, items: [{ ...order, plan_name_snapshot: 'UPDATED_ORDER' }] } as any);
  vi.mocked(api.retryAdminProviderJob).mockResolvedValue({ success: true } as any);
  vi.mocked(api.reconcileAdminProviderJob).mockResolvedValue({ success: true } as any);
  await act(async () => { render(<OverlayProvider><AdminOrders /></OverlayProvider>); });
  fireEvent.click(screen.getByTitle('Xem chi tiết'));
  await act(async () => { vi.advanceTimersByTime(8_000); });
  expect(api.fetchAdminOrders).toHaveBeenCalledTimes(2);
  if (action === 'retry') {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Thử lại (cùng request_id)' })); });
  } else {
    fireEvent.change(screen.getByPlaceholderText('Ghi chú đối soát (tối thiểu 5 ký tự)'), { target: { value: 'Provider confirmed' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận', exact: true })); });
  }
  expect(api.fetchAdminOrders).toHaveBeenCalledTimes(3);
  await act(async () => { poll.resolve(response); });
  fireEvent.click(screen.getAllByRole('button', { name: 'Đóng', exact: true })[0]);
  expect(screen.getByText('UPDATED_ORDER')).toBeInTheDocument();
  expect(screen.queryByText('INITIAL_ORDER')).not.toBeInTheDocument();
});
