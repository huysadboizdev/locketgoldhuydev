export function normalizeSpotifyAccount(value: string): string | null {
  let raw = value.trim();
  if (raw.startsWith('spotify:user:')) {
    raw = raw.slice('spotify:user:'.length);
  } else if (raw.includes('://')) {
    try {
      const url = new URL(raw);
      const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
      if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com' || url.port
        || url.username || url.password || parts.length !== 2 || parts[0] !== 'user') return null;
      raw = decodeURIComponent(parts[1]);
    } catch { return null; }
  }
  return /^[A-Za-z0-9._-]{1,128}$/.test(raw) ? raw : null;
}

export function normalizeSpotifyProfileLink(value: string): string | null {
  if (!value.trim().startsWith('https://')) return null;
  return normalizeSpotifyAccount(value);
}

export const SPOTIFY_WAIT_MESSAGE = 'Thời gian chờ dự kiến từ 30 phút đến 1 giờ.';
export const SPOTIFY_CONTACT_MESSAGE = 'Admin sẽ liên hệ qua Zalo hoặc Facebook bạn đã cung cấp. Vui lòng chú ý thông báo tin nhắn, bao gồm mục tin nhắn chờ.';
export const SPOTIFY_NO_CONTACT_MESSAGE = 'Bạn chưa cung cấp Zalo hoặc Facebook. Vui lòng theo dõi trạng thái đơn hàng và chủ động liên hệ hỗ trợ kèm mã đơn.';

export const SPOTIFY_DESCRIPTION = 'Nâng cấp Spotify Premium, không cần mật khẩu. Xử lý trong 30 phút–1 giờ.';
export function formatSpotifyDuration(plan: { duration_days: number; duration_value?: number | null; duration_unit?: 'day' | 'month' | 'year' | null }): string {
  if (plan.duration_value && plan.duration_unit) return `${plan.duration_value} ${{ day: 'ngày', month: 'tháng', year: 'năm' }[plan.duration_unit]}`;
  return `${plan.duration_days} ngày`;
}
