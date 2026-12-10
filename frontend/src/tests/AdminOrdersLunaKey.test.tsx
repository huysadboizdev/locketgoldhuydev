import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminOrders } from '../pages/admin/AdminOrders';
import { OverlayProvider } from '../context/OverlayContext';
import type { AdminActivationOrder } from '../types/admin';
import {
  fetchAdminOrders,
  startManualAdminOrder,
  completeManualAdminOrder,
  cancelManualAdminOrder,
  refundManualAdminOrder,
  reconcileAdminProviderJob,
  retryAdminProviderJob,
} from '../api/adminEndpoints';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminOrders: vi.fn(),
  startManualAdminOrder: vi.fn(),
  completeManualAdminOrder: vi.fn(),
  cancelManualAdminOrder: vi.fn(),
  refundManualAdminOrder: vi.fn(),
  retryAdminProviderJob: vi.fn(),
  reconcileAdminProviderJob: vi.fn(),
  fetchAdminProviderStatus: vi.fn().mockResolvedValue({ success: true, provider: { paused: false } }),
  resumeAdminProvider: vi.fn().mockResolvedValue({ success: true, provider: { paused: false } }),
}));

const mockedFetchOrders = vi.mocked(fetchAdminOrders);
const mockedRetry = vi.mocked(retryAdminProviderJob);
const mockedReconcile = vi.mocked(reconcileAdminProviderJob);

const lunakeyOrder: AdminActivationOrder = {
  id: 55,
  user_id: 1,
  plan_id: 10,
  plan_name_snapshot: 'Locket Gold 1 năm (LunaKey)',
  duration_days_snapshot: 365,
  price_vnd_snapshot: 50000,
  price_coin_snapshot: 50,
  payment_method: 'coin',
  platform: 'ios',
  locket_username: 'buyer',
  fulfillment_mode_snapshot: 'auto_activation',
  status: 'paid',
  created_at: 1700000000,
  updated_at: 1700000000,
  activation_provider_snapshot: 'lunakey',
  provider_category_snapshot: 'yearly',
  provider_uid: 'uid-1',
  provider_request_id: 'req-1',
  provider_job_status: 'awaiting_reconciliation',
  provider_job_attempts: 2,
};

const renderAdmin = () => render(
  <OverlayProvider>
    <AdminOrders />
  </OverlayProvider>,
);

const openDetail = async () => {
  const buttons = await screen.findAllByTitle('Xem chi tiết');
  fireEvent.click(buttons[0]);
  return screen.getByRole('dialog');
};

describe('AdminOrders LunaKey provider actions', () => {
  it('groups the table into six readable columns and translates order status in the row and detail', async () => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder,
      status: 'completed', user_username: 'customer.with.a.long.username', user_email: 'buyer@example.com',
    }], pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    expect(await screen.findByText('customer.with.a.long.username')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Đơn hàng / Khách hàng', 'Người nhận / Liên hệ', 'Gói dịch vụ', 'Thanh toán', 'Trạng thái / Ngày tạo', 'Thao tác',
    ]);
    const row = screen.getByText('customer.with.a.long.username').closest('tr')!;
    expect(within(row).getByText('Hoàn tất')).toHaveClass('admin-order-status');
    expect(within(row).queryByText('completed')).not.toBeInTheDocument();
    const dialog = await openDetail();
    expect(within(dialog).getByText('Hoàn tất')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('buyer@example.com');
  });

  it.each([
    ['paid', 'Chờ xử lý'], ['processing', 'Đang kích hoạt'], ['queued', 'Trong hàng đợi'],
    ['awaiting_payment', 'Chờ thanh toán'], ['failed', 'Thất bại'], ['cancelled', 'Đã hủy'], ['refunded', 'Đã hoàn tiền'],
  ])('uses a Vietnamese badge for %s', async (status, label) => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder, status }],
      pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    const row = (await screen.findByText('#55')).closest('tr')!;
    expect(within(row).getByText(label)).toHaveClass('admin-order-status');
  });

  it('keeps manual contacts and the start action available in the grouped row', async () => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder,
      activation_provider_snapshot: 'manual_locket', fulfillment_mode_snapshot: 'manual_contact',
      contact_zalo: '0912345678', contact_facebook: 'https://facebook.com/buyer',
    }], pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    const row = (await screen.findByText('#55')).closest('tr')!;
    expect(within(row).getByRole('link', { name: 'Zalo: 0912345678' })).toHaveAttribute('href', 'tel:0912345678');
    expect(within(row).getByRole('link', { name: 'Facebook' })).toHaveAttribute('href', 'https://facebook.com/buyer');
    fireEvent.click(within(row).getByTitle('Nhận xử lý đơn'));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhận xử lý' }));
    await waitFor(() => expect(startManualAdminOrder).toHaveBeenCalledWith(55, undefined));
  });

  it('keeps completion and cancellation available with the cancellation reason guard', async () => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder,
      fulfillment_mode_snapshot: 'manual_contact', status: 'processing',
    }], pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    fireEvent.click(await screen.findByTitle('Xác nhận hoàn tất'));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn tất' }));
    await waitFor(() => expect(completeManualAdminOrder).toHaveBeenCalledWith(55, undefined));
    fireEvent.click(await screen.findByTitle('Hủy đơn hàng'));
    expect(screen.getByRole('button', { name: 'Xác nhận hủy đơn' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Lý do hủy đơn/), { target: { value: 'Không liên hệ được khách' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy đơn' }));
    await waitFor(() => expect(cancelManualAdminOrder).toHaveBeenCalledWith(55, 'Không liên hệ được khách'));
  });

  it('requires an external transfer confirmation and reference for a QR refund', async () => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder, payment_method: 'qr' }],
      pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    fireEvent.click(await screen.findByTitle('Hoàn tiền đơn hàng'));
    fireEvent.change(screen.getByLabelText(/Lý do hoàn tiền/), { target: { value: 'Khách yêu cầu hoàn tiền' } });
    expect(screen.getByRole('button', { name: 'Xác nhận hoàn tiền' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByLabelText(/Mã tham chiếu ngân hàng/), { target: { value: 'FT12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn tiền' }));
    await waitFor(() => expect(refundManualAdminOrder).toHaveBeenCalledWith(55, 'Khách yêu cầu hoàn tiền', true, 'FT12345'));
  });

  it('filters Pro manual orders and shows their verified username without DNS promises', async () => {
    mockedFetchOrders.mockResolvedValue({ success: true, items: [{ ...lunakeyOrder,
      id: 99, activation_provider_snapshot: 'manual_locket_pro', fulfillment_mode_snapshot: 'manual_contact',
      locket_username: 'pro.buyer', status: 'paid', contact_zalo: '0912345678',
    }], pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    expect(await screen.findByText('@pro.buyer')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Dịch vụ' }), { target: { value: 'manual_locket_pro' } });
    await waitFor(() => expect(mockedFetchOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      service_type: 'locket', activation_provider: 'manual_locket_pro',
    })));
    const dialog = await openDetail();
    expect(dialog).toHaveTextContent('Locket Gold Pro 4 in 1');
    expect(dialog).not.toHaveTextContent('gửi DNS');
  });
  it('shows the verified Locket username alongside manual DNS contact details', async () => {
    mockedFetchOrders.mockResolvedValueOnce({ success: true, items: [{ ...lunakeyOrder,
      id: 99, activation_provider_snapshot: 'manual_locket', fulfillment_mode_snapshot: 'manual_contact',
      locket_username: 'photo.buyer', status: 'paid', contact_zalo: '0912345678',
    }], pagination: { total: 1, page: 1, limit: 10, pages: 1 } } as any);
    renderAdmin();
    expect(await screen.findByText('@photo.buyer')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Dịch vụ' }), { target: { value: 'manual_locket' } });
    await waitFor(() => expect(mockedFetchOrders).toHaveBeenLastCalledWith(expect.objectContaining({
      service_type: 'locket', activation_provider: 'manual_locket',
    })));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mockedFetchOrders.mockResolvedValue({
      success: true,
      items: [lunakeyOrder],
      pagination: { total: 1, page: 1, limit: 10, pages: 1 },
      total: 1,
      page: 1,
      limit: 10,
      pages: 1,
    });
  });

  it('shows the provider job panel for a LunaKey order', async () => {
    renderAdmin();
    const dialog = await openDetail();
    expect(dialog).toHaveTextContent('Nguồn LunaKey');
    expect(dialog).toHaveTextContent('awaiting_reconciliation');
    expect(dialog).toHaveTextContent('req-1');
  });

  it('surfaces a failed retry as an error instead of a fake success', async () => {
    mockedRetry.mockRejectedValue(new Error('job_in_flight'));
    renderAdmin();
    const dialog = await openDetail();

    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));

    await waitFor(() => expect(mockedRetry).toHaveBeenCalledWith(55));
    expect(await screen.findByText('job_in_flight')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Nguồn LunaKey');
  });

  it('blocks a reconcile with a short note before calling the API', async () => {
    renderAdmin();
    await openDetail();

    fireEvent.change(screen.getByPlaceholderText(/Ghi chú đối soát/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận' }));

    expect(await screen.findByText(/tối thiểu 5 ký tự/)).toBeInTheDocument();
    expect(mockedReconcile).not.toHaveBeenCalled();
  });
});
