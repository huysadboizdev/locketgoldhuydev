import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminCoupons } from '../pages/admin/AdminCoupons';
import { OverlayProvider } from '../context/OverlayContext';
import * as api from '../api/adminEndpoints';
import { fromLocalDateTime, toLocalDateTime } from '../utils/localDateTime';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminCoupons: vi.fn(), fetchAdminPlans: vi.fn(), createAdminCoupon: vi.fn(),
  updateAdminCoupon: vi.fn(), toggleAdminCoupon: vi.fn(), deleteAdminCoupon: vi.fn(), fetchAdminCouponStats: vi.fn(),
}));
const coupon = { id: 1, code: 'SCHEDULE', name: 'Schedule fixture', discount_type: 'percent', discount_value: 10,
  min_order_vnd: 1000, is_active: true, starts_at: 1795773637, ends_at: 1795856489 };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.fetchAdminCoupons).mockResolvedValue({ success: true, items: [coupon], pagination: { pages: 1, total: 1 } } as any);
  vi.mocked(api.fetchAdminPlans).mockResolvedValue({ success: true, plans: [] } as any);
  vi.mocked(api.updateAdminCoupon).mockResolvedValue({ success: true } as any);
});
afterEach(cleanup);
function local(epoch: number) {
  const date = new Date(epoch * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
async function edit() {
  render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  fireEvent.click(await screen.findByTitle('Chỉnh sửa'));
  return within(screen.getByRole('dialog'));
}
it('displays device time and preserves both exact epochs including seconds when untouched', async () => {
  const dialog = await edit();
  expect(dialog.getByLabelText(/Thời gian bắt đầu/)).toHaveValue(local(coupon.starts_at));
  expect(dialog.getByLabelText(/Thời gian kết thúc/)).toHaveValue(local(coupon.ends_at));
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(api.updateAdminCoupon).toHaveBeenCalledWith(1, expect.objectContaining({
    starts_at: coupon.starts_at, ends_at: coupon.ends_at,
  })));
});
it('saves an edited local start and clears an end schedule', async () => {
  const dialog = await edit();
  fireEvent.change(dialog.getByLabelText(/Thời gian bắt đầu/), { target: { value: '2027-01-01T00:30' } });
  fireEvent.change(dialog.getByLabelText(/Thời gian kết thúc/), { target: { value: '' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(api.updateAdminCoupon).toHaveBeenCalledWith(1, expect.objectContaining({
    starts_at: new Date('2027-01-01T00:30').getTime() / 1000, ends_at: null,
  })));
});
it('opens and preserves epoch zero', async () => {
  vi.mocked(api.fetchAdminCoupons).mockResolvedValue({ success: true, items: [{ ...coupon, starts_at: 0, ends_at: null }] } as any);
  const dialog = await edit();
  expect(dialog.getByLabelText(/Thời gian bắt đầu/)).toHaveValue(local(0));
  expect(dialog.getByLabelText(/Thời gian kết thúc/)).toHaveValue('');
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(api.updateAdminCoupon).toHaveBeenCalledWith(1, expect.objectContaining({ starts_at: 0, ends_at: null })));
});
it('makes the existing coupon code read-only instead of pretending it can be renamed', async () => {
  const dialog = await edit();
  expect(dialog.getByLabelText(/Mã giảm giá \(Code\)/)).toHaveAttribute('readonly');
  expect(dialog.getByText(/Muốn dùng mã khác, hãy tạo mã mới/)).toBeInTheDocument();
});
it('creates a coupon using device time and no original schedule snapshot', async () => {
  vi.mocked(api.createAdminCoupon).mockResolvedValue({ success: true } as any);
  render(<OverlayProvider><AdminCoupons /></OverlayProvider>);
  fireEvent.click(await screen.findByText('Thêm mã mới'));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText(/Mã giảm giá \(Code\)/), { target: { value: 'NEW' } });
  fireEvent.change(dialog.getByLabelText(/Tên chương trình/), { target: { value: 'New coupon' } });
  fireEvent.change(dialog.getByLabelText(/Thời gian bắt đầu/), { target: { value: '2027-01-01T00:30' } });
  fireEvent.click(dialog.getByLabelText('Hiện mã ngay tại gói được chọn'));
  fireEvent.click(dialog.getByRole('button', { name: 'Tạo mã ngay' }));
  await waitFor(() => expect(api.createAdminCoupon).toHaveBeenCalledWith(expect.objectContaining({
    starts_at: new Date('2027-01-01T00:30').getTime() / 1000, ends_at: null,
  })));
});
it('rejects nonexistent DST local time rather than silently shifting it', async () => {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone !== 'America/New_York') return;
  const dialog = await edit();
  fireEvent.change(dialog.getByLabelText(/Thời gian bắt đầu/), { target: { value: '2027-03-14T02:30' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thay đổi' }));
  expect(await dialog.findByText(/Thời gian không hợp lệ/)).toBeInTheDocument();
  expect(api.updateAdminCoupon).not.toHaveBeenCalled();
});
it('handles null schedules and preserves the original seconds during a helper round trip', () => {
  expect(toLocalDateTime(null)).toBe('');
  expect(toLocalDateTime(undefined)).toBe('');
  expect(fromLocalDateTime('', coupon.starts_at, local(coupon.starts_at))).toBeNull();
  for (const epoch of [0, coupon.starts_at, coupon.ends_at, 1798765199]) {
    expect(toLocalDateTime(epoch)).toBe(local(epoch));
    expect(fromLocalDateTime(toLocalDateTime(epoch), epoch, toLocalDateTime(epoch))).toBe(epoch);
  }
});
it.each(['invalid', '2026-02-30T10:00', '2026-13-01T10:00', '2026-11-27T10:00Z'])(
  'rejects invalid or nonlocal input %s', value => {
    expect(() => fromLocalDateTime(value, null, '')).toThrow('Thời gian không hợp lệ');
  },
);
