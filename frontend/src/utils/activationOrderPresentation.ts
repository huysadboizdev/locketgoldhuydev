import type {ActivationOrder} from '../types/api';
import {isManualLocketProvider, formatLocketRecipient} from './manualLocket';

const ORDER_STATUS_LABELS: Record<string, string> = {
  awaiting_payment: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  awaiting_queue: 'Chờ xếp hàng',
  queued: 'Đang xếp hàng',
  processing: 'Đang xử lý',
  completed: 'Hoàn thành',
  failed: 'Thất bại',
  refunded: 'Đã hoàn Coin',
  cancelled: 'Đã hủy',
};

export const maskZalo = (phone?: string | null): string => {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 6) return phone;
  return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
};

export const formatAccount = (order: ActivationOrder): string => {
  if (order.service_type_snapshot === 'spotify') return `Spotify: ${order.spotify_uid || '—'}`;
  if (isManualLocketProvider(order.activation_provider_snapshot)) return formatLocketRecipient(order.locket_username);
  if (order.fulfillment_mode_snapshot === 'manual_contact') {
    return `Zalo ${maskZalo(order.contact_zalo)}`;
  }
  if (order.fulfillment_mode_snapshot === 'apk_download') {
    return 'Tải file APK';
  }
  return order.locket_username ? `@${order.locket_username}` : '—';
};

export const orderStatusLabel = (order: ActivationOrder) => {
  if (order.provider === 'lunakey' && order.provider_status_label) {
    return order.provider_status_label;
  }
  if (order.fulfillment_mode_snapshot === 'manual_contact') {
    if (order.status === 'paid') return 'Chờ Admin tiếp nhận';
    if (order.status === 'processing') return 'Admin đang xử lý';
  }
  if (order.fulfillment_mode_snapshot === 'apk_download' && order.status === 'completed') {
    return 'Sẵn sàng tải APK';
  }
  return ORDER_STATUS_LABELS[order.status] || order.status;
};
