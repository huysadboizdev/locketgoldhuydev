import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck, Tv } from 'lucide-react';
import { ApiError } from '../../api/client';
import { cancelNetflixPayment, createNetflixPayment, fetchNetflixOrder, fetchNetflixOrders, fetchNetflixPaymentStatus, fetchNetflixProducts, purchaseNetflixWithCoin } from '../../api/netflix';
import type { NetflixOrder, NetflixPayment, NetflixProduct } from '../../types/netflix';

interface Props { onBalanceChanged: () => void; }

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;
const ACTIVE_PAYMENT_STATUSES = ['pending', 'underpaid', 'review_needed'];
const statusLabel: Record<string, string> = {
  awaiting_payment: 'Chờ thanh toán', queued: 'Đang xếp hàng', processing: 'Đang lấy key', completed: 'Đã giao key',
  failed: 'Giao key thất bại', awaiting_reconciliation: 'Đang đối soát', refund_pending: 'Chờ hoàn tiền', refunded: 'Đã hoàn tiền', cancelled: 'Đã hủy',
};
const newIdempotencyKey = () => globalThis.crypto?.randomUUID?.() ?? `web_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
const PAGE_SIZE = 30;
type PurchaseAttempt = {product: NetflixProduct; method: 'coin' | 'qr'; key: string};
const activePayment = (order: NetflixOrder) => order.status === 'awaiting_payment' && order.payment
  && ACTIVE_PAYMENT_STATUSES.includes(order.payment.status) && order.payment.expires_at > Date.now() / 1000
  ? order.payment : null;

export const NetflixStore: React.FC<Props> = ({ onBalanceChanged }) => {
  const [products, setProducts] = useState<NetflixProduct[]>([]);
  const [storeEnabled, setStoreEnabled] = useState(false);
  const [orders, setOrders] = useState<NetflixOrder[]>([]);
  const [selected, setSelected] = useState<NetflixOrder | null>(null);
  const [payment, setPayment] = useState<NetflixPayment | null>(null);
  const [paymentTimeLeft, setPaymentTimeLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [pendingAttempt, setPendingAttempt] = useState<PurchaseAttempt | null>(null);
  const [detailRetryId, setDetailRetryId] = useState<number | null>(null);
  const knownStatuses = useRef<Record<number, string>>({});
  const balanceCallback = useRef(onBalanceChanged);
  balanceCallback.current = onBalanceChanged;
  const pageRef = useRef(0);
  const historyGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const detailRequest = useRef(0);
  const selectedId = useRef<number | null>(null);
  const paymentRef = useRef<NetflixPayment | null>(null);
  const paymentOrderId = useRef<number | null>(null);
  const restorePayment = useRef(true);
  const attemptRef = useRef<PurchaseAttempt | null>(null);
  const purchaseInFlight = useRef(false);

  const trackPayment = useCallback((next: NetflixPayment | null, orderId: number | null = null) => {
    paymentRef.current = next;
    paymentOrderId.current = next ? orderId : null;
    setPayment(next);
  }, []);

  const changePage = (next: number) => {
    pageRef.current = next;
    historyGeneration.current++;
    setLoading(true);
    setPage(next);
  };

  const refresh = useCallback(async () => {
    const requestedPage = pageRef.current;
    const generation = ++historyGeneration.current;
    const [catalog, history] = await Promise.all([fetchNetflixProducts(), fetchNetflixOrders(PAGE_SIZE, requestedPage * PAGE_SIZE)]);
    if (generation !== historyGeneration.current || requestedPage !== pageRef.current) return;
    setProducts(catalog.data.products);
    setStoreEnabled(catalog.data.enabled);
    setOrders(history.items);
    setTotal(history.total);
    const lastPage = Math.max(0, Math.ceil(history.total / PAGE_SIZE) - 1);
    if (requestedPage > lastPage) {
      pageRef.current = lastPage;
      setPage(lastPage);
    }
    const refundedBalance = history.items.some((order) => order.status === 'refunded'
      && knownStatuses.current[order.id] !== 'refunded');
    if (refundedBalance) balanceCallback.current();
    Object.assign(knownStatuses.current, Object.fromEntries(history.items.map((order) => [order.id, order.status])));
    if (restorePayment.current && requestedPage === 0) {
      restorePayment.current = false;
      const pending = history.items.find((order) => activePayment(order));
      if (!paymentRef.current && pending) trackPayment(activePayment(pending), pending.id);
    }
    const tracked = history.items.find((order) => order.id === paymentOrderId.current);
    if (tracked && !activePayment(tracked)) trackPayment(null);
  }, [trackPayment]);

  useEffect(() => {
    let cancelled = false;
    void refresh().catch(() => {if (!cancelled) setError('Không tải được cửa hàng Netflix. Vui lòng tải lại sau.');})
      .finally(() => {if (!cancelled) setLoading(false);});
    return () => {cancelled = true; historyGeneration.current++;};
  }, [page, refresh]);

  const loadSelected = useCallback(async (id: number, generation: number) => {
    const request = ++detailRequest.current;
    const detail = await fetchNetflixOrder(id);
    if (selectedId.current !== id || generation !== selectionGeneration.current || request !== detailRequest.current) return;
    setSelected(detail.order);
    if (paymentOrderId.current === id) trackPayment(activePayment(detail.order), id);
    return detail.order;
  }, [trackPayment]);

  const updateSelectedPaymentOrder = useCallback(async (order: NetflixOrder) => {
    if (selectedId.current !== order.id) return;
    const generation = selectionGeneration.current;
    setSelected((current) => current?.id === order.id && current.status === 'awaiting_payment'
      ? {...current, ...order} : current);
    try {
      const detail = await loadSelected(order.id, generation);
      if (detail) setDetailRetryId((current) => current === order.id ? null : current);
    } catch {
      if (selectedId.current === order.id && selectionGeneration.current === generation) setDetailRetryId(order.id);
    }
  }, [loadSelected]);

  useEffect(() => {
    if (!selected || (!['queued', 'processing', 'awaiting_reconciliation'].includes(selected.status)
      && detailRetryId !== selected.id)) return;
    const id = selected.id;
    const generation = selectionGeneration.current;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const detail = await loadSelected(id, generation);
        if (detail) setDetailRetryId((current) => current === id ? null : current);
      } catch { /* Keep the last confirmed detail on temporary failure. */ }
      if (!cancelled) timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 5000);
    return () => {cancelled = true; clearTimeout(timer);};
  }, [selected?.id, selected?.status, detailRetryId, loadSelected]);

  useEffect(() => () => {selectedId.current = null; selectionGeneration.current++;}, []);

  useEffect(() => {
    if (!orders.some((o) => ['queued', 'processing'].includes(o.status))) return;
    const timer = window.setInterval(() => { void refresh().catch(() => undefined); }, 5000);
    return () => window.clearInterval(timer);
  }, [orders, refresh]);

  useEffect(() => {
    if (!payment) {
      setPaymentTimeLeft(null);
      return;
    }
    if (!ACTIVE_PAYMENT_STATUSES.includes(payment.status)) {
      trackPayment(null);
      setPaymentTimeLeft(null);
      if (['expired', 'cancelled'].includes(payment.status)) setMessage('');
      return;
    }

    let expiryRequested = false;
    const checkExpiry = () => {
      const secondsLeft = Math.max(0, Math.ceil(payment.expires_at - Date.now() / 1000));
      setPaymentTimeLeft(secondsLeft);
      if (secondsLeft === 0 && !expiryRequested) {
        expiryRequested = true;
        trackPayment(null);
        setPaymentTimeLeft(null);
        setMessage('');
        void fetchNetflixPaymentStatus(payment.payment_code)
          .then(async (result) => {
            if (paymentRef.current && paymentRef.current.payment_id !== payment.payment_id) return;
            if (result.payment.status === 'paid') setMessage('Đã nhận thanh toán. Đơn đang lấy key.');
            await updateSelectedPaymentOrder(result.order);
            await refresh();
          })
          .catch(() => undefined);
      }
    };

    checkExpiry();
    const timer = window.setInterval(checkExpiry, 1000);
    return () => window.clearInterval(timer);
  }, [payment?.payment_id, payment?.expires_at, payment?.status, refresh, trackPayment, updateSelectedPaymentOrder]);

  useEffect(() => {
    if (!payment || !ACTIVE_PAYMENT_STATUSES.includes(payment.status)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await fetchNetflixPaymentStatus(payment.payment_code);
        if (cancelled || paymentRef.current?.payment_id !== payment.payment_id) return;
        if (result.order.status !== 'awaiting_payment') {
          trackPayment(null);
          if (['queued', 'processing', 'completed'].includes(result.order.status)) setMessage('Đã nhận thanh toán. Đơn đang lấy key.');
          await updateSelectedPaymentOrder(result.order);
          await refresh();
          return;
        }
        if (result.payment.status !== 'pending') {
          const isExpired = ['expired', 'cancelled'].includes(result.payment.status);
          trackPayment(isExpired || result.payment.status === 'paid' ? null : {...payment, status: result.payment.status}, result.order.id);
          setMessage(isExpired ? '' : result.payment.status === 'paid'
            ? 'Đã nhận thanh toán. Đơn đang lấy key.'
            : 'Trạng thái thanh toán đã được cập nhật.');
          await refresh();
        }
      } catch { /* temporary status check failures are retried on next poll */ }
      if (!cancelled) timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 5000);
    return () => {cancelled = true; clearTimeout(timer);};
  }, [payment?.payment_id, payment?.status, refresh, trackPayment, updateSelectedPaymentOrder]);

  const showError = (reason: unknown) => {
    if (reason instanceof ApiError && reason.data?.error_code === 'INSUFFICIENT_COIN_BALANCE') {
      setError('Số dư Coin chưa đủ. Bạn có thể nạp ví hoặc chọn thanh toán VietQR.');
    } else if (reason instanceof ApiError && reason.data?.error_code === 'OUT_OF_STOCK') {
      setError('Gói vừa hết key. Danh mục sẽ được cập nhật sau khi đồng bộ.');
    } else {
      setError('Không thể tạo đơn lúc này. Vui lòng thử lại sau.');
    }
  };

  const buy = async (product: NetflixProduct, method: 'coin' | 'qr') => {
    if (purchaseInFlight.current) return;
    if (attemptRef.current && (attemptRef.current.product.plan !== product.plan || attemptRef.current.method !== method)) return;
    purchaseInFlight.current = true;
    const attempt = attemptRef.current ?? {product, method, key: newIdempotencyKey()};
    attemptRef.current = attempt;
    setBusyPlan(product.plan); setError(''); setMessage(''); trackPayment(null); setSelected(null);
    setDetailRetryId(null);
    selectedId.current = null;
    selectionGeneration.current++;
    let created: NetflixOrder;
    try {
      if (method === 'coin') {
        const result = await purchaseNetflixWithCoin(product.plan, attempt.key);
        created = result.order;
        setMessage('Đã tạo đơn. Key sẽ xuất hiện tại đây sau khi nhà cung cấp xác nhận.');
        balanceCallback.current();
      } else {
        const result = await createNetflixPayment(product.plan, attempt.key);
        created = result.order;
        trackPayment(activePayment({...created, payment: result.payment}), created.id);
        restorePayment.current = false;
        setMessage(created.status === 'awaiting_payment' ? 'Quét mã VietQR hoặc chuyển đúng số tiền và nội dung bên dưới.' : 'Đã nhận thanh toán. Đơn đang lấy key.');
      }
      attemptRef.current = null;
      setPendingAttempt(null);
      selectedId.current = created.id;
      const generation = ++selectionGeneration.current;
      setSelected(created);
      if (pageRef.current !== 0) changePage(0);
      try {
        await Promise.all([refresh(), loadSelected(created.id, generation)]);
      } catch {setError('Đã tạo đơn, chưa tải được chi tiết. Vui lòng làm mới lịch sử.');}
    } catch (reason) {
      const uncertain = !(reason instanceof ApiError) || reason.status === 0 || reason.status === 408 || reason.status >= 500;
      if (uncertain) setPendingAttempt(attempt);
      else {attemptRef.current = null; setPendingAttempt(null);}
      showError(reason);
    } finally {purchaseInFlight.current = false; setBusyPlan(null);}
  };

  const openOrder = async (order: NetflixOrder) => {
    setError('');
    setDetailRetryId(null);
    selectedId.current = order.id;
    const generation = ++selectionGeneration.current;
    setSelected(order);
    try {
      const detail = await loadSelected(order.id, generation);
      if (detail) trackPayment(activePayment(detail), order.id);
    }
    catch {if (generation === selectionGeneration.current) setError('Không tải được thông tin đơn hàng.');}
  };

  const copyKey = async () => {
    if (!selected?.key) return;
    try {
      await navigator.clipboard.writeText(selected.key);
      setCopied(true); window.setTimeout(() => setCopied(false), 1800);
    } catch { setError('Trình duyệt chưa cho phép sao chép. Hãy chọn và sao chép key thủ công.'); }
  };

  const cancelPayment = async () => {
    if (!payment) return;
    const cancellingPaymentId = payment.payment_id;
    try {
      await cancelNetflixPayment(payment.payment_code);
      if (paymentRef.current?.payment_id === cancellingPaymentId) {trackPayment(null); setMessage('');}
      await refresh();
    } catch {
      if (paymentRef.current?.payment_id === cancellingPaymentId) setError('Không thể hủy yêu cầu thanh toán này.');
    }
  };

  return <div className="space-y-6">
    <section className="overflow-hidden rounded-3xl border border-red-500/20 bg-gradient-to-br from-zinc-950 via-zinc-900 to-red-950 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-red-300/20 bg-red-500/10 px-3 py-1 text-[11px] font-bold text-red-200"><Tv className="h-3.5 w-3.5" /> CỬA HÀNG KEY RIÊNG</div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Netflix</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-300">Chọn gói Netflix, thanh toán bằng Coin hoặc VietQR. Mỗi đơn giao một key để bạn tự nhập tại trang kích hoạt.</p>
        </div>
        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-zinc-200"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Key được mã hóa khi lưu</div>
      </div>
    </section>

    <section className="rounded-2xl border border-zinc-200 bg-white/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/60 sm:p-5">
      <h2 className="text-base font-extrabold">Cách mua và kiểm tra key</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">Bước 1 · Chọn gói</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">Chọn thời hạn Netflix rồi thanh toán bằng Coin hoặc VietQR. Mỗi đơn gồm một key.</p>
        </article>
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">Bước 2 · Nhận key</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">Theo dõi trạng thái trong lịch sử đơn. Key sẽ hiện tại chi tiết đơn sau khi nhà cung cấp giao.</p>
        </article>
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">Bước 3 · Kiểm tra key</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">Sao chép key, mở <a href="https://dichvuchat.com/" target="_blank" rel="noopener noreferrer" className="font-bold text-red-600 underline underline-offset-2">dichvuchat.com</a>, nhập key vào trang và làm theo hướng dẫn để kiểm tra hoặc kích hoạt.</p>
        </article>
      </div>
    </section>

    {message && <p role="status" className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    {pendingAttempt && <div className="rounded-2xl border border-amber-500/25 p-4 text-sm"><p>Chưa xác định được kết quả lần mua trước. Hãy kiểm tra lại giao dịch đó trước khi mua thêm.</p><button type="button" disabled={!!busyPlan} onClick={() => void buy(pendingAttempt.product, pendingAttempt.method)} className="mt-3 rounded-xl bg-amber-500 px-4 py-2 font-bold text-zinc-950 disabled:opacity-50">Thử lại đơn đang chờ xác nhận</button></div>}

    {payment && paymentTimeLeft !== null && paymentTimeLeft > 0 && <section className="grid gap-5 rounded-3xl border border-amber-500/25 bg-amber-50/70 p-5 dark:bg-amber-950/15 sm:grid-cols-[200px_1fr]">
      {payment.qr_url && <img src={payment.qr_url} alt="Mã VietQR thanh toán đơn Netflix" className="mx-auto w-48 rounded-2xl bg-white p-2" />}
      <div className="space-y-3 text-sm">
        <h2 className="text-lg font-bold">Thanh toán VietQR</h2>
        <p>Số tiền: <strong>{money(payment.amount_vnd)}</strong></p>
        <p>Nội dung chuyển khoản: <code className="rounded bg-white px-2 py-1 font-bold text-zinc-900 dark:bg-zinc-900 dark:text-white">{payment.transfer_code}</code></p>
        <p className="text-xs text-amber-800 dark:text-amber-300">Mã hết hạn sau <strong>{Math.floor(paymentTimeLeft / 60)}:{String(paymentTimeLeft % 60).padStart(2, '0')}</strong>.</p>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">Trang sẽ tự kiểm tra thanh toán. Sau khi xác nhận, key sẽ xuất hiện trong lịch sử đơn.</p>
        {payment.status === 'pending' && <button type="button" onClick={() => void cancelPayment()} className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-bold hover:bg-white dark:border-zinc-700 dark:hover:bg-zinc-900">Hủy yêu cầu</button>}
      </div>
    </section>}

    {selected && <section className="rounded-3xl border border-emerald-500/25 bg-emerald-50/70 p-5 dark:bg-emerald-950/15">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">{statusLabel[selected.status] || selected.status}</p><h2 className="mt-1 text-lg font-bold">{selected.plan_name_snapshot}</h2><p className="mt-1 text-xs text-zinc-500">Mã đơn {selected.order_code}</p></div>
        <button type="button" onClick={() => {selectedId.current = null; selectionGeneration.current++; setSelected(null); setDetailRetryId(null);}} className="text-xs font-bold text-zinc-500 hover:text-zinc-900 dark:hover:text-white">Đóng</button>
      </div>
      {selected.key ? <div className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/20 bg-white p-3 dark:bg-zinc-900"><code className="min-w-0 flex-1 break-all text-sm font-bold tracking-wide">{selected.key}</code><button type="button" onClick={() => void copyKey()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Đã sao chép' : 'Sao chép key'}</button></div>
        <a href={selected.activation_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white hover:bg-red-700">Mở trang nhập key <ExternalLink className="h-4 w-4" /></a>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">Sao chép key, mở dichvuchat.com và nhập vào trang để kiểm tra hoặc kích hoạt theo hướng dẫn ở đó. Key không được gắn vào đường dẫn.</p>
      </div> : <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-300">{['cancelled', 'refunded', 'refund_pending', 'failed'].includes(selected.status) ? `Trạng thái đơn: ${statusLabel[selected.status]}.` : 'Đơn đang được xử lý. Bạn có thể để trang mở, hệ thống sẽ tự cập nhật trạng thái.'}</p>}
    </section>}

    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3"><div><h2 className="text-lg font-extrabold">Chọn gói Netflix</h2><p className="mt-1 text-xs text-zinc-500">Giá bán và tồn kho được quản lý riêng cho cửa hàng Netflix.</p></div><button type="button" onClick={() => {setLoading(true); const id = selectedId.current; void Promise.all([refresh(), id ? loadSelected(id, selectionGeneration.current) : Promise.resolve()]).catch(() => setError('Không thể tải lại danh mục.')).finally(() => setLoading(false));}} aria-label="Làm mới danh mục" className="rounded-xl border border-zinc-200 p-2 text-zinc-500 hover:text-zinc-900 dark:border-zinc-800 dark:hover:text-white"><RefreshCw className="h-4 w-4" /></button></div>
      {loading ? <div className="flex items-center gap-2 py-10 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Đang tải gói...</div> : products.length === 0 ? <div className="rounded-2xl border border-dashed border-zinc-300 p-7 text-center text-sm text-zinc-500 dark:border-zinc-700">{!storeEnabled ? 'Cửa hàng Netflix đang tạm đóng. Vui lòng quay lại sau.' : 'Hiện chưa có gói Netflix đang mở bán hoặc kho đã hết. Vui lòng quay lại sau.'}</div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {products.map((product) => <article key={product.plan} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">Netflix</p><h3 className="mt-1 font-bold">{product.name}</h3></div><span className="rounded-full bg-zinc-100 px-2 py-1 text-[10px] text-zinc-500 dark:bg-zinc-800">Còn {product.stock}</span></div>
          <p className="mt-3 text-2xl font-black">{money(product.price)}</p>
          <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" disabled={!!busyPlan || !!pendingAttempt} onClick={() => void buy(product, 'coin')} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-extrabold text-zinc-950 disabled:opacity-50">{busyPlan === product.plan ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}Mua bằng Coin</button><button type="button" disabled={!!busyPlan || !!pendingAttempt} onClick={() => void buy(product, 'qr')} className="min-h-11 rounded-xl border border-zinc-300 px-3 text-xs font-bold hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">VietQR</button></div>
        </article>)}
      </div>}
    </section>

    <section className="space-y-3">
      <h2 className="text-lg font-extrabold">Lịch sử đơn Netflix</h2>
      {orders.length === 0 ? <p className="rounded-2xl bg-zinc-100/70 p-4 text-sm text-zinc-500 dark:bg-zinc-900">Đơn mua key sẽ hiển thị ở đây.</p> : <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
        {orders.map((order) => <button key={order.id} type="button" onClick={() => void openOrder(order)} className="flex w-full items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 text-left last:border-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/70"><span className="min-w-0"><span className="block truncate text-sm font-bold">{order.plan_name_snapshot}</span><span className="mt-1 block text-[11px] text-zinc-500">{order.order_code} · {new Date(order.created_at * 1000).toLocaleString('vi-VN')}</span></span><span className="shrink-0 text-right"><span className="block text-xs font-bold">{statusLabel[order.status]}</span><span className="text-[11px] text-zinc-500">{money(order.amount_vnd)}</span></span></button>)}
      </div>}
      <nav aria-label="Phân trang đơn Netflix" className="flex items-center justify-between gap-3 text-xs">
        <span>Trang {page + 1}/{Math.max(1, Math.ceil(total / PAGE_SIZE))} · {total} đơn</span>
        <div className="flex gap-2"><button type="button" aria-label="Trang trước" disabled={page === 0} onClick={() => changePage(page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Trang trước</button><button type="button" aria-label="Trang sau" disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => changePage(page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Trang sau</button></div>
      </nav>
    </section>
  </div>;
};
