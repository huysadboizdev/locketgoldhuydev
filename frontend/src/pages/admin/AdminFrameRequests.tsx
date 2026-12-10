import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Copy, Loader2, RefreshCw, X} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import {useAdminRefresh} from '../../hooks/useAdminRefresh';
import {useLatestAdminRequest} from '../../hooks/useLatestAdminRequest';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {formatLocketRecipient} from '../../utils/manualLocket';
import {fetchAdminFrameRequests, retryFrameNotification, updateFrameRequest} from '../../features/locketFrames/api';
import {frameDate, frameNotificationLabel, frameStatusLabel, type FrameRequest, type FrameRequestStatus} from '../../features/locketFrames/types';
import '../../features/locketFrames/locketFrames.css';

const linkedRequestId = () => {
  const value = Number(new URLSearchParams(window.location.search).get('request_id'));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};

export const AdminFrameRequests: React.FC = () => {
  const [items, setItems] = useState<FrameRequest[]>([]);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [focusId, setFocusId] = useState<number | null>(linkedRequestId);
  const [selectedId, setSelectedId] = useState<number | null>(linkedRequestId);
  const [detail, setDetail] = useState<FrameRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [retryReview, setRetryReview] = useState(false);
  const [confirmUnclear, setConfirmUnclear] = useState(false);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState('');
  const [copied, setCopied] = useState(false);
  const actingRef = useRef(false);
  const selectedIdRef = useRef(selectedId); selectedIdRef.current = selectedId;
  const mounted = useRef(true);
  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
  const listGuard = useLatestAdminRequest(JSON.stringify([status, query, offset, focusId]));
  const detailGuard = useLatestAdminRequest(`frame-detail:${selectedId}`);
  const loadList = useCallback(async (silent = false) => {
    const ticket = listGuard.begin({silent});
    if (!ticket) return;
    if (!silent) {setLoading(true); setError('');}
    try {
      const data = await fetchAdminFrameRequests({status, q: query.trim(), offset, request_id: focusId ?? undefined});
      if (!ticket.isCurrent()) return;
      setItems(data.items); setTotal(data.pagination.total); setHasMore(data.pagination.has_more);
      if (offset && !data.items.length) setOffset(Math.max(0, offset - 10));
    } catch (error) {
      if (ticket.isCurrent() && !silent) setError(error instanceof Error ? error.message : 'Không thể tải yêu cầu khung.');
    } finally {if (ticket.isCurrent() && !silent) setLoading(false); ticket.finish();}
  }, [listGuard, status, query, offset, focusId]);
  const loadDetail = useCallback(async (silent = false) => {
    if (!selectedId) return;
    const ticket = detailGuard.begin({silent});
    if (!ticket) return;
    if (!silent) setDetailError('');
    try {
      const data = await fetchAdminFrameRequests({request_id: selectedId});
      if (!ticket.isCurrent()) return;
      const current = data.items.find(item => item.id === selectedId);
      setDetail(current ?? null);
      if (!current) setDetailError('Không tìm thấy yêu cầu này.');
    } catch (error) {
      if (ticket.isCurrent() && !silent) setDetailError(error instanceof Error ? error.message : 'Không thể tải chi tiết.');
    } finally {ticket.finish();}
  }, [detailGuard, selectedId]);
  useEffect(() => {void loadList();}, [loadList]);
  useEffect(() => {setDetail(null); setNote(''); setRejecting(false); setRetryReview(false); setConfirmUnclear(false); setActionError(''); setCopied(false); void loadDetail();}, [loadDetail]);
  const refresh = useCallback(async (silent = false) => {await Promise.all([loadList(silent), loadDetail(silent)]);}, [loadList, loadDetail]);
  useAdminRefresh(() => refresh());
  useLiveRefresh(() => refresh(true), 8_000, !acting);
  useEffect(() => {setConfirmUnclear(false);}, [detail?.notification_status]);

  const close = () => {if (!actingRef.current) setSelectedId(null);};
  const perform = async (action: 'start' | 'complete' | 'reject' | 'retry') => {
    const id = selectedId;
    if (!id || actingRef.current) return;
    if (action === 'reject' && (note.trim().length < 5 || note.trim().length > 500)) {setActionError('Lý do từ chối cần từ 5 đến 500 ký tự.'); return;}
    actingRef.current = true; setActing(true); setActionError('');
    try {
      // Re-read immediately before an action: another admin may have changed it.
      const latest = (await fetchAdminFrameRequests({request_id: id})).items.find(item => item.id === id);
      if (!latest) throw new Error('Yêu cầu không còn tồn tại.');
      if (!mounted.current || selectedIdRef.current !== id) return;
      setDetail(latest);
      if (action === 'retry') {
        if (latest.notification_status === 'unclear' && !confirmUnclear) {setRetryReview(true); throw new Error('Hãy kiểm tra Telegram và xác nhận trước khi gửi lại.');}
        if (!['failed', 'unclear', 'skipped'].includes(latest.notification_status)) throw new Error('Thông báo đã thay đổi trạng thái. Vui lòng kiểm tra lại.');
        await retryFrameNotification(id, latest.notification_status === 'unclear' && confirmUnclear);
      } else {
        const allowed = action === 'start' ? latest.status === 'pending' : action === 'complete' ? latest.status === 'processing' : ['pending', 'processing'].includes(latest.status);
        if (!allowed) throw new Error('Trạng thái yêu cầu đã thay đổi. Hãy kiểm tra trước khi tiếp tục.');
        const data = await updateFrameRequest(id, action, note);
        if (mounted.current && selectedIdRef.current === id) setDetail(data.request);
      }
      if (!mounted.current || selectedIdRef.current !== id) return;
      setNote(''); setRejecting(false); setRetryReview(false); setConfirmUnclear(false);
      await refresh();
    } catch (error) {
      if (mounted.current && selectedIdRef.current === id) {
        setActionError(error instanceof Error ? error.message : 'Thao tác thất bại. Vui lòng thử lại.');
        // A failed network response can hide a delivered message. Each retry
        // needs a fresh human check instead of reusing an earlier confirmation.
        if (action === 'retry') setConfirmUnclear(false);
      }
    } finally {actingRef.current = false; if (mounted.current) setActing(false);}
  };
  const copyRecipient = async () => {
    if (!detail) return;
    try {await navigator.clipboard.writeText(formatLocketRecipient(detail.locket_username)); setCopied(true);} catch {setActionError('Không thể sao chép. Bạn có thể chọn tài khoản để sao chép thủ công.');}
  };
  const clearFocus = () => {
    setFocusId(null); setOffset(0);
    const url = new URL(window.location.href); url.searchParams.delete('request_id'); window.history.replaceState(window.history.state, '', url);
  };

  return <section className="lf-root">
    <header className="lf-heading"><div><h2>Yêu cầu khung Locket</h2><p>{total} yêu cầu · Admin xử lý thủ công</p></div><button className="lf-button" disabled={loading} onClick={() => void refresh()}><RefreshCw size={15}/>Làm mới</button></header>
    {focusId && <div className="lf-notice">Đang xem yêu cầu #{focusId}. <button type="button" className="lf-link" onClick={clearFocus}>Xem tất cả yêu cầu</button></div>}
    <div className="lf-toolbar"><label>Tìm yêu cầu<input placeholder="Mã yêu cầu, username…" value={query} onChange={event => {setQuery(event.target.value); setOffset(0);}}/></label><label>Trạng thái<select value={status} onChange={event => {setStatus(event.target.value); setOffset(0);}}><option value="">Tất cả trạng thái</option>{(Object.keys(frameStatusLabel) as FrameRequestStatus[]).map(item => <option value={item} key={item}>{frameStatusLabel[item]}</option>)}</select></label></div>
    {error && <p role="alert" className="lf-error">{error}</p>}
    {loading ? <p role="status" className="lf-empty">Đang tải yêu cầu…</p> : items.length ? <div className="lf-admin-scroll"><table className="lf-admin-list"><thead><tr><th>Yêu cầu / Khung</th><th>Tài khoản</th><th>Trạng thái</th><th>Thông báo</th><th>Ngày tạo</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td><button type="button" className="lf-admin-row-button" onClick={() => setSelectedId(item.id)}>{item.request_code}</button><div className="lf-admin-meta">{item.frame_name_snapshot}</div></td><td>{formatLocketRecipient(item.locket_username)}<div className="lf-admin-meta">Web: {item.website_username}</div></td><td><span className={`lf-status lf-status-${item.status}`}>{frameStatusLabel[item.status]}</span></td><td><span className="lf-admin-meta">{frameNotificationLabel[item.notification_status]}</span></td><td className="lf-admin-meta">{frameDate(item.created_at)}</td></tr>)}</tbody></table></div> : !error && <p className="lf-empty">Không có yêu cầu phù hợp.</p>}
    {(offset > 0 || hasMore) && <div className="lf-pagination"><button className="lf-button" disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - 10))}>Trang trước</button><span>Trang {Math.floor(offset / 10) + 1}</span><button className="lf-button" disabled={!hasMore || loading} onClick={() => setOffset(offset + 10)}>Trang sau</button></div>}
    <ModalPortal isOpen={selectedId !== null} onClose={close} dismissible={!acting} className="lf-root lf-modal" ariaLabel="Chi tiết yêu cầu khung">
      <div className="lf-root lf-modal-body"><div className="lf-heading"><h3>{detail?.request_code ?? `Yêu cầu #${selectedId}`}</h3><button className="lf-icon-button" aria-label="Đóng chi tiết yêu cầu" disabled={acting} onClick={close}><X size={20}/></button></div>
        {detailError && <div role="alert" className="lf-error">{detailError}<button className="lf-button" onClick={() => void loadDetail()}>Thử tải lại</button></div>}
        {!detail && !detailError && <p role="status">Đang tải chi tiết…</p>}
        {detail && <><div className="lf-preview"><img src={detail.image_url} alt={detail.frame_name_snapshot}/></div><dl className="lf-review"><div><dt>Khung</dt><dd>{detail.frame_name_snapshot}</dd></div><div><dt>Tài khoản Locket</dt><dd>{formatLocketRecipient(detail.locket_username)} <button className="lf-icon-button" aria-label="Sao chép tài khoản Locket" onClick={() => void copyRecipient()}><Copy size={13}/></button></dd></div><div><dt>Tài khoản website</dt><dd>{detail.website_username}</dd></div><div><dt>Trạng thái</dt><dd><span className={`lf-status lf-status-${detail.status}`}>{frameStatusLabel[detail.status]}</span></dd></div></dl>{copied && <p role="status" className="lf-muted">Đã sao chép tài khoản.</p>}<div className="lf-admin-meta">Tạo: {frameDate(detail.created_at)}<br/>Cập nhật: {frameDate(detail.updated_at)}{detail.admin_note && <p>Ghi chú admin: {detail.admin_note}</p>}</div>
          {['pending', 'processing'].includes(detail.status) && !retryReview && <><label className="lf-field lf-admin-note">{rejecting ? 'Lý do từ chối (bắt buộc)' : 'Ghi chú xử lý (không bắt buộc)'}<textarea maxLength={500} rows={3} value={note} disabled={acting} onChange={event => setNote(event.target.value)}/></label><div className="lf-actions">{rejecting ? <><button className="lf-button" disabled={acting} onClick={() => setRejecting(false)}>Quay lại</button><button className="lf-button lf-danger" disabled={acting || note.trim().length < 5} onClick={() => void perform('reject')}>Xác nhận từ chối</button></> : <><button className="lf-button lf-danger" disabled={acting} onClick={() => {setRejecting(true); setActionError('');}}>Từ chối yêu cầu</button>{detail.status === 'pending' && <button className="lf-button lf-primary" disabled={acting} onClick={() => void perform('start')}>{acting && <Loader2 size={14} className="animate-spin"/>}Bắt đầu xử lý</button>}{detail.status === 'processing' && <button className="lf-button lf-primary" disabled={acting} onClick={() => void perform('complete')}>Đánh dấu hoàn thành</button>}</>}</div></>}
          <section className="lf-history"><h3>Thông báo Telegram</h3><p className="lf-admin-meta">{frameNotificationLabel[detail.notification_status]}{detail.telegram_message_id ? ` · Tin nhắn #${detail.telegram_message_id}` : ''}</p>{['failed', 'unclear', 'skipped'].includes(detail.notification_status) && (!retryReview ? <button className="lf-button" disabled={acting} onClick={() => {setRetryReview(true); setRejecting(false); setActionError('');}}>Gửi lại thông báo</button> : <><p className="lf-notice">Kiểm tra nhóm Telegram trước khi gửi lại để tránh thông báo trùng.</p>{detail.notification_status === 'unclear' && <label className="lf-check"><input type="checkbox" checked={confirmUnclear} disabled={acting} onChange={event => setConfirmUnclear(event.target.checked)}/>Tôi đã kiểm tra Telegram và xác nhận cần gửi lại thông báo chưa rõ kết quả.</label>}<div className="lf-actions"><button className="lf-button" disabled={acting} onClick={() => {setRetryReview(false); setConfirmUnclear(false);}}>Hủy gửi lại</button><button className="lf-button lf-primary" disabled={acting || (detail.notification_status === 'unclear' && !confirmUnclear)} onClick={() => void perform('retry')}>Xác nhận gửi lại</button></div></>)}</section>
        </>}
        {actionError && <p role="alert" className="lf-error">{actionError}</p>}
      </div>
    </ModalPortal>
  </section>;
};
