import React, {useCallback, useEffect, useRef, useState} from 'react';
import {RefreshCw, X, ArrowLeft, CheckCircle2, Loader2} from 'lucide-react';
import {ApiError} from '../../api/client';
import {ModalPortal} from '../../components/common/ModalPortal';
import {useLatestAdminRequest} from '../../hooks/useLatestAdminRequest';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {formatLocketRecipient} from '../../utils/manualLocket';
import {createFrameRequest, fetchFrames, fetchMyFrameRequests} from './api';
import {frameDate, frameStatusLabel, type FrameRequest, type FrameRequestPayload, type LocketFrame} from './types';
import './locketFrames.css';

export const LocketFrames: React.FC = () => {
  const [frames, setFrames] = useState<LocketFrame[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const catalogGuard = useLatestAdminRequest('frame-catalog');
  const loadCatalog = useCallback(async () => {
    const ticket = catalogGuard.begin({silent: false});
    if (!ticket) return;
    setCatalogLoading(true); setCatalogError('');
    try {
      const data = await fetchFrames();
      if (ticket.isCurrent()) {setFrames(data.items); setCategories(data.categories);}
    } catch (error) {
      if (ticket.isCurrent()) setCatalogError(error instanceof Error ? error.message : 'Không thể tải khung.');
    } finally {if (ticket.isCurrent()) setCatalogLoading(false); ticket.finish();}
  }, [catalogGuard]);
  useEffect(() => {void loadCatalog();}, [loadCatalog]);

  const [history, setHistory] = useState<FrameRequest[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const historyGuard = useLatestAdminRequest(`my-frames:${offset}`);
  const loadHistory = useCallback(async (silent = false) => {
    const ticket = historyGuard.begin({silent});
    if (!ticket) return;
    if (!silent) {setHistoryLoading(true); setHistoryError('');}
    try {
      const data = await fetchMyFrameRequests(offset);
      if (!ticket.isCurrent()) return;
      setHistory(data.items); setTotal(data.pagination.total); setHasMore(data.pagination.has_more);
      if (offset && !data.items.length) setOffset(Math.max(0, offset - 10));
    } catch (error) {
      if (ticket.isCurrent() && !silent) setHistoryError(error instanceof Error ? error.message : 'Không thể tải lịch sử.');
    } finally {if (ticket.isCurrent() && !silent) setHistoryLoading(false); ticket.finish();}
  }, [historyGuard, offset]);
  useEffect(() => {void loadHistory();}, [loadHistory]);
  useLiveRefresh(() => loadHistory(true), 10_000);

  const [selected, setSelected] = useState<LocketFrame | null>(null);
  const [username, setUsername] = useState('');
  const [review, setReview] = useState<Readonly<FrameRequestPayload> | null>(null);
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [sendError, setSendError] = useState('');
  const [success, setSuccess] = useState<FrameRequest | null>(null);
  const sendingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
  const close = () => {if (sendingRef.current || uncertain) return; setSelected(null); setReview(null); setSendError('');};
  const reviewRequest = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || !username.trim()) return;
    setReview(Object.freeze({username: username.trim(), frame_id: selected.id, idempotency_key: crypto.randomUUID()}));
    setSendError('');
  };
  const submit = async () => {
    if (!review || sendingRef.current) return;
    sendingRef.current = true; setSending(true); setSendError('');
    try {
      const data = await createFrameRequest(review);
      if (!mounted.current) return;
      setSuccess(data.request); setSelected(null); setReview(null); setUncertain(false); setUsername('');
      if (offset) setOffset(0); else void loadHistory();
    } catch (error) {
      if (!mounted.current) return;
      const definitive = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
      setUncertain(!definitive);
      setSendError(error instanceof Error ? error.message : 'Không thể gửi yêu cầu.');
    } finally {sendingRef.current = false; if (mounted.current) setSending(false);}
  };
  const visible = frames.filter(frame => (!category || frame.category === category) && frame.name.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()));

  return <section className="lf-root">
    <header className="lf-heading"><div><span className="lf-eyebrow">Bộ sưu tập HeyLocket</span><h2>Khung Locket</h2><p>Chọn khung bạn thích và gửi yêu cầu cho admin.</p></div><span className="lf-count">{frames.length} khung</span></header>
    {success && <div className="lf-success" role="status"><CheckCircle2 size={20}/><div><strong>Đã gửi yêu cầu {success.request_code}</strong><p>{frameStatusLabel[success.status]} · Admin sẽ xử lý thủ công.</p></div><button type="button" className="lf-icon-button" aria-label="Đóng thông báo" onClick={() => setSuccess(null)}><X size={18}/></button></div>}
    <div className="lf-toolbar"><label>Tìm khung<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Tên khung…"/></label><label>Danh mục khung<select value={category} onChange={event => setCategory(event.target.value)}><option value="">Tất cả danh mục</option>{categories.map(item => <option key={item} value={item}>{item}</option>)}</select></label></div>
    {catalogLoading ? <p role="status" className="lf-empty">Đang tải khung…</p> : catalogError ? <div role="alert" className="lf-error">{catalogError}<button className="lf-button" onClick={() => void loadCatalog()}>Thử tải lại</button></div> : visible.length ? <div className="lf-grid">{visible.map(frame => <button type="button" key={frame.id} className="lf-card" disabled={sending || uncertain} aria-label={`Xem khung ${frame.name}`} onClick={() => {setSelected(frame); setReview(null); setSendError('');}}><div className="lf-card-image"><img src={frame.image_url} alt={frame.name} loading="lazy"/></div><div className="lf-card-copy"><strong>{frame.name}</strong><span>{frame.category}</span></div></button>)}</div> : <p className="lf-empty">{frames.length ? 'Không tìm thấy khung phù hợp.' : 'Bộ sưu tập khung đang được cập nhật.'}</p>}
    <section className="lf-history"><div className="lf-heading"><h3>Yêu cầu của bạn <span className="lf-muted">({total})</span></h3><button className="lf-icon-button" aria-label="Làm mới lịch sử" disabled={historyLoading} onClick={() => void loadHistory()}><RefreshCw size={17}/></button></div>
      {historyError && <p role="alert" className="lf-error">{historyError}</p>}
      {historyLoading ? <p role="status" className="lf-empty">Đang tải lịch sử…</p> : history.length ? <div className="lf-history-list">{history.map(item => <article key={item.id} className="lf-history-item"><img src={item.image_url} alt={item.frame_name_snapshot} loading="lazy"/><div className="lf-history-copy"><strong>{item.frame_name_snapshot}</strong><span>{item.request_code} · {formatLocketRecipient(item.locket_username)}</span><small>{frameDate(item.created_at)}</small>{item.status === 'rejected' && item.rejection_reason && <p>Lý do từ chối: {item.rejection_reason}</p>}</div><span className={`lf-status lf-status-${item.status}`}>{frameStatusLabel[item.status]}</span></article>)}</div> : !historyError && <p className="lf-empty">Bạn chưa gửi yêu cầu khung nào.</p>}
      {(offset > 0 || hasMore) && <div className="lf-pagination"><button className="lf-button" disabled={!offset || historyLoading} onClick={() => setOffset(Math.max(0, offset - 10))}>Trang trước</button><span>Trang {Math.floor(offset / 10) + 1}</span><button className="lf-button" disabled={!hasMore || historyLoading} onClick={() => setOffset(offset + 10)}>Trang sau</button></div>}
    </section>
    <ModalPortal isOpen={!!selected} onClose={close} dismissible={!sending && !uncertain} className="lf-root lf-modal" ariaLabel={review ? 'Xác nhận yêu cầu khung' : 'Xem trước khung'}>
      {selected && <div className="lf-root lf-modal-body"><div className="lf-heading"><h3>{review ? 'Kiểm tra yêu cầu' : selected.name}</h3>{!uncertain && <button type="button" aria-label="Đóng xem trước" className="lf-icon-button" disabled={sending} onClick={close}><X size={20}/></button>}</div><div className="lf-preview"><img src={selected.image_url} alt={`Xem trước ${selected.name}`}/></div>
        {review ? <><dl className="lf-review"><div><dt>Khung đã chọn</dt><dd>{selected.name}</dd></div><div><dt>Tài khoản nhận</dt><dd>{formatLocketRecipient(review.username)}</dd></div></dl><p className="lf-notice">Admin sẽ xử lý thủ công.</p><p className="lf-muted">Hãy kiểm tra đúng tài khoản trước khi xác nhận.</p>{sendError && <div role="alert" className="lf-error">{sendError}{uncertain && <p>Chưa xác định yêu cầu đã được nhận hay chưa. Thử lại bên dưới sẽ giữ nguyên khung, tài khoản và mã gửi để tránh tạo trùng.</p>}</div>}<div className="lf-actions">{!uncertain && <button type="button" className="lf-button" disabled={sending} onClick={() => {setReview(null); setSendError('');}}><ArrowLeft size={16}/>Sửa thông tin</button>}<button type="button" className="lf-button lf-primary" disabled={sending} onClick={() => void submit()}>{sending && <Loader2 size={16} className="animate-spin"/>}{sending ? 'Đang gửi…' : uncertain ? 'Thử gửi lại yêu cầu này' : 'Xác nhận gửi yêu cầu'}</button></div></> : <form onSubmit={reviewRequest}><label className="lf-field">Username hoặc link Locket<input required maxLength={255} autoComplete="off" value={username} onChange={event => setUsername(event.target.value)} placeholder="@username hoặc https://locket.cam/…"/></label><p className="lf-muted">Chỉ cần tài khoản Locket bạn muốn dùng khung.</p><button type="submit" className="lf-button lf-primary lf-full" disabled={!username.trim()}>Xem lại yêu cầu</button></form>}
      </div>}
    </ModalPortal>
  </section>;
};
