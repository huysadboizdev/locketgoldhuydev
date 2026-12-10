export interface LocketFrame {
  id: number;
  source_key: string;
  name: string;
  category: string;
  image_url: string;
}
export type FrameRequestStatus = 'pending' | 'processing' | 'completed' | 'rejected';
export type FrameNotificationStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'unclear' | 'skipped';
export interface FrameRequest {
  id: number;
  request_code: string;
  user_id: number;
  website_username: string;
  locket_username: string;
  frame_id: number;
  frame_name_snapshot: string;
  frame_sha256_snapshot: string;
  image_url: string;
  status: FrameRequestStatus;
  admin_note?: string | null;
  rejection_reason?: string | null;
  handled_by_admin_id?: number | null;
  created_at: number;
  updated_at: number;
  notification_status: FrameNotificationStatus;
  telegram_message_id?: number | null;
}
export interface FrameRequestPayload { username: string; frame_id: number; idempotency_key: string }
export interface FrameRequestList {
  success: true;
  items: FrameRequest[];
  pagination: {total: number; limit: number; offset: number; has_more: boolean};
}
export const frameStatusLabel: Record<FrameRequestStatus, string> = {
  pending: 'Chờ xử lý', processing: 'Đang xử lý', completed: 'Hoàn thành', rejected: 'Từ chối',
};
export const frameNotificationLabel: Record<FrameNotificationStatus, string> = {
  pending: 'Chờ gửi', sending: 'Đang gửi', sent: 'Đã gửi', failed: 'Gửi thất bại', unclear: 'Chưa rõ kết quả gửi', skipped: 'Chưa gửi (bỏ qua)',
};
export const frameDate = (timestamp: number) => new Date(timestamp * 1000).toLocaleString('vi-VN');
