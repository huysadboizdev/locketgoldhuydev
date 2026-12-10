import type {ProTrialState} from './useProTrial';

export function ProTrialNotice({state}: {state: ProTrialState}) {
  const status = state.status;
  const message = !status ? state.error || 'Đang kiểm tra suất dùng thử…'
    : status.used ? 'Bạn đã sử dụng lượt dùng thử duy nhất. Vui lòng chọn gói Pro chính thức.'
    : status.pending ? status.message
    : status.free_remaining > 0 ? `Hôm nay còn ${status.free_remaining}/2 suất dùng thử miễn phí.`
    : 'Hôm nay đã đủ 2 suất dùng thử miễn phí. Giá dùng thử: 5.000đ.';
  return <div aria-live="polite" className="my-3 rounded-xl border border-emerald-500/30 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
    <p className="font-semibold">{message}</p>
    <p>Mỗi tài khoản chỉ dùng thử một lần, kể cả miễn phí hoặc trả 5.000đ.</p>
    {status?.eligible && <p>Hai suất miễn phí làm mới lúc 00:00 mỗi ngày, giờ Việt Nam.</p>}
    {state.error && <button type="button" className="mt-2 min-h-11 underline" onClick={event => {event.stopPropagation(); state.reload();}}>Kiểm tra lại lượt dùng thử</button>}
  </div>;
}
