import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { getAdminSeasonal, updateAdminSeasonal } from '../../api/adminEndpoints';
import { SEASON_DESIGNS } from './designs';
import { SEASON_IDS, type SeasonId, type SeasonalConfig, type SeasonalEvent, type SeasonalSettings } from './types';
import { SeasonalPreview } from './SeasonalPreview';

const DAY = 86_400_000;
const panel = 'rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 sm:p-6';
const input = 'mt-2 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30';
const secondary = 'min-h-11 rounded-xl border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50';

function editableConfig(value: SeasonalSettings): SeasonalConfig {
  return {
    mode: value.mode, manual_theme: value.manual_theme, override_until: value.override_until, effects: value.effects,
    events: value.events.map(({ id, enabled, days_before, days_after, priority, greeting }) => ({ id, enabled, days_before, days_after, priority, greeting })),
  };
}

function vietnamDate(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
}

function expiryField(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(Date.parse(value) + 7 * 3_600_000).toISOString().slice(0, 16);
}

function eventRanges(event: SeasonalEvent, saved: SeasonalSettings): [number, number][] {
  const original = saved.events.find(item => item.id === event.id);
  if (!Number.isFinite(event.days_before) || !Number.isFinite(event.days_after)) return [];
  const occurrences = original?.occurrences?.length ? original.occurrences : [{ anchor_at: original?.anchor_at }];
  return occurrences.map(item => Date.parse(item.anchor_at || '')).filter(Number.isFinite)
    .map(anchor => [anchor - event.days_before * DAY, anchor + (event.days_after + 1) * DAY] as [number, number])
    .sort((left, right) => left[0] - right[0]);
}

function eventRange(event: SeasonalEvent, saved: SeasonalSettings): [number, number] | null {
  return eventRanges(event, saved).find(range => range[1] > Date.parse(saved.server_now)) || null;
}

export function AdminSeasonal() {
  const [saved, setSaved] = useState<SeasonalSettings | null>(null);
  const [draft, setDraft] = useState<SeasonalConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [previewSeason, setPreviewSeason] = useState<SeasonId>('christmas');
  const [previewDark, setPreviewDark] = useState(false);
  const [previewMobile, setPreviewMobile] = useState(false);
  const mounted = useRef(false);
  const request = useRef(0);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const resolvedAt = useRef(0);
  const dirty = Boolean(saved && draft && JSON.stringify(draft) !== JSON.stringify(editableConfig(saved)));
  dirtyRef.current = dirty;

  const refresh = useCallback(async (initial = false) => {
    if (savingRef.current) return;
    const ticket = ++request.current;
    if (initial) { setLoading(true); setError(''); }
    try {
      const response = await getAdminSeasonal();
      if (!response.success || !response.seasonal) throw new Error('Không thể tải cấu hình dịp lễ.');
      if (!mounted.current || ticket !== request.current || savingRef.current) return;
      const preserveDraft = dirtyRef.current;
      resolvedAt.current = Date.now();
      setSaved(response.seasonal);
      setDraft(value => preserveDraft ? value : editableConfig(response.seasonal));
      if (initial) setPreviewSeason(response.seasonal.active_theme || response.seasonal.manual_theme);
    } catch (err) {
      if (mounted.current && ticket === request.current) setError(err instanceof Error ? err.message : 'Không thể tải cấu hình dịp lễ.');
    } finally {
      if (mounted.current && ticket === request.current && initial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh(true);
    return () => { mounted.current = false; request.current += 1; };
  }, [attempt, refresh]);

  useEffect(() => {
    if (!saved) return;
    const resume = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    const poll = window.setInterval(resume, 10_000);
    const delay = Date.parse(saved.next_transition_at || '') - Date.parse(saved.server_now) - (Date.now() - resolvedAt.current);
    const boundary = Number.isFinite(delay) && delay > 0 ? window.setTimeout(() => void refresh(), Math.min(delay, 2_147_483_647)) : undefined;
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(boundary);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [saved, refresh]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || savingRef.current) return;
    const invalid = draft.events.some(item => !Number.isInteger(item.days_before) || item.days_before < 0 || item.days_before > 60
      || !Number.isInteger(item.days_after) || item.days_after < 0 || item.days_after > 60
      || !Number.isInteger(item.priority) || item.priority < 0 || item.priority > 1000 || item.greeting.length > 160);
    if (invalid) { setError('Số ngày phải từ 0–60, ưu tiên từ 0–1000 và lời chúc tối đa 160 ký tự.'); return; }
    const ticket = ++request.current;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await updateAdminSeasonal(draft);
      if (!response.success || !response.seasonal) throw new Error('Không thể lưu cấu hình dịp lễ.');
      if (!mounted.current || ticket !== request.current) return;
      resolvedAt.current = Date.now();
      setSaved(response.seasonal);
      setDraft(editableConfig(response.seasonal));
      setSavedAt(response.seasonal.server_now);
    } catch (err) {
      if (mounted.current && ticket === request.current) setError(err instanceof Error ? err.message : 'Không thể lưu cấu hình dịp lễ.');
    } finally {
      if (mounted.current && ticket === request.current) { savingRef.current = false; setSaving(false); }
    }
  }

  if (loading) return <div className={panel} role="status">Đang tải cấu hình dịp lễ…</div>;
  if (!saved || !draft) return <div className={panel}><p role="alert" className="mb-4 text-rose-300">{error}</p><button type="button" className={secondary} onClick={() => setAttempt(value => value + 1)}>Thử lại</button></div>;

  const selectedEvent = draft.events.find(event => event.id === previewSeason);
  const overlaps: string[] = [];
  const enabled = draft.events.filter(event => event.enabled);
  enabled.forEach((event, index) => {
    const ranges = eventRanges(event, saved);
    enabled.slice(index + 1).forEach(other => {
      const otherRanges = eventRanges(other, saved);
      if (ranges.some(range => otherRanges.some(otherRange => range[0] < otherRange[1] && otherRange[0] < range[1]))) {
        overlaps.push(`${SEASON_DESIGNS[event.id].name} / ${SEASON_DESIGNS[other.id].name}`);
      }
    });
  });

  function updateEvent(id: SeasonId, patch: Partial<SeasonalEvent>) {
    setDraft(value => value && ({ ...value, events: value.events.map(event => event.id === id ? { ...event, ...patch } : event) }));
  }

  return <div className="min-w-0 space-y-6 text-zinc-100">
    <header><p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Giao diện theo mùa</p><h2 className="mt-2 text-xl font-bold">Dịp lễ & lịch tự động</h2><p className="mt-2 text-sm text-zinc-400">Lịch sử dụng giờ Việt Nam (UTC+07:00). Xem trước riêng trong phiên quản trị; bấm Lưu và áp dụng để cập nhật website.</p></header>

    <section className={panel} aria-label="Lịch đang áp dụng">
      <div className="grid gap-5 sm:grid-cols-3">
        <div><p className="text-xs text-zinc-400">Đang hiển thị trên website</p><p className="mt-2 font-semibold">{saved.active_theme ? SEASON_DESIGNS[saved.active_theme].name : 'Giao diện cơ bản'}</p><p className="mt-1 text-xs text-zinc-400">Đến {vietnamDate(saved.active_until)}</p></div>
        <div><p className="text-xs text-zinc-400">Dịp tiếp theo</p><p className="mt-2 font-semibold">{saved.upcoming ? SEASON_DESIGNS[saved.upcoming.id].name : 'Chưa có lịch sắp tới'}</p>{saved.upcoming && <p className="mt-1 text-xs text-zinc-400">{vietnamDate(saved.upcoming.start_at)} → {vietnamDate(saved.upcoming.end_at)}</p>}</div>
        <div><p className="text-xs text-zinc-400">Mốc chuyển tiếp</p><p className="mt-2 text-sm font-semibold">{vietnamDate(saved.next_transition_at)}</p><p className="mt-1 text-xs text-zinc-400">Giờ máy chủ: {vietnamDate(saved.server_now)}</p></div>
      </div>
    </section>

    <form onSubmit={save} className="space-y-6">
      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">{error}</p>}
      <fieldset disabled={saving} className={`${panel} min-w-0`}>
        <legend className="sr-only">Cấu hình hoạt động</legend>
        <h3 className="font-semibold">Cách áp dụng</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-zinc-300">Chế độ hoạt động<select className={input} value={draft.mode} onChange={event => setDraft({ ...draft, mode: event.target.value as SeasonalConfig['mode'] })}><option value="auto">Tự động theo lịch</option><option value="manual">Chọn thủ công</option><option value="off">Tắt lễ hội</option></select></label>
          <label className="text-sm text-zinc-300">Mức hiệu ứng<select className={input} value={draft.effects} onChange={event => setDraft({ ...draft, effects: event.target.value as SeasonalConfig['effects'] })}><option value="subtle">Nhẹ nhàng</option><option value="off">Tắt hiệu ứng</option></select></label>
          {draft.mode === 'manual' && <>
            <label className="text-sm text-zinc-300">Bộ giao diện thủ công<select className={input} value={draft.manual_theme} onChange={event => setDraft({ ...draft, manual_theme: event.target.value as SeasonId })}>{SEASON_IDS.map(id => <option key={id} value={id}>{SEASON_DESIGNS[id].name}</option>)}</select></label>
            <label className="text-sm text-zinc-300">Hết hiệu lực (giờ Việt Nam)<input aria-label="Hết hiệu lực (giờ Việt Nam)" type="datetime-local" className={input} value={expiryField(draft.override_until)} onChange={event => setDraft({ ...draft, override_until: event.target.value ? `${event.target.value.slice(0, 16)}:00+07:00` : null })} /><span className="mt-2 block text-xs text-zinc-400">Để trống: duy trì đến khi admin thay đổi. Hết hạn: trở về lịch tự động.</span></label>
          </>}
        </div>
        {draft.mode === 'off' && <p className="mt-4 text-sm text-zinc-400">Website sử dụng giao diện cơ bản. Cấu hình lịch được giữ lại.</p>}
      </fieldset>

      <section className={panel} aria-labelledby="seasonal-calendar-title">
        <h3 id="seasonal-calendar-title" className="font-semibold">Lịch từng dịp</h3>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">Ngày Trung Thu và Tết được máy chủ tính theo lịch âm Việt Nam. Kết thúc là mốc không bao gồm; ví dụ hết ngày 21/10 được ghi là 00:00 ngày 22/10. Số ưu tiên cao hơn được hiển thị khi chồng lịch.</p>
        {overlaps.length > 0 && <div role="status" className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs leading-relaxed text-amber-200"><strong>Chồng lịch:</strong> {overlaps.join('; ')}. Mỗi thời điểm chỉ áp dụng một bộ theo mức ưu tiên; bằng nhau theo thứ tự danh sách.</div>}
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          {draft.events.map(event => {
            const name = SEASON_DESIGNS[event.id].name;
            const range = eventRange(event, saved);
            return <fieldset key={event.id} disabled={saving} className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4">
              <legend className="sr-only">{name}</legend>
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-amber-400" checked={event.enabled} onChange={change => updateEvent(event.id, { enabled: change.target.checked })} />{name}</label>
              <p className="mb-3 text-xs leading-relaxed text-zinc-400">{range ? `${vietnamDate(new Date(range[0]).toISOString())} → ${vietnamDate(new Date(range[1]).toISOString())}` : 'Chưa có khoảng ngày hợp lệ.'}</p>
              <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-3">
                <label className="text-xs text-zinc-400">Ngày trước<input aria-label={`Số ngày trước ${name}`} type="number" min="0" max="60" step="1" required className={input} value={Number.isFinite(event.days_before) ? event.days_before : ''} onChange={change => updateEvent(event.id, { days_before: change.target.valueAsNumber })} /></label>
                <label className="text-xs text-zinc-400">Ngày sau<input aria-label={`Số ngày sau ${name}`} type="number" min="0" max="60" step="1" required className={input} value={Number.isFinite(event.days_after) ? event.days_after : ''} onChange={change => updateEvent(event.id, { days_after: change.target.valueAsNumber })} /></label>
                <label className="text-xs text-zinc-400">Ưu tiên<input aria-label={`Ưu tiên ${name}`} type="number" min="0" max="1000" step="1" required className={input} value={Number.isFinite(event.priority) ? event.priority : ''} onChange={change => updateEvent(event.id, { priority: change.target.valueAsNumber })} /></label>
              </div>
              <label className="mt-3 block text-xs text-zinc-400">Lời chúc<textarea aria-label={`Lời chúc ${name}`} rows={2} maxLength={160} className={`${input} resize-y`} value={event.greeting} onChange={change => updateEvent(event.id, { greeting: change.target.value })} /><span className="mt-1 block text-right">{event.greeting.length}/160</span></label>
            </fieldset>;
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
        <button type="submit" disabled={saving || !dirty} className="min-h-11 rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-zinc-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu và áp dụng'}</button>
        <button type="button" disabled={saving || !dirty} className={secondary} onClick={() => { setDraft(editableConfig(saved)); setError(''); }}>Khôi phục bản đã lưu</button>
        <p role="status" className="text-xs text-zinc-400">{savedAt ? `Đã lưu lúc ${vietnamDate(savedAt)}${dirty ? ' · Có thay đổi chưa lưu' : ''}` : dirty ? 'Có thay đổi chưa lưu' : 'Đang dùng cấu hình đã lưu'}</p>
      </div>
    </form>

    <section className={`${panel} min-w-0`} aria-labelledby="seasonal-preview-title">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h3 id="seasonal-preview-title" className="font-semibold">Xem trước bảy bộ giao diện</h3><p className="mt-2 text-xs text-zinc-400">Chọn mẫu để xem. Các nút bên dưới chỉ thay đổi khung xem trước.</p></div><div className="flex flex-wrap gap-2">{[{ label: 'Máy tính', selected: !previewMobile, action: () => setPreviewMobile(false) }, { label: 'Điện thoại', selected: previewMobile, action: () => setPreviewMobile(true) }, { label: 'Sáng', selected: !previewDark, action: () => setPreviewDark(false) }, { label: 'Tối', selected: previewDark, action: () => setPreviewDark(true) }].map(control => <button key={control.label} type="button" className={`${secondary} ${control.selected ? 'border-amber-400 text-amber-200' : ''}`} aria-pressed={control.selected} onClick={control.action}>{control.label}</button>)}</div></div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{SEASON_IDS.map(id => <button type="button" key={id} aria-label={`Xem trước ${SEASON_DESIGNS[id].name}`} aria-pressed={previewSeason === id} onClick={() => setPreviewSeason(id)} className={`min-w-0 overflow-hidden rounded-xl border bg-zinc-950 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${previewSeason === id ? 'border-amber-400' : 'border-zinc-700 hover:border-zinc-500'}`}><img src={`/seasonal/${id}.svg`} alt="" loading="lazy" width="320" height="200" className="aspect-[8/5] w-full object-cover" /><span className="block p-3 text-xs font-semibold">{SEASON_DESIGNS[id].name}<span className="mt-1 block text-[11px] font-normal text-zinc-400">{SEASON_DESIGNS[id].motif}</span></span></button>)}</div>
      <div className="mt-6 min-w-0 overflow-hidden rounded-xl border border-zinc-700" aria-label={`Bản xem trước ${SEASON_DESIGNS[previewSeason].name}`}><SeasonalPreview season={previewSeason} dark={previewDark} mobile={previewMobile} greeting={selectedEvent?.greeting} /></div>
    </section>
  </div>;
}
