import React, {useCallback, useEffect, useRef, useState} from 'react';
import {RefreshCw, RotateCcw, Search} from 'lucide-react';
import {ApiError} from '../../api/client';
import {fetchAdminNetflixOrders, reconcileAdminNetflixOrder, refundAdminNetflixOrder, retryAdminNetflixOrder} from '../../api/netflix';
import type {AdminNetflixOrder} from '../../api/netflix';
import {AdminPagination} from '../../components/admin/AdminPagination';
import {useAdminRefresh} from '../../hooks/useAdminRefresh';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {AdminStatusBadge} from '../../components/admin/AdminStatusBadge';
const money = (value: number | null) => value == null ? '—' : `${value.toLocaleString('vi-VN')} ₫`;
const PAGE_SIZE = 30;

export const AdminKeyOrders: React.FC<{order?: AdminNetflixOrder; onChanged?: () => Promise<void>; actionsOnly?: boolean; disabled?: boolean}> = ({order, onChanged, actionsOnly = false, disabled = false}) => {
  const [orders, setOrders] = useState<AdminNetflixOrder[]>(order ? [order] : []);
  const controlled = useRef({order, onChanged});
  controlled.current = {order, onChanged};
  useEffect(() => {if (order) setOrders([order]);}, [order]);
  const [refundRefs, setRefundRefs] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const pageRef = useRef(0);
  const requestGeneration = useRef(0);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    if (!mounted.current) return;
    if (controlled.current.order) {await controlled.current.onChanged?.(); return;}
    const generation = ++requestGeneration.current;
    const requestedPage = pageRef.current;
    const history = await fetchAdminNetflixOrders(PAGE_SIZE, requestedPage * PAGE_SIZE);
    if (!mounted.current || generation !== requestGeneration.current || requestedPage !== pageRef.current) return;
    setOrders(history.items);
    setTotal(history.total);
    const lastPage = Math.max(0, Math.ceil(history.total / PAGE_SIZE) - 1);
    if (requestedPage > lastPage) {pageRef.current = lastPage; setPage(lastPage);}
  }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    setLoading(true);
    if (controlled.current.order) {setLoading(false); return () => {mounted.current = false; requestGeneration.current++;};}
    void refresh().catch(() => {if (!cancelled) setError('Không tải được đơn Netflix và Locket. Vui lòng thử làm mới.');})
      .finally(() => {if (!cancelled) setLoading(false);});
    return () => {cancelled = true; mounted.current = false; requestGeneration.current++;};
  }, [page, refresh]);
  useAdminRefresh(async () => {
    if (controlled.current.order) return;
    setError('');
    try {await refresh();} catch {if (mounted.current) setError('Không tải được đơn Netflix và Locket. Vui lòng thử làm mới.');}
  });
  useLiveRefresh(() => refresh(), 8_000, !order);

  const run = async (label: string, action: () => Promise<unknown>, success: string) => {
    if (disabled || busy) return;
    setBusy(label); setError(''); setMessage('');
    try { await action(); await refresh(); setMessage(success); }
    catch (reason) { setError(reason instanceof ApiError ? `Thao tác thất bại: ${reason.message}` : 'Thao tác thất bại.'); }
    finally { setBusy(''); }
  };

  const reconcile = (order: AdminNetflixOrder) => void run(`reconcile:${order.id}`, () => reconcileAdminNetflixOrder(order.id), 'Đã kiểm tra lại đơn với nhà cung cấp.');
  const retry = (order: AdminNetflixOrder) => void run(`retry:${order.id}`, () => retryAdminNetflixOrder(order.id), 'Đã đưa đơn trở lại hàng đợi.');
  const refund = (order: AdminNetflixOrder) => {
    const reference = (refundRefs[order.id] || '').trim();
    if (reference.length < 3) { setError(`Nhập mã giao dịch hoàn VietQR cho đơn ${order.order_code}.`); return; }
    void run(`refund:${order.id}`, () => refundAdminNetflixOrder(order.id, reference), 'Đã ghi nhận hoàn tiền và lưu audit.');
  };

  if (actionsOnly && order) return <div className="space-y-2">
    {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    {message && <p role="status" className="text-xs text-emerald-600">{message}</p>}
    <OrderRow order={order} busy={busy || (disabled ? 'loading' : '')} hideSummary refundRef={refundRefs[order.id] || ''} setRefundRef={(value) => setRefundRefs((prev) => ({...prev,[order.id]:value}))}
      onReconcile={() => reconcile(order)} onRetry={() => retry(order)} onRefund={() => refund(order)} />
  </div>;

  return <div className="admin-page space-y-4">
    {message && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-600 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-600 dark:text-rose-300">{error}</p>}
    {loading && <p className="text-xs text-zinc-500">Đang tải đơn...</p>}
    <section className="space-y-3">
      <div className="flex items-center justify-between"><div><h3 className="text-sm font-bold text-white">Đơn mua và đối soát</h3><p className="mt-1 text-[11px] text-zinc-500">Không hiển thị key hoặc thông tin xác thực ở trang quản trị.</p></div>{!order && <button type="button" onClick={() => void refresh().catch(() => setError('Không tải được đơn key.'))} title="Làm mới đơn" className="rounded-lg border border-zinc-700 p-2 text-zinc-400 hover:text-white"><RefreshCw className="h-4 w-4" /></button>}</div>
      {orders.length === 0 ? <p className="rounded-xl bg-zinc-900 p-4 text-xs text-zinc-500">Chưa có đơn key.</p> : <div className="space-y-2">
        {orders.map((order) => <OrderRow key={order.id} order={order} busy={busy || (disabled ? 'loading' : '')} refundRef={refundRefs[order.id] || ''} setRefundRef={(value) => setRefundRefs((prev) => ({...prev,[order.id]:value}))} onReconcile={() => reconcile(order)} onRetry={() => retry(order)} onRefund={() => refund(order)} />)}
      </div>}
      {!order && <AdminPagination page={page + 1} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} total={total} pageSize={PAGE_SIZE} itemLabel="đơn" onPageChange={(next) => {pageRef.current = next - 1; requestGeneration.current++; setPage(next - 1);}} />}
    </section>
  </div>;
};

function OrderRow({order,busy,refundRef,setRefundRef,onReconcile,onRetry,onRefund,hideSummary = false}:{order:AdminNetflixOrder;busy:string;refundRef:string;setRefundRef:(value:string)=>void;onReconcile:()=>void;onRetry:()=>void;onRefund:()=>void;hideSummary?:boolean}) {
  return <article className={hideSummary ? '' : 'rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:flex sm:items-center sm:justify-between sm:gap-4'}>
    {!hideSummary && <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-xs text-white">{order.order_code}</strong><AdminStatusBadge status={order.status} kind="key" /></div><p className="mt-1 truncate text-xs text-zinc-300">{order.product_type === 'locket' ? 'Locket Gold key' : 'Netflix'} · {order.username} · {order.plan_name_snapshot} · {money(order.amount_vnd)}</p><p className="mt-1 break-all text-[10px] text-zinc-500">Request ID: {order.provider_request_id}{order.provider_trans_id ? ` · Trans ID: ${order.provider_trans_id}` : ''}</p>{order.error_code && <p className="mt-1 text-[10px] text-rose-300">{order.error_code}: {order.error_message}</p>}</div>}
    {!hideSummary && order.payment_review && <div className="mt-2 rounded-lg border border-amber-500/30 p-3 text-xs text-amber-200"><p className="font-bold">Có nhiều khoản thanh toán cho cùng đơn, cần đối soát.</p>{order.payment_review.payments.map((payment) => <p key={payment.id} className="mt-1 break-all">#{payment.id} · {payment.payment_code} · {money(payment.amount_vnd)} · {payment.bank_transaction_id || 'Chưa có mã ngân hàng'}</p>)}</div>}
    <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-0">
      {order.status === 'awaiting_reconciliation' && <><button type="button" disabled={!!busy} onClick={onReconcile} className="rounded-lg border border-sky-500/30 px-2.5 py-2 text-[10px] font-bold text-sky-300 disabled:opacity-50"><Search className="mr-1 inline h-3 w-3" />Đối soát</button><button type="button" disabled={!!busy} onClick={onRetry} className="rounded-lg border border-amber-500/30 px-2.5 py-2 text-[10px] font-bold text-amber-300 disabled:opacity-50"><RotateCcw className="mr-1 inline h-3 w-3" />Thử lại</button></>}
      {order.status === 'refund_pending' && order.payment_method === 'qr' && <><input aria-label="Mã giao dịch hoàn tiền" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} placeholder="Mã giao dịch hoàn tiền" className="min-h-9 w-48 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-[10px] text-white" /><button type="button" disabled={!!busy} onClick={onRefund} className="rounded-lg bg-emerald-600 px-2.5 py-2 text-[10px] font-bold text-white disabled:opacity-50">Đã hoàn VietQR</button></>}
    </div>
  </article>;
}
