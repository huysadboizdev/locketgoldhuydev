import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminNetflix } from '../pages/admin/AdminNetflix';
import * as api from '../api/netflix';

vi.mock('../api/netflix');
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchAdminNetflixOrders).mockResolvedValue({ success: true, items: [], total: 0, limit: 30, offset: 0 });
});

const status = { enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false, pause_reason: null };
const counts = { pending: 2, sending: 0, sent: 3, failed: 0, unclear: 1, skipped: 0 };

it('shows delivery state and warns that an uncertain message must be checked', async () => {
  vi.mocked(api.fetchAdminNetflix).mockResolvedValue({ success: true, status, products: [], jobs: {}, notifications: {
    enabled: true, paid_enabled: true, delivered_enabled: true, configured: true, counts,
    recent: [{ id: 1, order_code: 'NF-UNCLEAR', event_type: 'paid', status: 'unclear', attempt_count: 1,
      telegram_message_id: null, last_error_code: 'read_timeout', updated_at: 1 }],
  } });
  render(<AdminNetflix />);
  const panel = await screen.findByRole('region', { name: 'Thông báo Telegram' });
  expect(within(panel).getByText('Đã gửi: 3')).toBeInTheDocument();
  expect(within(panel).getByText('Chờ gửi: 2')).toBeInTheDocument();
  expect(within(panel).getByText('NF-UNCLEAR')).toBeInTheDocument();
  expect(within(panel).getByText(/Kiểm tra tin nhắn trên bot trước khi gửi lại/)).toBeInTheDocument();
});

it('distinguishes a disabled bot from missing credentials', async () => {
  vi.mocked(api.fetchAdminNetflix).mockResolvedValue({ success: true, status, products: [], jobs: {}, notifications: {
    enabled: false, paid_enabled: true, delivered_enabled: true, configured: true, counts, recent: [],
  } });
  render(<AdminNetflix />);
  const panel = await screen.findByRole('region', { name: 'Thông báo Telegram' });
  expect(within(panel).getByText('Đang tắt')).toBeInTheDocument();
  expect(within(panel).queryByText('Chưa cấu hình bot')).not.toBeInTheDocument();
});
