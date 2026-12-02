import type { AdminNetflixNotifications } from '../../api/netflix';

const deliveryLabel = {
  pending: 'Chờ gửi', sending: 'Đang gửi', sent: 'Đã gửi',
  failed: 'Gửi thất bại', unclear: 'Chờ kiểm tra', skipped: 'Đã bỏ qua',
};

export function NetflixTelegramStatus({ notifications }: { notifications: AdminNetflixNotifications }) {
  const state = !notifications.enabled ? 'Đang tắt'
    : !notifications.configured ? 'Chưa cấu hình bot'
    : notifications.worker_enabled === false ? 'Tiến trình gửi đang tắt' : 'Đã cấu hình bot';
  const needsReview = notifications.counts.unclear > 0 || notifications.counts.failed > 0;

  return <section aria-label="Thông báo Telegram" className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-bold text-white">Thông báo Telegram</h3>
      <span className="text-xs text-zinc-400">{state}</span>
    </div>
    <p className="mt-2 text-xs text-zinc-400">
      Thanh toán: {notifications.paid_enabled ? 'bật' : 'tắt'} · Giao key: {notifications.delivered_enabled ? 'bật' : 'tắt'}
    </p>
    <div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-300">
      <span>Đã gửi: {notifications.counts.sent}</span>
      <span>Chờ gửi: {notifications.counts.pending + notifications.counts.sending}</span>
      <span>Chờ kiểm tra: {notifications.counts.unclear}</span>
      <span>Gửi thất bại: {notifications.counts.failed}</span>
    </div>
    {needsReview && <p role="status" className="mt-3 text-xs text-amber-300">
      Có thông báo cần kiểm tra. Kiểm tra tin nhắn trên bot trước khi gửi lại để tránh trùng tin.
    </p>}
    {notifications.recent.length > 0 && <ul className="mt-3 space-y-2 text-xs">
      {notifications.recent.map((event) => <li key={event.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-zinc-950/60 px-3 py-2 text-zinc-400">
        <span className="break-all font-mono text-zinc-300">{event.order_code}</span>
        <span>{event.event_type === 'paid' ? 'Thanh toán' : 'Giao key'} · {deliveryLabel[event.status]}</span>
      </li>)}
    </ul>}
  </section>;
}
