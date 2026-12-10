import React from 'react';
import './admin-status-badge.css';

type StatusKind = 'activation' | 'payment' | 'queue' | 'key';
type StatusTone = 'neutral' | 'warning' | 'info' | 'success' | 'danger';
type StatusLabel = readonly [label: string, tone: StatusTone];

const common: Record<string, StatusLabel> = {
  cancelled: ['Đã hủy', 'neutral'],
  refunded: ['Đã hoàn tiền', 'neutral'],
  refund_pending: ['Chờ hoàn tiền', 'warning'],
  failed: ['Thất bại', 'danger'],
};

const labels: Record<StatusKind, Record<string, StatusLabel>> = {
  activation: {
    ...common,
    awaiting_payment: ['Chờ thanh toán', 'neutral'],
    paid: ['Chờ xử lý', 'warning'],
    awaiting_queue: ['Chờ xếp hàng', 'warning'],
    queued: ['Trong hàng đợi', 'warning'],
    processing: ['Đang kích hoạt', 'info'],
    completed: ['Hoàn tất', 'success'],
  },
  payment: {
    ...common,
    pending: ['Chờ thanh toán', 'warning'],
    paid: ['Đã thanh toán', 'success'],
    expired: ['Hết hạn', 'neutral'],
    underpaid: ['Thanh toán thiếu', 'warning'],
    review_needed: ['Cần kiểm tra', 'warning'],
  },
  queue: {
    ...common,
    waiting: ['Đang chờ', 'warning'],
    awaiting_queue: ['Chờ xếp hàng', 'warning'],
    queued: ['Trong hàng đợi', 'warning'],
    processing: ['Đang xử lý', 'info'],
    completed: ['Đã xử lý', 'success'],
    error: ['Có lỗi', 'danger'],
  },
  key: {
    ...common,
    awaiting_payment: ['Chờ thanh toán', 'warning'],
    awaiting_reconciliation: ['Cần đối soát', 'warning'],
    queued: ['Đang xếp hàng', 'warning'],
    processing: ['Đang lấy key', 'info'],
    completed: ['Đã giao key', 'success'],
    failed: ['Giao key thất bại', 'danger'],
  },
};

export const AdminStatusBadge: React.FC<{status: string; kind?: StatusKind; className?: string}> = ({status, kind = 'activation', className}) => {
  const values = labels[kind];
  const [label, tone] = Object.prototype.hasOwnProperty.call(values, status) ? values[status] : ['Chưa xác định', 'neutral'];
  return <span className={`admin-status-badge${className ? ` ${className}` : ''}`} data-tone={tone} title={status}>{label}</span>;
};
