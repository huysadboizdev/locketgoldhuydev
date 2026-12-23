import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, RefreshCw, ShieldCheck, Tv } from 'lucide-react';
import { KeyDeliveryActions } from '../../components/KeyDeliveryActions';
import {KeyProductCard, type KeyCatalogState} from './KeyProductCard';
import {usePackageCouponOffers, refreshPackageCouponOffers} from '../../features/packageCoupons/usePackageCouponOffers';
import {useKeyCouponSelection,type AppliedCoupon} from '../../features/packageCoupons/useKeyCouponSelection';
import { ApiError } from '../../api/client';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import { cancelNetflixPayment, createNetflixPayment, fetchNetflixOrder, fetchNetflixOrders, fetchNetflixPaymentStatus, fetchNetflixProducts, purchaseNetflixWithCoin } from '../../api/netflix';
import type { KeyProductType, NetflixOrder, NetflixPayment, NetflixProduct } from '../../types/netflix';
import {useCheckoutReview} from '../../features/checkoutReview/useCheckoutReview';
import {useSeasonalCheckoutLock} from '../../features/seasonal/SeasonalProvider';
import {PurchaseReviewDialog} from '../../features/checkoutReview/PurchaseReviewDialog';
import type {PurchaseExecution} from '../../features/checkoutReview/types';
import {useGuideAnchor, useGuideProgress} from '../../features/purchaseGuide/PurchaseGuideProvider';
import {HistoryPagination, type HistoryPageSize} from '../../components/common/HistoryPagination';

interface Props {
  userId?: number | null;
  onCouponApplied?: (quote:AppliedCoupon)=>void;
  onBalanceChanged: () => void;
  productType?: KeyProductType;
  embedded?: boolean;
  renderCatalog?: (catalog: KeyCatalogState) => React.ReactNode;
  historyOnly?: boolean;
  onGoToOrders?: () => void;
  refreshVersion?: number;
  detailOnly?: boolean;
  detailOrder?: NetflixOrder;
  onCloseDetail?: () => void;
}

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;
const ACTIVE_PAYMENT_STATUSES = ['pending', 'underpaid', 'review_needed'];
const statusLabel: Record<string, string> = {
  awaiting_payment: 'Chờ thanh toán', queued: 'Đang xếp hàng', processing: 'Đang lấy key', completed: 'Đã giao key',
  failed: 'Giao key thất bại', awaiting_reconciliation: 'Đang đối soát', refund_pending: 'Chờ hoàn tiền', refunded: 'Đã hoàn tiền', cancelled: 'Đã hủy',
};
const newIdempotencyKey = () => globalThis.crypto?.randomUUID?.() ?? `web_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
type PurchaseAttempt = {product: NetflixProduct; method: 'coin' | 'qr'; key: string; reviewToken: string; couponCode?: string};
const orderProduct = (order: NetflixOrder): KeyProductType => order.product_type || 'netflix';
const inSection = (order: NetflixOrder, productType?: KeyProductType) => !productType || orderProduct(order) === productType;
const activePayment = (order: NetflixOrder) => order.status === 'awaiting_payment' && order.payment
  && ACTIVE_PAYMENT_STATUSES.includes(order.payment.status) && order.payment.expires_at > Date.now() / 1000
  ? order.payment : null;

export const NetflixStore: React.FC<Props> = ({ userId, onCouponApplied, onBalanceChanged, productType, embedded = false, renderCatalog,
  historyOnly = false, onGoToOrders, refreshVersion = 0, detailOnly = false, detailOrder, onCloseDetail }) => {
  const {offers: publicCouponOffers} = usePackageCouponOffers(userId, !historyOnly && !detailOnly);
  const [products, setProducts] = useState<NetflixProduct[]>([]);
  const [storeEnabled, setStoreEnabled] = useState(false);
  const couponSelection=useKeyCouponSelection(userId,productType,products,storeEnabled&&!historyOnly&&!detailOnly,onCouponApplied);
  const selectedCoupons=couponSelection.selectedCoupons;
  const quotedOffers=couponSelection.quotedOffers.filter(offer=>offer.show_on_catalog===false||publicCouponOffers.some(current=>current.code===offer.code&&current.plan_code===offer.plan_code));
  const couponOffers=[...quotedOffers,...publicCouponOffers.filter(offer=>!quotedOffers.some(selected=>selected.code===offer.code&&selected.plan_code===offer.plan_code))];
  const onSelectCoupon=(plan:string,code?:string)=>{void couponSelection.select(plan,code);};
  const [orders, setOrders] = useState<NetflixOrder[]>([]);
  const [selected, setSelected] = useState<NetflixOrder | null>(null);
  const [payment, setPayment] = useState<NetflixPayment | null>(null);
  const [paymentTimeLeft, setPaymentTimeLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<HistoryPageSize>(5);
  const [total, setTotal] = useState(0);
  const [historyScope, setHistoryScope] = useState(productType);
  const [paymentScope, setPaymentScope] = useState<KeyProductType>('netflix');
  const [pendingAttempt, setPendingAttempt] = useState<PurchaseAttempt | null>(null);
  const [detailRetryId, setDetailRetryId] = useState<number | null>(null);
  const knownStatuses = useRef<Record<number, string>>({});
  const balanceCallback = useRef(onBalanceChanged);
  balanceCallback.current = onBalanceChanged;
  const pageRef = useRef(0);
  const pageSizeRef = useRef<HistoryPageSize>(5);
  const historyGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const detailRequest = useRef(0);
  const selectedId = useRef<number | null>(null);
  const paymentRef = useRef<NetflixPayment | null>(null);
  const paymentRevision = useRef(0);
  const paymentOrderId = useRef<number | null>(null);
  const restorePayment = useRef(true);
  const paymentRecoveryGeneration = useRef(0);
  const paymentRecoveryPending = useRef(false);
  const attemptRef = useRef<PurchaseAttempt | null>(null);
  const purchaseInFlight = useRef(false);
  const productTypeRef = useRef(productType);
  productTypeRef.current = productType;
  const previousProductType = useRef(productType);
  const previousRefreshVersion = useRef(refreshVersion);
  const checkoutReview = useCheckoutReview(productType || 'all');
  useSeasonalCheckoutLock(!!selected || !!payment || checkoutReview.open || !!pendingAttempt);
  const productsAnchor = useGuideAnchor('keyshop.products');
  const resultAnchor = useGuideAnchor('keyshop.result');
  useGuideProgress({source: 'keyshop', product: selected ? orderProduct(selected) : productType, stage: checkoutReview.open ? 'review' : selected || payment ? 'waiting' : 'plan',
    target:selected?.status === 'completed' && selected.key && orderProduct(selected) === 'locket' ? 'keyshop.locket-activate' : undefined,
    pendingPayment: !!payment && ACTIVE_PAYMENT_STATUSES.includes(payment.status), uncertain: !!pendingAttempt,
    orderStatus: selected?.status});
  const paymentScopeRef = useRef<KeyProductType>('netflix');

  const trackPayment = useCallback((next: NetflixPayment | null, orderId: number | null = null, kind: KeyProductType = 'netflix') => {
    paymentRevision.current++;
    paymentRef.current = next;
    paymentOrderId.current = next ? orderId : null;
    paymentScopeRef.current = kind;
    setPaymentScope(kind);
    setPayment(next);
  }, []);

  const changePage = (next: number) => {
    paymentRecoveryGeneration.current++;
    if (paymentRecoveryPending.current) {restorePayment.current = true; paymentRecoveryPending.current = false;}
    pageRef.current = next;
    historyGeneration.current++;
    setLoading(true);
    setOrders([]);
    setPage(next);
  };

  const changePageSize = (size: HistoryPageSize) => {
    if (size === pageSizeRef.current) return;
    paymentRecoveryGeneration.current++;
    if (paymentRecoveryPending.current) {restorePayment.current = true; paymentRecoveryPending.current = false;}
    pageSizeRef.current = size;
    pageRef.current = 0;
    historyGeneration.current++;
    setOrders([]);
    setLoading(true);
    setPage(0);
    setPageSize(size);
  };

  const refresh = useCallback(async () => {
    if (detailOnly) return;
    const requestedProductType = productType;
    if (requestedProductType !== productTypeRef.current) return;
    const requestedPage = pageRef.current;
    const requestedPageSize = pageSizeRef.current;
    const generation = ++historyGeneration.current;
    const [catalog, history] = await Promise.all([historyOnly ? Promise.resolve(null) : fetchNetflixProducts(), requestedProductType
      ? fetchNetflixOrders(requestedPageSize, requestedPage * requestedPageSize, requestedProductType)
      : fetchNetflixOrders(requestedPageSize, requestedPage * requestedPageSize)]);
    if (generation !== historyGeneration.current || requestedPage !== pageRef.current
      || requestedPageSize !== pageSizeRef.current || requestedProductType !== productTypeRef.current) return;
    const scopedOrders = history.items.filter((order) => inSection(order, requestedProductType));
    if (catalog) {
      setProducts(catalog.data.products);
      setStoreEnabled(catalog.data.enabled);
    }
    setOrders(scopedOrders);
    setHistoryScope(requestedProductType);
    setTotal(history.total);
    const lastPage = Math.max(0, Math.ceil(history.total / requestedPageSize) - 1);
    if (requestedPage > lastPage) {
      setOrders([]);
      pageRef.current = lastPage;
      setPage(lastPage);
    }
    const refundedBalance = history.items.some((order) => order.status === 'refunded'
      && knownStatuses.current[order.id] !== 'refunded');
    if (refundedBalance) balanceCallback.current();
    Object.assign(knownStatuses.current, Object.fromEntries(history.items.map((order) => [order.id, order.status])));
    if (restorePayment.current && requestedPage === 0 && !historyOnly) {
      restorePayment.current = false;
      const pending = scopedOrders.find((order) => activePayment(order));
      if (pending && (!paymentRef.current || (requestedProductType && paymentScopeRef.current !== requestedProductType))) {
        trackPayment(activePayment(pending), pending.id, orderProduct(pending));
      } else if (!pending && history.total > requestedPageSize && (!paymentRef.current || (requestedProductType && paymentScopeRef.current !== requestedProductType))) {
        // Keep the original 30-order recovery window independent of visible rows.
        const recoveryGeneration = ++paymentRecoveryGeneration.current;
        const revision = paymentRevision.current;
        const selection = selectionGeneration.current;
        paymentRecoveryPending.current = true;
        const recovery = requestedProductType ? fetchNetflixOrders(30, 0, requestedProductType) : fetchNetflixOrders(30, 0);
        void recovery.then((result) => {
          if (recoveryGeneration !== paymentRecoveryGeneration.current || requestedProductType !== productTypeRef.current
            || requestedPageSize !== pageSizeRef.current || pageRef.current !== 0) return;
          paymentRecoveryPending.current = false;
          if (revision !== paymentRevision.current || selection !== selectionGeneration.current) return;
          const recovered = result.items.find((order) => inSection(order, requestedProductType) && activePayment(order));
          if (recovered) trackPayment(activePayment(recovered), recovered.id, orderProduct(recovered));
        }).catch(() => {
          if (recoveryGeneration === paymentRecoveryGeneration.current) {
            paymentRecoveryPending.current = false;
            restorePayment.current = true;
          }
        });
      }
    }
    const tracked = history.items.find((order) => order.id === paymentOrderId.current);
    if (tracked && !activePayment(tracked)) trackPayment(null);
  }, [trackPayment, productType, historyOnly, detailOnly]);

  useEffect(() => {
    if (previousProductType.current === productType) return;
    previousProductType.current = productType;
    paymentRecoveryGeneration.current++;
    paymentRecoveryPending.current = false;
    historyGeneration.current++;
    pageRef.current = 0;
    setPage(0);
    setOrders([]);
    setTotal(0);
    selectedId.current = null;
    selectionGeneration.current++;
    detailRequest.current++;
    setSelected(null);
    setDetailRetryId(null);
    setLoading(true);
    setMessage('');
    setError('');
    restorePayment.current = true;
  }, [productType]);

  useEffect(() => {
    let cancelled = false;
    void refresh().catch(() => {if (!cancelled) setError(historyOnly ? 'Không tải được lịch sử đơn key. Vui lòng thử làm mới.' : 'Không tải được cửa hàng key. Vui lòng tải lại sau.');})
      .finally(() => {if (!cancelled) setLoading(false);});
    return () => {
      cancelled = true;
      historyGeneration.current++;
      paymentRecoveryGeneration.current++;
      if (paymentRecoveryPending.current) {restorePayment.current = true; paymentRecoveryPending.current = false;}
    };
  }, [page, pageSize, refresh, refreshVersion, historyOnly]);

  useLiveRefresh(() => refresh(), 8_000, historyOnly && !detailOnly);

  const loadSelected = useCallback(async (id: number, generation: number) => {
    const request = ++detailRequest.current;
    const detail = await fetchNetflixOrder(id);
    if (selectedId.current !== id || generation !== selectionGeneration.current || request !== detailRequest.current) return;
    setSelected(detail.order);
    if (paymentOrderId.current === id) trackPayment(activePayment(detail.order), id, orderProduct(detail.order));
    return detail.order;
  }, [trackPayment]);

  useEffect(() => {
    if (previousRefreshVersion.current === refreshVersion) return;
    previousRefreshVersion.current = refreshVersion;
    const id = selectedId.current;
    if (!id) return;
    const generation = selectionGeneration.current;
    let cancelled = false;
    void loadSelected(id, generation)
      .then((detail) => {
        if (!cancelled && detail) {
          if (detailOnly) trackPayment(activePayment(detail), detail.id, orderProduct(detail));
          setError('');
        }
      })
      .catch(() => {
        if (!cancelled && selectedId.current === id && selectionGeneration.current === generation)
          setError('Không tải được thông tin đơn hàng. Vui lòng thử làm mới.');
      });
    return () => {cancelled = true;};
  }, [refreshVersion, loadSelected, detailOnly, trackPayment]);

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
            refreshPackageCouponOffers();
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
          refreshPackageCouponOffers();
          await updateSelectedPaymentOrder(result.order);
          await refresh();
          return;
        }
        if (result.payment.status !== 'pending') {
          const isExpired = ['expired', 'cancelled'].includes(result.payment.status);
          trackPayment(isExpired || result.payment.status === 'paid' ? null : {...payment, status: result.payment.status}, result.order.id, orderProduct(result.order));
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

  const buy = async (product: NetflixProduct, method: 'coin' | 'qr', reviewToken: string, couponCode?: string): Promise<PurchaseExecution> => {
    if (purchaseInFlight.current) return 'uncertain';
    if (attemptRef.current && (attemptRef.current.product.plan !== product.plan || attemptRef.current.method !== method || attemptRef.current.couponCode !== couponCode)) return 'uncertain';
    purchaseInFlight.current = true;
    const attempt = attemptRef.current ?? {product, method, key: newIdempotencyKey(), reviewToken, couponCode};
    attemptRef.current = attempt;
    setBusyPlan(product.plan); setError(''); setMessage(''); trackPayment(null); setSelected(null);
    setDetailRetryId(null);
    selectedId.current = null;
    selectionGeneration.current++;
    let created: NetflixOrder;
    try {
      if (method === 'coin') {
        const result = await (attempt.couponCode ? purchaseNetflixWithCoin(product.plan, attempt.key, attempt.reviewToken, attempt.couponCode) : purchaseNetflixWithCoin(product.plan, attempt.key, attempt.reviewToken));
        created = result.order;
        setMessage('Đã tạo đơn. Key sẽ xuất hiện tại đây sau khi nhà cung cấp xác nhận.');
        balanceCallback.current();
      } else {
        const result = await (attempt.couponCode ? createNetflixPayment(product.plan, attempt.key, attempt.reviewToken, attempt.couponCode) : createNetflixPayment(product.plan, attempt.key, attempt.reviewToken));
        created = result.order;
        trackPayment(activePayment({...created, payment: result.payment}), created.id, orderProduct(created));
        restorePayment.current = false;
        setMessage(created.status === 'awaiting_payment' ? 'Quét mã VietQR hoặc chuyển đúng số tiền và nội dung bên dưới.' : 'Đã nhận thanh toán. Đơn đang lấy key.');
      }
      attemptRef.current = null;
      setPendingAttempt(null);
      couponSelection.clear();
      refreshPackageCouponOffers();
      selectedId.current = created.id;
      const generation = ++selectionGeneration.current;
      setSelected(created);
      if (pageRef.current !== 0) changePage(0);
      try {
        await Promise.all([refresh(), loadSelected(created.id, generation)]);
      } catch {setError('Đã tạo đơn, chưa tải được chi tiết. Vui lòng làm mới lịch sử.');}
      return 'created';
    } catch (reason) {
      const uncertain = !(reason instanceof ApiError) || reason.status === 0 || reason.status === 408 || reason.status >= 500;
      if (uncertain) setPendingAttempt(attempt);
      else {attemptRef.current = null; setPendingAttempt(null);}
      showError(reason);
      if (!uncertain) throw reason;
      return 'uncertain';
    } finally {purchaseInFlight.current = false; setBusyPlan(null);}
  };

  const requestPurchase = (product: NetflixProduct, method: 'coin' | 'qr', couponCode?: string) => {
    if (couponSelection.checking || purchaseInFlight.current || attemptRef.current || !storeEnabled || !product.available || product.stock < 1) return;
    checkoutReview.request({source: 'keyshop', method, plan: product.plan, ...(couponCode ? {coupon_code: couponCode} : {})}, (_draft, review) => buy(product, method, review.review_token, couponCode));
  };

  const openOrder = useCallback(async (order: NetflixOrder) => {
    setError('');
    setDetailRetryId(null);
    selectedId.current = order.id;
    const generation = ++selectionGeneration.current;
    setSelected(order);
    try {
      const detail = await loadSelected(order.id, generation);
      if (detail) trackPayment(activePayment(detail), order.id, orderProduct(detail));
    }
    catch {if (generation === selectionGeneration.current) setError('Không tải được thông tin đơn hàng.');}
  }, [loadSelected, trackPayment]);

  useEffect(() => {
    if (!detailOnly || !detailOrder) return;
    void openOrder(detailOrder);
    return () => {selectedId.current = null; selectionGeneration.current++; trackPayment(null);};
  }, [detailOnly, detailOrder?.id, openOrder]);

  const cancelPayment = async () => {
    if (!payment) return;
    const cancellingPaymentId = payment.payment_id;
    try {
      await cancelNetflixPayment(payment.payment_code);
      refreshPackageCouponOffers();
      if (paymentRef.current?.payment_id === cancellingPaymentId) {trackPayment(null); setMessage('');}
      await refresh();
    } catch {
      if (paymentRef.current?.payment_id === cancellingPaymentId) setError('Không thể hủy yêu cầu thanh toán này.');
    }
  };

  // Supplier records and purchase arguments stay unchanged. Scope history before
  // pagination on the server; keep pending payment/retry state when changing views.
  const visibleProducts = productType ? products.filter((product) => product.product === productType) : products;
  const isLocketUpgrade = productType === 'locket';
  const sectionName = isLocketUpgrade ? 'Locket Gold' : productType === 'netflix' ? 'Netflix' : 'Netflix & Locket Gold';
  const visibleOrders = historyScope === productType ? orders.filter((order) => inSection(order, productType)) : [];
  const visibleTotal = historyScope === productType ? total : 0;
  const visiblePage = historyScope === productType ? page : 0;
  const reload = () => {
    setLoading(true);
    refreshPackageCouponOffers();
    const id = selectedId.current;
    const requestedPage = pageRef.current;
    const requestedSize = pageSizeRef.current;
    const requestedType = productTypeRef.current;
    const isCurrentHistory = () => requestedPage === pageRef.current && requestedSize === pageSizeRef.current && requestedType === productTypeRef.current;
    void Promise.all([refresh(), id ? loadSelected(id, selectionGeneration.current) : Promise.resolve()])
      .catch(() => {if (isCurrentHistory()) setError('Không thể tải lại danh mục.');})
      .finally(() => {if (isCurrentHistory()) setLoading(false);});
  };

  return <div className="space-y-6">
    {!embedded && !historyOnly && !detailOnly && <>
    <section className="overflow-hidden rounded-3xl border border-red-500/20 bg-gradient-to-br from-zinc-950 via-zinc-900 to-red-950 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-red-300/20 bg-red-500/10 px-3 py-1 text-[11px] font-bold text-red-200"><Tv className="h-3.5 w-3.5" /> {isLocketUpgrade ? 'NÂNG CẤP LOCKET GOLD' : 'CỬA HÀNG KEY RIÊNG'}</div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">{sectionName}</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-300">{isLocketUpgrade ? 'Chọn gói nâng cấp Locket Gold và thanh toán bằng Coin hoặc VietQR. Mở chi tiết đơn để tiếp tục kích hoạt theo hướng dẫn.' : `Mua gói ${productType ? sectionName : 'Netflix hoặc Locket Gold'} bằng Coin hoặc VietQR. Mở chi tiết đơn để nhận mã và làm theo hướng dẫn kích hoạt.`}</p>
        </div>
        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-zinc-200"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Hướng dẫn sử dụng trong chi tiết đơn</div>
      </div>
    </section>

    <section className="rounded-2xl border border-zinc-200 bg-white/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/60 sm:p-5">
      <h2 className="text-base font-extrabold">{isLocketUpgrade ? 'Cách nâng cấp Locket Gold' : 'Cách mua và kiểm tra key'}</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">Bước 1 · Chọn gói</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">{isLocketUpgrade ? 'Chọn thời hạn, xem lại thông tin gói rồi xác nhận thanh toán bằng Coin hoặc VietQR.' : 'Chọn sản phẩm và thời hạn rồi thanh toán bằng Coin hoặc VietQR. Mỗi đơn gồm một key.'}</p>
        </article>
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">{isLocketUpgrade ? 'Bước 2 · Theo dõi đơn' : 'Bước 2 · Nhận key'}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">{isLocketUpgrade ? 'Sau khi thanh toán được xác nhận, mở chi tiết đơn để xem mã và hướng dẫn nâng cấp.' : 'Theo dõi trạng thái trong lịch sử đơn. Key sẽ hiện tại chi tiết đơn sau khi nhà cung cấp giao.'}</p>
        </article>
        <article className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-xs font-extrabold text-red-600">{isLocketUpgrade ? 'Bước 3 · Kích hoạt Locket Gold' : 'Bước 3 · Kiểm tra key'}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">{isLocketUpgrade ? 'Sau khi nhận mã, mở chi tiết đơn rồi chọn “Kích hoạt Locket Gold”. Mã sẽ được điền sẵn trên dichvuchat. Nút “Xem hướng dẫn” có ảnh cách nhập tài khoản và các bước tiếp theo.' : <>Nhấn nút kích hoạt trong chi tiết đơn hoặc sao chép key và mở <a href="https://dichvuchat.com/" target="_blank" rel="noopener noreferrer" className="font-bold text-red-600 underline underline-offset-2">dichvuchat.com</a>, nhập key vào trang và làm theo hướng dẫn để kiểm tra hoặc kích hoạt.</>}</p>
        </article>
      </div>
    </section>

    </>}
    {message && <p role="status" className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    {couponSelection.error && <p role="alert" className="rounded-2xl border border-rose-500/20 p-4 text-sm text-rose-600">{couponSelection.error}</p>}
    <PurchaseReviewDialog controller={checkoutReview} />
    {pendingAttempt && <div className="rounded-2xl border border-amber-500/25 p-4 text-sm"><p>Chưa xác định được kết quả lần mua trước. Hãy kiểm tra lại giao dịch đó trước khi mua thêm.</p><button type="button" disabled={!!busyPlan} onClick={() => void buy(pendingAttempt.product, pendingAttempt.method, pendingAttempt.reviewToken, pendingAttempt.couponCode).catch(() => {})} className="seasonal-action mt-3 rounded-xl bg-amber-500 px-4 py-2 font-bold text-zinc-950 disabled:opacity-50">Thử lại đơn đang chờ xác nhận</button></div>}

    {payment && (!productType || paymentScope === productType) && paymentTimeLeft !== null && paymentTimeLeft > 0 && <section className="grid gap-5 rounded-3xl border border-amber-500/25 bg-amber-50/70 p-5 dark:bg-amber-950/15 sm:grid-cols-[200px_1fr]">
      {payment.qr_url && <img src={payment.qr_url} alt={isLocketUpgrade ? 'Mã VietQR nâng cấp Locket Gold' : 'Mã VietQR thanh toán đơn key'} className="mx-auto w-48 rounded-2xl bg-white p-2" />}
      <div className="space-y-3 text-sm">
        <h2 className="text-lg font-bold">Thanh toán VietQR</h2>
        <p>Số tiền: <strong>{money(payment.amount_vnd)}</strong></p>
        <p>Nội dung chuyển khoản: <code className="rounded bg-white px-2 py-1 font-bold text-zinc-900 dark:bg-zinc-900 dark:text-white">{payment.transfer_code}</code></p>
        <p className="text-xs text-amber-800 dark:text-amber-300">Mã hết hạn sau <strong>{Math.floor(paymentTimeLeft / 60)}:{String(paymentTimeLeft % 60).padStart(2, '0')}</strong>.</p>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{isLocketUpgrade ? 'Trang sẽ tự kiểm tra thanh toán. Sau khi xác nhận và bàn giao, mở chi tiết đơn để tiếp tục nâng cấp Locket Gold.' : 'Trang sẽ tự kiểm tra thanh toán. Sau khi xác nhận, key sẽ xuất hiện trong lịch sử đơn.'}</p>
        {payment.status === 'pending' && <button type="button" onClick={() => void cancelPayment()} className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-bold hover:bg-white dark:border-zinc-700 dark:hover:bg-zinc-900">Hủy yêu cầu</button>}
      </div>
    </section>}

    {selected && inSection(selected, productType) && <section ref={resultAnchor} className="rounded-3xl border border-emerald-500/25 bg-emerald-50/70 p-5 dark:bg-emerald-950/15">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">{orderProduct(selected) === 'locket' && selected.status === 'completed' ? 'Đã giao mã' : statusLabel[selected.status] || selected.status}</p><h2 className="mt-1 text-lg font-bold">{selected.plan_name_snapshot}</h2><p className="mt-1 text-xs text-zinc-500">Mã đơn {selected.order_code}</p></div>
        <button type="button" onClick={() => {selectedId.current = null; selectionGeneration.current++; setSelected(null); setDetailRetryId(null); onCloseDetail?.();}} className="text-xs font-bold text-zinc-500 hover:text-zinc-900 dark:hover:text-white">Đóng</button>
      </div>
      {selected.status === 'completed' && selected.key ? <KeyDeliveryActions key={selected.id} order={selected} /> : <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-300">{['cancelled', 'refunded', 'refund_pending', 'failed'].includes(selected.status) ? `Trạng thái đơn: ${statusLabel[selected.status]}.` : 'Đơn đang được xử lý. Bạn có thể để trang mở, hệ thống sẽ tự cập nhật trạng thái.'}</p>}
    </section>}

    {!historyOnly && !detailOnly && <div ref={productsAnchor} className="empty:hidden" />}
    {!historyOnly && !detailOnly && (renderCatalog ? renderCatalog({products: visibleProducts, loading, enabled: storeEnabled, busyPlan,
      couponOffers, selectedCoupons, onSelectCoupon, disabled: couponSelection.checking || !!busyPlan || !!pendingAttempt || checkoutReview.open, onBuy: requestPurchase, onReload: reload}) : <section className="space-y-3">
      <div className="flex items-end justify-between gap-3"><div><h2 className="text-lg font-extrabold">{productType ? `Chọn gói ${sectionName}` : 'Chọn gói dịch vụ'}</h2><p className="mt-1 text-xs text-zinc-500">Xem thời hạn, giá và số lượng còn lại của từng gói.</p></div><button type="button" onClick={reload} aria-label="Làm mới danh mục" className="rounded-xl border border-zinc-200 p-2 text-zinc-500 hover:text-zinc-900 dark:border-zinc-800 dark:hover:text-white"><RefreshCw className="h-4 w-4" /></button></div>
      {loading ? <div className="flex items-center gap-2 py-10 text-sm text-zinc-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Đang tải gói...</div> : visibleProducts.length === 0 ? <div className="rounded-2xl border border-dashed border-zinc-300 p-7 text-center text-sm text-zinc-500 dark:border-zinc-700">{!storeEnabled ? 'Danh mục đang tạm đóng. Vui lòng quay lại sau.' : `Hiện chưa có gói ${productType ? sectionName : 'dịch vụ'} đang mở bán hoặc kho đã hết. Vui lòng quay lại sau.`}</div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visibleProducts.map((product) => <KeyProductCard key={product.plan} product={product} busy={busyPlan === product.plan}
          disabled={couponSelection.checking || !!busyPlan || !!pendingAttempt || checkoutReview.open || !storeEnabled || !product.available || product.stock < 1} onBuy={requestPurchase} couponOffers={couponOffers.filter(offer => offer.target_type === 'key' && offer.plan_code === product.plan)} selectedCoupon={selectedCoupons[product.plan]} onSelectCoupon={code => onSelectCoupon(product.plan, code)} />)}
      </div>}
    </section>)}

    {!detailOnly && (onGoToOrders && !historyOnly ? <button type="button" onClick={onGoToOrders} className="inline-flex min-h-11 items-center rounded-xl border border-zinc-200 px-4 py-2 text-sm font-bold text-amber-700 hover:bg-amber-50 dark:border-zinc-800 dark:text-amber-400 dark:hover:bg-zinc-900">Xem tất cả đơn hàng</button> : <section className="space-y-3">
      <h2 className="text-lg font-extrabold">{productType ? `Lịch sử đơn ${sectionName}` : 'Lịch sử đơn key'}</h2>
      {loading ? <p className="py-4 text-sm text-zinc-500">Đang tải lịch sử đơn...</p> : visibleOrders.length === 0 ? <p className="rounded-2xl bg-zinc-100/70 p-4 text-sm text-zinc-500 dark:bg-zinc-900">{productType ? `Chưa có đơn ${sectionName}.` : 'Đơn mua key sẽ hiển thị ở đây.'}</p> : <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
        {visibleOrders.map((order) => <button key={order.id} type="button" onClick={() => void openOrder(order)} className="flex w-full items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 text-left last:border-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/70"><span className="min-w-0"><span className="block truncate text-sm font-bold">{order.plan_name_snapshot}</span><span className="mt-1 block text-[11px] text-zinc-500">{order.order_code} · {new Date(order.created_at * 1000).toLocaleString('vi-VN')}</span></span><span className="shrink-0 text-right"><span className="block text-xs font-bold">{statusLabel[order.status]}</span><span className="text-[11px] text-zinc-500">{money(order.amount_vnd)}</span></span></button>)}
      </div>}
      <HistoryPagination label="Phân trang đơn key" page={visiblePage} pageSize={pageSize} total={visibleTotal} loading={loading} onPageChange={changePage} onPageSizeChange={changePageSize} />
    </section>)}
  </div>;
};
