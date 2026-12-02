import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminCoupons } from '../pages/admin/AdminCoupons';
import { OverlayProvider } from '../context/OverlayContext';
import * as api from '../api/adminEndpoints';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminCoupons: vi.fn(), fetchAdminPlans: vi.fn(), createAdminCoupon: vi.fn(),
  updateAdminCoupon: vi.fn(), toggleAdminCoupon: vi.fn(), deleteAdminCoupon: vi.fn(), fetchAdminCouponStats: vi.fn(),
}));
const coupons = [1, 2].map(id => ({ id, code: `CODE${id}`, name: `Coupon ${id}`, discount_type: 'percent',
  discount_value: 10, min_order_vnd: 1000, is_active: true }));
const stats = { redeemed_count: 7, recent_redemptions: [] };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchAdminCoupons).mockResolvedValue({ success: true, items: coupons, pagination: { pages: 1, total: 2 } } as any);
  vi.mocked(api.fetchAdminPlans).mockResolvedValue({ success: true, plans: [] } as any);
});
afterEach(cleanup);
async function open(index = 0) {
  fireEvent.click((await screen.findAllByTitle('Thống kê chi tiết'))[index]);
  return within(screen.getByRole('dialog'));
}
it.each(['503 service unavailable', 'Request timed out'])('shows %s inside the dialog and retries the selected coupon', async message => {
  vi.mocked(api.fetchAdminCouponStats).mockRejectedValueOnce(new Error(message)).mockResolvedValueOnce({ success: true, stats } as any);
  render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  const dialog = await open();
  expect(await dialog.findByRole('alert')).toHaveTextContent(message);
  expect(dialog.queryByText(/Không có dữ liệu/)).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Thử tải lại' }));
  expect(await dialog.findByText('7')).toBeInTheDocument();
  expect(api.fetchAdminCouponStats).toHaveBeenNthCalledWith(2, 1);
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
});
it('shows the empty state only after a successful empty response', async () => {
  let resolve!: (value: any) => void;
  vi.mocked(api.fetchAdminCouponStats).mockImplementation(() => new Promise(r => { resolve = r; }));
  render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  const dialog = await open();
  expect(dialog.getByText(/Đang tải số liệu/)).toBeInTheDocument();
  expect(dialog.queryByText(/Không có dữ liệu/)).not.toBeInTheDocument();
  await act(async () => resolve({ success: true, stats: null }));
  expect(dialog.getByText(/Không có dữ liệu/)).toBeInTheDocument();
});
it.each(['resolve', 'reject'])('ignores a stale %s after closing A and opening B', async outcome => {
  let resolveA!: (value: any) => void;
  let rejectA!: (error: Error) => void;
  let resolveB!: (value: any) => void;
  vi.mocked(api.fetchAdminCouponStats)
    .mockImplementationOnce(() => new Promise((resolve, reject) => { resolveA = resolve; rejectA = reject; }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveB = resolve; }));
  render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  const dialogA = await open();
  fireEvent.click(dialogA.getAllByRole('button', { name: 'Đóng', exact: true })[0]);
  const dialogB = await open(1);
  await act(async () => {
    if (outcome === 'resolve') resolveA({ success: true, stats });
    else rejectA(new Error('OLD ERROR'));
  });
  expect(dialogB.getByText(/Đang tải số liệu/)).toBeInTheDocument();
  expect(screen.queryByText('OLD ERROR')).not.toBeInTheDocument();
  expect(dialogB.queryByText('7')).not.toBeInTheDocument();
  await act(async () => resolveB({ success: true, stats: { ...stats, redeemed_count: 11 } }));
  expect(dialogB.getByText('11')).toBeInTheDocument();
});
it('ignores a pending failure after unmount', async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(api.fetchAdminCouponStats).mockImplementationOnce(() => new Promise((_, r) => { reject = r; }));
  const page = render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  await open();
  page.unmount();
  await act(async () => reject(new Error('Late error')));
  expect(screen.queryByText('Late error')).not.toBeInTheDocument();
});
