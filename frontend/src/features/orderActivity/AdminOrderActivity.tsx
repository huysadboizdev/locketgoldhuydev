import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {useAdminRefresh} from '../../hooks/useAdminRefresh';
import {ApiError} from '../../api/client';
import {getAdminActivityConfig, previewActivityNotifications, updateAdminActivityConfig} from './api';
import {ActivityNotificationCard} from './ActivityNotificationCard';
import {validateActivityConfig} from './scheduler';
import type {HistoricalOrderActivity, OrderActivityConfig, OrderActivityService} from './types';
import './orderActivity.css';

const services: Array<[OrderActivityService, string]> = [['locket', 'Locket Gold'], ['pro', 'Pro 4 in 1'], ['netflix', 'Netflix']];
const numbers: Array<[keyof OrderActivityConfig, string, number, number]> = [
  ['first_delay_min_seconds', 'Chờ lần đầu tối thiểu (giây)', 0, 120],
  ['first_delay_max_seconds', 'Chờ lần đầu tối đa (giây)', 0, 120],
  ['display_seconds', 'Thời gian hiện (giây)', 3, 15],
  ['delay_min_seconds', 'Nghỉ tối thiểu (giây)', 2, 600],
  ['delay_max_seconds', 'Nghỉ tối đa (giây)', 2, 600],
  ['repeat_window_seconds', 'Không lặp cùng đơn (giây)', 60, 3600],
];

export function AdminOrderActivity() {
  const [draft, setDraft] = useState<OrderActivityConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [preview, setPreview] = useState<HistoricalOrderActivity | null>(null);
  const [previewed, setPreviewed] = useState(false);
  const dirty = useRef(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const request = useRef(0);

  const load = useCallback(async (replaceDraft = false) => {
    if (inFlight.current) return;
    const generation = ++request.current;
    try {
      const response = await getAdminActivityConfig();
      if (!response.success || validateActivityConfig(response.config)) throw new Error('Cấu hình thông báo không hợp lệ.');
      if (!mounted.current || generation !== request.current || inFlight.current) return;
      if (replaceDraft || !dirty.current) {
        dirty.current = false; setDraft(response.config); setConflict(false); setError('');
        setPreview(null); setPreviewed(false);
      }
    } catch (reason) {
      if (mounted.current && generation === request.current) setError(reason instanceof Error ? reason.message : 'Không tải được cấu hình.');
    } finally {if (mounted.current && generation === request.current) setLoading(false);}
  }, []);
  useEffect(() => {mounted.current = true; void load(); return () => {mounted.current = false; request.current++;};}, [load]);
  useAdminRefresh(() => load());

  const edit = (patch: Partial<OrderActivityConfig>) => {
    dirty.current = true; request.current++; setNotice(''); setPreview(null); setPreviewed(false);
    setDraft(value => value ? {...value, ...patch} : value);
  };
  const perform = async (kind: 'save' | 'preview') => {
    if (!draft || inFlight.current) return;
    const invalid = validateActivityConfig(draft);
    if (invalid) {setError(invalid); return;}
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    const generation = ++request.current;
    try {
      if (kind === 'save') {
        const result = await updateAdminActivityConfig(draft);
        if (!result.success || validateActivityConfig(result.config)) throw new Error('Không thể lưu cấu hình.');
        if (!mounted.current || generation !== request.current) return;
        dirty.current = false; setDraft(result.config); setConflict(false); setNotice('Đã lưu cấu hình thông báo.');
      } else {
        const result = await previewActivityNotifications(draft);
        if (!result.success || !Array.isArray(result.items)) throw new Error('Không tải được đơn xem thử.');
        if (!mounted.current || generation !== request.current) return;
        setPreview(result.items[0] || null); setPreviewed(true);
      }
    } catch (reason) {
      if (mounted.current && generation === request.current) {
        setError(reason instanceof Error ? reason.message : 'Thao tác thất bại.');
        if (kind === 'save' && reason instanceof ApiError && reason.status === 409) setConflict(true);
      }
    } finally {inFlight.current = false; if (mounted.current) setBusy(false);}
  };
  const save = (event: FormEvent) => {event.preventDefault(); void perform('save');};

  return <section className="oa-admin" aria-label="Cấu hình thông báo đơn hàng cũ">
    <h3>Thông báo đơn hàng cũ</h3>
    <p className="oa-help">Hiển thị lại đơn thật đã hoàn tất với tên khách đã che và ngày đơn gốc. Mỗi lượt chọn đơn và khoảng chờ ngẫu nhiên, dùng cho trang chủ và dashboard.</p>
    {error && <p role="alert" className="oa-admin-error">{error}</p>}
    {notice && <p role="status" className="oa-admin-success">{notice}</p>}
    {loading ? <p role="status">Đang tải cấu hình…</p> : !draft ? <div className="oa-admin-actions"><button type="button" onClick={() => void load(true)}>Tải cấu hình đã lưu</button></div> : <form onSubmit={save} noValidate>
      <fieldset disabled={busy} className="min-w-0 border-0 p-0">
        <div className="oa-toggles">
          <label><input type="checkbox" checked={draft.enabled} onChange={event => edit({enabled: event.target.checked})}/>Bật thông báo</label>
          <label><input type="checkbox" checked={draft.show_auth_pages} onChange={event => edit({show_auth_pages: event.target.checked})}/>Hiện ở trang đăng nhập/đăng ký</label>
        </div>
        <div className="oa-fields">
          <label className="oa-field">Đối tượng hiển thị<select value={draft.audience} onChange={event => edit({audience: event.target.value as OrderActivityConfig['audience']})}>
            <option value="all">Trước và sau đăng nhập</option><option value="guests">Khách chưa đăng nhập</option><option value="logged_in">Khách đã đăng nhập</option>
          </select></label>
          <label className="oa-field">Khoảng lịch sử<select value={draft.history_days ?? 'all'} onChange={event => edit({history_days: event.target.value === 'all' ? null : Number(event.target.value) as 7 | 30 | 90})}>
            <option value="all">Toàn bộ đơn cũ</option><option value="7">7 ngày</option><option value="30">30 ngày</option><option value="90">90 ngày</option>
          </select></label>
        </div>
        <div className="oa-admin-actions" aria-label="Nhịp hiển thị">
          <button type="button" onClick={() => edit({delay_min_seconds: 20, delay_max_seconds: 45})}>Bình thường</button>
          <button type="button" onClick={() => edit({delay_min_seconds: 2, delay_max_seconds: 5})}>Liên tục</button>
        </div>
        <div className="oa-fields">{numbers.map(([key, label, min, max]) => <label className="oa-field" key={key}>{label}
          <input type="number" min={min} max={max} step="1" value={Number.isFinite(draft[key]) ? draft[key] as number : ''} onChange={event => edit({[key]: event.target.value === '' ? NaN : Number(event.target.value)})}/>
        </label>)}</div>
        <div className="oa-toggles" role="group" aria-label="Nhóm dịch vụ">{services.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={draft.service_types.includes(key)} onChange={event => edit({service_types: event.target.checked ? [...draft.service_types, key] : draft.service_types.filter(value => value !== key)})}/>{label}
        </label>)}</div>
        <p className="oa-help">Bình thường: nghỉ 20–45 giây. Liên tục: nghỉ 2–5 giây. Thẻ tự tạm dừng khi khách nhập form, mở popup hoặc thanh toán. Bật/tắt có hiệu lực ở khách đang xem sau lần làm mới kế tiếp (khoảng 60 giây).</p>
        <div className="oa-admin-actions">
          <button type="button" onClick={() => void perform('preview')}>{busy ? 'Đang xử lý…' : 'Xem thử'}</button>
          <button type="submit" className="oa-save">Lưu cấu hình</button>
          {conflict && <button type="button" onClick={() => void load(true)}>Tải cấu hình đã lưu</button>}
        </div>
      </fieldset>
      {conflict && <p className="oa-help">Một quản trị viên khác đã thay đổi cấu hình. Bản đang nhập được giữ lại; tải cấu hình đã lưu sẽ thay bản đang nhập.</p>}
    </form>}
    {previewed && <div className="oa-preview">{preview ? <ActivityNotificationCard item={preview} onClose={() => {setPreview(null); setPreviewed(false);}}/>
      : <p role="status" className="oa-help">Chưa có đơn hoàn tất phù hợp để xem thử.</p>}</div>}
  </section>;
}
