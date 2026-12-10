import React from 'react';
import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {AdminStatusBadge} from '../components/admin/AdminStatusBadge';

afterEach(cleanup);

it.each([
  ['activation','awaiting_payment','Chờ thanh toán','neutral'],
  ['activation','paid','Chờ xử lý','warning'],
  ['activation','awaiting_queue','Chờ xếp hàng','warning'],
  ['activation','queued','Trong hàng đợi','warning'],
  ['activation','processing','Đang kích hoạt','info'],
  ['activation','completed','Hoàn tất','success'],
  ['activation','failed','Thất bại','danger'],
  ['activation','cancelled','Đã hủy','neutral'],
  ['activation','refunded','Đã hoàn tiền','neutral'],
  ['payment','pending','Chờ thanh toán','warning'],
  ['payment','paid','Đã thanh toán','success'],
  ['payment','expired','Hết hạn','neutral'],
  ['payment','underpaid','Thanh toán thiếu','warning'],
  ['payment','review_needed','Cần kiểm tra','warning'],
  ['payment','cancelled','Đã hủy','neutral'],
  ['queue','waiting','Đang chờ','warning'],
  ['queue','queued','Trong hàng đợi','warning'],
  ['queue','processing','Đang xử lý','info'],
  ['queue','completed','Đã xử lý','success'],
  ['queue','error','Có lỗi','danger'],
  ['key','awaiting_payment','Chờ thanh toán','warning'],
  ['key','awaiting_reconciliation','Cần đối soát','warning'],
  ['key','queued','Đang xếp hàng','warning'],
  ['key','processing','Đang lấy key','info'],
  ['key','completed','Đã giao key','success'],
  ['key','failed','Giao key thất bại','danger'],
  ['key','refund_pending','Chờ hoàn tiền','warning'],
  ['key','refunded','Đã hoàn tiền','neutral'],
  ['key','cancelled','Đã hủy','neutral'],
] as const)('translates %s / %s into a semantic Vietnamese badge', (kind,status,label,tone) => {
  render(<AdminStatusBadge status={status} kind={kind} />);
  const badge = screen.getByText(label);
  expect(badge).toHaveClass('admin-status-badge');
  expect(badge).toHaveAttribute('data-tone',tone);
  expect(badge).toHaveAttribute('title',status);
});

it('defaults to activation and keeps additional styling hooks', () => {
  render(<AdminStatusBadge status="paid" className="order-summary-status" />);
  expect(screen.getByText('Chờ xử lý')).toHaveClass('admin-status-badge','order-summary-status');
});

it.each(['provider_new_state', 'constructor', '__proto__'])('makes unrecognized status %s explicit while retaining its code for inspection', (status) => {
  render(<AdminStatusBadge status={status} kind="key" />);
  expect(screen.getByText('Chưa xác định')).toHaveAttribute('title',status);
  expect(screen.getByText('Chưa xác định')).toHaveAttribute('data-tone','neutral');
});
