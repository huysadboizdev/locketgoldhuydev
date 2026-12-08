export const MANUAL_LOCKET_NAME = 'Locket Gold - Photobooth & Spotify Premium';
export const MANUAL_LOCKET_DESCRIPTION = 'Kiểm tra tài khoản Locket trước khi đặt gói. Admin xử lý và gửi DNS thủ công qua thông tin liên hệ của bạn.';
export const MANUAL_LOCKET_WAIT_MESSAGE = 'Admin sẽ gửi DNS thủ công qua Zalo/Facebook bạn đã cung cấp. Vui lòng chờ admin xử lý và bàn giao.';

export const MANUAL_LOCKET_PRO_NAME = 'Locket Gold Pro 4 in 1';
export const formatLocketRecipient = (value?: string | null) => {
  const recipient = (value || '').trim();
  if (!recipient) return '—';
  return /^https?:\/\//i.test(recipient) ? recipient : `@${recipient.replace(/^@+/, '')}`;
};
export const MANUAL_LOCKET_PRO_DESCRIPTION = 'Sau thanh toán, admin xử lý thủ công và cấp link tải/cài đặt qua Zalo/Facebook bạn đã cung cấp.';
export const MANUAL_LOCKET_PRO_WAIT_MESSAGE = 'Sau khi đơn được thanh toán, Admin xử lý thủ công và cấp link tải/cài đặt qua Zalo/Facebook bạn đã cung cấp. Hãy chờ nhận link rồi làm theo hướng dẫn cài đặt trong chi tiết đơn.';
export const isManualLocketProvider = (provider?: string | null) => provider === 'manual_locket' || provider === 'manual_locket_pro';
export const manualLocketName = (provider?: string | null) => provider === 'manual_locket_pro' ? MANUAL_LOCKET_PRO_NAME : MANUAL_LOCKET_NAME;
export const manualLocketWaitMessage = (provider?: string | null) => provider === 'manual_locket_pro' ? MANUAL_LOCKET_PRO_WAIT_MESSAGE : MANUAL_LOCKET_WAIT_MESSAGE;
export const isPlanAvailableForNewSale = (plan: { service_type?: string; activation_provider?: string | null }) => plan.service_type !== 'spotify' && plan.activation_provider !== 'manual_locket';
