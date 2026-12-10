import { useLatestAdminRequest } from '../../hooks/useLatestAdminRequest';
import { useAdminRefresh } from '../../hooks/useAdminRefresh';
import React, { useState, useEffect, useCallback } from 'react';
import { MANUAL_LOCKET_NAME, MANUAL_LOCKET_PRO_NAME, isManualLocketProvider, manualLocketName, formatLocketRecipient } from '../../utils/manualLocket';
import {
  Search,
  RefreshCw,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Play,
  CheckCircle2,
  ExternalLink,
  Ban,
  RotateCcw,
  Eye,
  X,
  Apple,
  Smartphone,
  Info,
  Clock,
} from 'lucide-react';
import {
  fetchAdminOrders,
  startManualAdminOrder,
  completeManualAdminOrder,
  cancelManualAdminOrder,
  refundManualAdminOrder,
  retryAdminProviderJob,
  reconcileAdminProviderJob,
  fetchAdminProviderStatus,
  resumeAdminProvider,
} from '../../api/adminEndpoints';
import { AdminActivationOrder } from '../../types/admin';
import { ModalPortal } from '../../components/common/ModalPortal';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { AdminStatusBadge } from '../../components/admin/AdminStatusBadge';
import './adminOrders.css';

export const AdminOrders: React.FC = () => {
  const [orders, setOrders] = useState<AdminActivationOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [limit] = useState(10);
  const [manualPendingCount, setManualPendingCount] = useState<number>(0);
  const [trialRemaining, setTrialRemaining] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [fulfillmentFilter, setFulfillmentFilter] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detail Modal
  const [detailOrder, setDetailOrder] = useState<AdminActivationOrder | null>(null);

  // LunaKey provider pause state (banner + resume action)
  const [providerPaused, setProviderPaused] = useState(false);
  const [providerPausedReason, setProviderPausedReason] = useState<string | null>(null);
  const [isResumingProvider, setIsResumingProvider] = useState(false);

  const loadProviderStatus = useCallback(async () => {
    try {
      const res = await fetchAdminProviderStatus();
      if (res?.success) {
        setProviderPaused(Boolean(res.provider?.paused));
        setProviderPausedReason(res.provider?.paused_reason || null);
      }
    } catch {
      // Provider status is advisory; ignore transient errors.
    }
  }, []);

  useEffect(() => {
    loadProviderStatus();
  }, [loadProviderStatus]);

  const handleResumeProvider = async () => {
    setIsResumingProvider(true);
    try {
      await resumeAdminProvider();
      await loadProviderStatus();
    } catch {
      // Keep the banner; the admin can retry.
    } finally {
      setIsResumingProvider(false);
    }
  };

  // Action Modals State
  const [actionType, setActionType] = useState<'start' | 'complete' | 'cancel' | 'refund' | null>(null);
  const [targetOrder, setTargetOrder] = useState<AdminActivationOrder | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [confirmedExternal, setConfirmedExternal] = useState(false);
  const [refundRef, setRefundRef] = useState('');
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // LunaKey provider job actions
  const [isProviderActing, setIsProviderActing] = useState(false);
  const [providerActionError, setProviderActionError] = useState<string | null>(null);
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconcileOutcome, setReconcileOutcome] = useState<'completed' | 'failed'>('completed');

  const requests = useLatestAdminRequest(JSON.stringify([searchQuery, statusFilter, platformFilter, fulfillmentFilter, serviceFilter, page, limit]));

  const loadOrders = useCallback(async (silent = false) => {
    const ticket = requests.begin({ silent: silent });
    if (!ticket) return;
    try {
      if (!silent) {
        setIsLoading(true);
        setError(null);
      }
      const res = await fetchAdminOrders({
        q: searchQuery,
        status: statusFilter,
        platform: platformFilter,
        fulfillment_mode: fulfillmentFilter,
        service_type: isManualLocketProvider(serviceFilter) ? 'locket' : serviceFilter,
        activation_provider: isManualLocketProvider(serviceFilter) ? serviceFilter : undefined,
        page,
        limit,
      });
      if (!ticket.isCurrent()) return;
      if (res.success) {
        setOrders(res.items);
        setTrialRemaining(res.trial_today?.free_remaining ?? null);
        setTotal(res.pagination.total);
        const nextPages = Math.max(1, res.pagination.pages);
        setPages(nextPages);
        if (page > nextPages) setPage(nextPages);
        if (typeof res.manual_pending_count === 'number') {
          setManualPendingCount(res.manual_pending_count);
        }
      }
    } catch (err: unknown) {
      if (!ticket.isCurrent()) return;
      const msg = err instanceof Error ? err.message : 'Không thể tải danh sách đơn kích hoạt.';
      if (!silent) setError(msg);
    } finally {
      if (ticket.isCurrent() && !silent) setIsLoading(false);
      ticket.finish();
    }
  }, [searchQuery, statusFilter, platformFilter, fulfillmentFilter, serviceFilter, page, limit, requests]);

  useAdminRefresh(() => Promise.all([loadOrders(), loadProviderStatus()]));

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useLiveRefresh(() => loadOrders(true), 8_000);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadOrders();
  };

  const handleQuickFilterManualPending = () => {
    setFulfillmentFilter('manual_contact');
    setStatusFilter('manual_pending');
    setPage(1);
  };

  const formatDate = (timestamp?: number | null) => {
    if (!timestamp) return '—';
    return new Date(timestamp * 1000).toLocaleString('vi-VN');
  };

  const handleProviderRetry = async () => {
    if (!detailOrder) return;
    setIsProviderActing(true);
    setProviderActionError(null);
    try {
      await retryAdminProviderJob(detailOrder.id);
      await loadOrders();
    } catch (err: any) {
      setProviderActionError(err.message || 'Không thể thử lại job.');
    } finally {
      setIsProviderActing(false);
    }
  };

  const handleProviderReconcile = async () => {
    if (!detailOrder) return;
    if (reconcileNote.trim().length < 5) {
      setProviderActionError('Vui lòng nhập ghi chú đối soát (tối thiểu 5 ký tự).');
      return;
    }
    setIsProviderActing(true);
    setProviderActionError(null);
    try {
      await reconcileAdminProviderJob(detailOrder.id, reconcileOutcome, reconcileNote.trim());
      setReconcileNote('');
      await loadOrders();
    } catch (err: any) {
      setProviderActionError(err.message || 'Không thể ghi nhận đối soát.');
    } finally {
      setIsProviderActing(false);
    }
  };

  const openActionModal = (order: AdminActivationOrder, type: 'start' | 'complete' | 'cancel' | 'refund') => {
    setTargetOrder(order);
    setActionType(type);
    setActionNote('');
    setActionReason('');
    setConfirmedExternal(false);
    setRefundRef('');
    setActionError(null);
  };

  const closeActionModal = () => {
    setActionType(null);
    setTargetOrder(null);
    setActionError(null);
    setIsSubmittingAction(false);
  };

  const handleSubmitAction = async () => {
    if (!targetOrder || !actionType) return;
    setIsSubmittingAction(true);
    setActionError(null);

    try {
      if (actionType === 'start') {
        await startManualAdminOrder(targetOrder.id, actionNote.trim() || undefined);
      } else if (actionType === 'complete') {
        await completeManualAdminOrder(targetOrder.id, actionNote.trim() || undefined);
      } else if (actionType === 'cancel') {
        if (!actionReason.trim() || actionReason.trim().length < 5) {
          setActionError('Vui lòng nhập lý do hủy đơn chi tiết (tối thiểu 5 ký tự).');
          setIsSubmittingAction(false);
          return;
        }
        await cancelManualAdminOrder(targetOrder.id, actionReason.trim());
      } else if (actionType === 'refund') {
        if (!actionReason.trim() || actionReason.trim().length < 5) {
          setActionError('Vui lòng nhập lý do hoàn tiền (tối thiểu 5 ký tự).');
          setIsSubmittingAction(false);
          return;
        }
        if (targetOrder.payment_method === 'qr' && !confirmedExternal) {
          setActionError('Vui lòng tích xác nhận đã chuyển khoản hoàn tiền bên ngoài cho khách.');
          setIsSubmittingAction(false);
          return;
        }
        if (targetOrder.payment_method === 'qr' && refundRef.trim().length < 3) {
          setActionError('Vui lòng nhập mã tham chiếu giao dịch hoàn tiền (tối thiểu 3 ký tự).');
          setIsSubmittingAction(false);
          return;
        }
        await refundManualAdminOrder(
          targetOrder.id,
          actionReason.trim(),
          confirmedExternal,
          refundRef.trim() || undefined
        );
      }

      closeActionModal();
      await loadOrders();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Thao tác thất bại.';
      if (msg.includes('invalid_state_transition') || msg.includes('409') || msg.includes('Conflict')) {
        setActionError('Trạng thái đơn hàng đã bị thay đổi bởi quản trị viên khác. Hệ thống sẽ làm mới danh sách.');
        setTimeout(() => {
          closeActionModal();
          loadOrders();
        }, 2000);
      } else {
        setActionError(msg);
      }
    } finally {
      setIsSubmittingAction(false);
    }
  };

  return (
    <div className="admin-page admin-orders space-y-6">
      {(trialRemaining !== null || manualPendingCount > 0) && (
        <div className="admin-orders-summary">
          {trialRemaining !== null && (
            <div className="admin-orders-summary-tile">
              <span className="admin-orders-summary-heading">Dùng thử Pro hôm nay</span>
              <p><strong>Đã cấp {2 - trialRemaining}/2</strong> · Còn {trialRemaining}/2 miễn phí</p>
              <span className="admin-orders-summary-note">Làm mới 00:00 giờ Việt Nam</span>
            </div>
          )}
          {manualPendingCount > 0 && (
          <button
            type="button"
            onClick={handleQuickFilterManualPending}
            aria-label="Lọc đơn cần xử lý ngay"
            className="admin-orders-summary-tile admin-orders-pending-tile"
          >
            <span className="admin-orders-summary-heading"><Clock className="h-3.5 w-3.5" /> {manualPendingCount} đơn chờ xử lý</span>
            <span className="admin-orders-summary-note">Đã thanh toán · Thủ công</span>
            <span className="admin-orders-summary-link">Xem đơn chờ →</span>
          </button>
          )}
        </div>
      )}

      {/* LunaKey provider paused banner */}
      {providerPaused && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-rose-300">Nguồn LunaKey đang tạm dừng</h4>
              <p className="text-xs text-rose-400/80">
                Khách mới không thể tra cứu/mua gói LunaKey.
                {providerPausedReason ? ` Lý do: ${providerPausedReason}.` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isResumingProvider}
            onClick={handleResumeProvider}
            className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-rose-400 transition-colors shrink-0 shadow-sm disabled:opacity-50"
          >
            {isResumingProvider ? 'Đang mở lại...' : 'Mở lại LunaKey'}
          </button>
        </div>
      )}

      {/* Search and Filters */}
      <div className="admin-page-toolbar admin-orders-toolbar rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 backdrop-blur-md">
        <form onSubmit={handleSearchSubmit} className="admin-search-form flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input aria-label="Tìm theo Locket Username, Zalo hoặc Client ID..."
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Locket Username, Zalo hoặc Client ID..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pl-10 pr-4 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500 transition-colors"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 transition-colors shrink-0"
          >
            Tìm kiếm
          </button>
        </form>

        <div className="admin-filter-row admin-orders-filters">
          {/* Status Filter */}
          <label className="admin-orders-filter">
          <span>Trạng thái</span>
          <select aria-label="Tất cả trạng thái"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-300 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả</option>
            <option value="manual_pending">Đơn chờ Admin hoàn thành</option>
            <option value="paid">Chờ xử lý (Paid)</option>
            <option value="processing">Đang kích hoạt (Processing)</option>
            <option value="completed">Hoàn tất (Completed)</option>
            <option value="queued">Trong hàng đợi (Queued)</option>
            <option value="awaiting_payment">Chờ thanh toán</option>
            <option value="failed">Thất bại (Failed)</option>
            <option value="refunded">Đã hoàn tiền (Refunded)</option>
            <option value="cancelled">Đã hủy (Cancelled)</option>
          </select>
          </label>

          {/* Fulfillment Filter */}
          <label className="admin-orders-filter">
          <span>Dịch vụ</span>
          <select aria-label="Dịch vụ" value={serviceFilter} onChange={(e) => { setServiceFilter(e.target.value); setPage(1); }} className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-300">
            <option value="">Tất cả</option>
            <option value="locket">Locket Gold</option>
            <option value="manual_locket_pro">{MANUAL_LOCKET_PRO_NAME}</option>
            <option value="manual_locket">{MANUAL_LOCKET_NAME}</option>
            <option value="spotify">Spotify Premium</option>
          </select>
          </label>
          <label className="admin-orders-filter">
          <span>Hình thức</span>
          <select aria-label="Tất cả hình thức"
            value={fulfillmentFilter}
            onChange={(e) => {
              setFulfillmentFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-300 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả</option>
            <option value="manual_contact">Admin xử lý thủ công</option>
            <option value="auto_activation">Kích hoạt tự động</option>
            <option value="apk_download">Tải tệp APK Android</option>
          </select>
          </label>

          {/* Platform Filter */}
          <label className="admin-orders-filter">
          <span>Nền tảng</span>
          <select aria-label="Tất cả nền tảng"
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs text-zinc-300 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả</option>
            <option value="ios">iOS</option>
            <option value="android">Android</option>
          </select>
          </label>

          <button
            type="button"
            onClick={() => void loadOrders()}
            disabled={isLoading}
            className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-zinc-400 hover:text-white hover:border-zinc-700 transition-colors"
            title="Tải lại"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Orders Table */}
      <div className="admin-orders-panel rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl backdrop-blur-md overflow-hidden">
        <div className="admin-orders-scroll overflow-x-auto">
          <table role="table" className="admin-orders-table admin-table w-full text-left text-xs">
            <caption className="sr-only">Danh sách đơn kích hoạt và thông tin xử lý</caption>
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                <th className="py-3.5 px-4 font-semibold">Đơn hàng / Khách hàng</th>
                <th className="py-3.5 px-4 font-semibold">Người nhận / Liên hệ</th>
                <th className="py-3.5 px-4 font-semibold">Gói dịch vụ</th>
                <th className="py-3.5 px-4 font-semibold">Thanh toán</th>
                <th className="py-3.5 px-4 font-semibold">Trạng thái / Ngày tạo</th>
                <th className="py-3.5 px-4 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    <Loader2 className="h-6 w-6 animate-spin text-amber-500 mx-auto mb-2" />
                    <span>Đang tải danh sách đơn kích hoạt...</span>
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    Không tìm thấy đơn kích hoạt nào.
                  </td>
                </tr>
              ) : (
                orders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-zinc-800/40 transition-colors">
                    <td data-label="Đơn hàng / Khách hàng" className="admin-order-customer py-3.5 px-4 text-zinc-200">
                      <button type="button" onClick={() => setDetailOrder(ord)} className="admin-order-id font-mono font-bold text-amber-300 hover:underline" aria-label={`Xem đơn #${ord.id}`}>#{ord.id}</button>
                      <div className="admin-order-username font-semibold" title={ord.user_username || ord.user_email || `User #${ord.user_id}`}>
                        {ord.user_username || ord.user_email || `User #${ord.user_id}`}
                      </div>
                      <div className="admin-order-secondary">User #{ord.user_id}</div>
                    </td>
                    <td data-label="Người nhận / Liên hệ" className="admin-order-recipient py-3.5 px-4 text-[11px]">
                      {ord.fulfillment_mode_snapshot === 'manual_contact' ? (
                        <div className="space-y-1">
                          {isManualLocketProvider(ord.activation_provider_snapshot) && <span className="admin-order-handle block font-mono font-bold text-amber-300" title={formatLocketRecipient(ord.locket_username)}>{formatLocketRecipient(ord.locket_username)}</span>}
                          {ord.service_type_snapshot === 'spotify' && <span className="block font-mono text-emerald-400">Spotify: {ord.spotify_uid}</span>}
                          <a className="block font-bold text-amber-300 hover:underline" href={`tel:${ord.contact_zalo}`}>
                            Zalo: {ord.contact_zalo || '—'}
                          </a>
                          {ord.contact_facebook && (
                            <a
                              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                              href={ord.contact_facebook}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Facebook <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      ) : ord.fulfillment_mode_snapshot === 'apk_download' ? (
                        <span className="font-bold text-emerald-300">Cấp quyền tải APK</span>
                      ) : (
                        <span className="admin-order-handle block font-mono font-bold text-amber-300" title={formatLocketRecipient(ord.locket_username)}>
                          {formatLocketRecipient(ord.locket_username)}
                        </span>
                      )}
                    </td>
                    <td data-label="Gói dịch vụ" className="admin-order-plan py-3.5 px-4 text-zinc-200">
                      <div className="font-semibold">{ord.plan_name_snapshot}</div>
                      <div className="admin-order-secondary">{ord.duration_days_snapshot} ngày · {ord.platform === 'ios' ? 'iOS' : ord.platform === 'android' ? 'Android' : 'Mọi nền tảng'}</div>
                      <div className="admin-order-fulfillment">
                      {ord.fulfillment_mode_snapshot === 'manual_contact' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          {ord.activation_provider_snapshot === 'manual_locket_pro' ? MANUAL_LOCKET_PRO_NAME : ord.activation_provider_snapshot === 'manual_locket' ? 'Photobooth · DNS thủ công' : 'Admin xử lý'}
                        </span>
                      ) : ord.fulfillment_mode_snapshot === 'apk_download' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          Tải APK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 border border-sky-500/30 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                          Tự động
                        </span>
                      )}
                      </div>
                    </td>
                    <td data-label="Thanh toán" className="admin-order-payment py-3.5 px-4">
                      <div className="font-semibold text-zinc-200">
                        {ord.payment_method === 'coin'
                          ? `${ord.price_coin_snapshot} Coin`
                          : `${new Intl.NumberFormat('vi-VN').format(ord.price_vnd_snapshot)} đ`}
                      </div>
                      <div className="text-[10px] text-zinc-500 uppercase">{ord.is_free_trial ? 'Dùng thử miễn phí' : ord.is_pro_trial ? 'Dùng thử trả phí · ' + ord.payment_method : ord.payment_method}</div>
                    </td>
                    <td data-label="Trạng thái / Ngày tạo" className="admin-order-state py-3.5 px-4">
                      <AdminStatusBadge status={ord.status} kind="activation" className="admin-order-status" />
                      <div className="admin-order-secondary admin-order-date">{formatDate(ord.created_at)}</div>
                      {ord.admin_note && /already_gold|already_registered|gold_check/i.test(ord.admin_note) && (
                        <div className="mt-1 max-w-[220px] truncate text-[10px] text-amber-300" title={ord.admin_note}>
                          {ord.admin_note}
                        </div>
                      )}
                    </td>
                    <td data-label="Thao tác" data-admin-actions="true" className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailOrder(ord)}
                          className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-700 transition-colors"
                          title="Xem chi tiết"
                          aria-label={`Xem chi tiết đơn #${ord.id}`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Chi tiết</span>
                        </button>

                        {/* Admin Start Action */}
                        {ord.fulfillment_mode_snapshot === 'manual_contact' && ord.status === 'paid' && (
                          <button
                            type="button"
                            onClick={() => openActionModal(ord, 'start')}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 border border-sky-500/40 px-2 py-1 text-[11px] font-bold text-sky-300 hover:bg-sky-500/30 transition-colors"
                            title="Nhận xử lý đơn"
                          >
                            <Play className="h-3 w-3" />
                            <span>Nhận</span>
                          </button>
                        )}

                        {/* Admin Complete Action */}
                        {ord.fulfillment_mode_snapshot === 'manual_contact' && ord.status === 'processing' && (
                          <button
                            type="button"
                            onClick={() => openActionModal(ord, 'complete')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30 transition-colors"
                            title="Xác nhận hoàn tất"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Hoàn tất</span>
                          </button>
                        )}

                        {/* Admin Cancel Action */}
                        {ord.fulfillment_mode_snapshot === 'manual_contact'
                          && (ord.status === 'paid' || ord.status === 'processing') && (
                          <button
                            type="button"
                            onClick={() => openActionModal(ord, 'cancel')}
                            className="p-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-colors"
                            title="Hủy đơn hàng"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {/* Admin Refund Action */}
                        {(ord.status === 'paid' || ord.status === 'processing' || ord.status === 'failed' || ord.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => openActionModal(ord, 'refund')}
                            className="p-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 transition-colors"
                            title="Hoàn tiền đơn hàng"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="admin-pagination flex items-center justify-between border-t border-zinc-800 px-4 py-3 bg-zinc-950/40 text-xs text-zinc-400">
          <div>
            Tổng cộng: <span className="font-bold text-zinc-200">{total}</span> đơn (Trang {page}/{pages || 1})
          </div>

          <div className="flex items-center gap-1.5">
            <button aria-label="Trang trước"
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-white disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-bold text-zinc-200">{page}</span>
            <button aria-label="Trang sau"
              type="button"
              disabled={page >= pages || isLoading}
              onClick={() => setPage((p) => Math.min(p + 1, pages))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-white disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Order Detail Modal */}
      {detailOrder && (
        <ModalPortal
          isOpen
          onClose={() => setDetailOrder(null)}
          ariaLabelledBy="admin-order-detail-title"
          overlayClassName="admin-shell admin-modal-overlay"
          className="admin-order-dialog max-w-xl !rounded-3xl border border-zinc-800 bg-zinc-900 text-zinc-100"
          backdropClassName="bg-black/70 backdrop-blur-sm"
        >
          <div className="space-y-5 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <h4 id="admin-order-detail-title" className="text-base font-bold text-white">
                  Chi tiết đơn #{detailOrder.id}
                </h4>
                <AdminStatusBadge status={detailOrder.status} kind="activation" className="admin-order-status" />
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                aria-label="Đóng"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 space-y-2">
                <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px] block">Khách hàng</span>
                <div>
                  <span className="text-zinc-500">Username: </span>
                  <span className="font-semibold text-zinc-200">{detailOrder.user_username || '—'}</span>
                </div>
                <div>
                  <span className="text-zinc-500">Email: </span>
                  <span className="font-semibold text-zinc-200">{detailOrder.user_email || '—'}</span>
                </div>
                <div>
                  <span className="text-zinc-500">User ID: </span>
                  <span className="font-mono text-zinc-300">#{detailOrder.user_id}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 space-y-2">
                <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px] block">Gói & Nền tảng</span>
                <div>
                  <span className="text-zinc-500">Gói: </span>
                  <span className="font-semibold text-zinc-200">{detailOrder.plan_name_snapshot} ({detailOrder.duration_days_snapshot} ngày)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-500">Thiết bị: </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-zinc-300">
                    {detailOrder.platform === 'ios' ? <Apple className="h-3 w-3" /> : <Smartphone className="h-3 w-3" />}
                    {detailOrder.platform ? detailOrder.platform.toUpperCase() : 'ALL'}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">Hình thức: </span>
                  <span className="font-semibold text-zinc-300 uppercase">{detailOrder.fulfillment_mode_snapshot}</span>
                </div>
              </div>
            </div>

            {/* Contact / Delivery Specifics */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 space-y-2 text-xs">
              <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px] block">Thông tin kích hoạt</span>
              {detailOrder.fulfillment_mode_snapshot === 'manual_contact' ? (
                <>
                {isManualLocketProvider(detailOrder.activation_provider_snapshot) && <div className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-300"><p className="font-bold">{manualLocketName(detailOrder.activation_provider_snapshot)}</p><p className="break-all">Tài khoản Locket: {formatLocketRecipient(detailOrder.locket_username)}</p><p>{detailOrder.activation_provider_snapshot === 'manual_locket_pro' ? 'Admin xử lý, cấp link tải/cài đặt qua Zalo/Facebook bên dưới và nhắc khách xem hướng dẫn cài đặt trong chi tiết đơn.' : 'Admin xử lý và gửi DNS trực tiếp qua thông tin liên hệ bên dưới.'}</p></div>}
                <div className="space-y-1.5">
                  {detailOrder.service_type_snapshot === 'spotify' && <div className="space-y-2 rounded-xl border border-emerald-500/30 p-3">
                    <p className="font-bold text-emerald-400">Spotify Premium</p>
                    <a className="block break-all text-emerald-300 hover:underline" href={`https://open.spotify.com/user/${encodeURIComponent(detailOrder.spotify_uid || '')}`} target="_blank" rel="noopener noreferrer">UID Spotify: {detailOrder.spotify_uid} <ExternalLink className="inline h-3 w-3" /></a>
                    <button type="button" className="text-sky-400 hover:underline" onClick={() => navigator.clipboard?.writeText(detailOrder.spotify_uid || '')}>Sao chép UID Spotify</button>
                    {detailOrder.auto_complete_at && <p className="text-zinc-400">Mốc tự hoàn thành: {formatDate(detailOrder.auto_complete_at)}</p>}
                    {detailOrder.completion_source && <p className="text-zinc-400">Hoàn thành: {detailOrder.completion_source === 'manual' ? 'Admin xác nhận thủ công' : 'Tự động sau 60 phút'}</p>}
                  </div>}
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500">Số Zalo: </span>
                    <a className="font-bold text-amber-300 hover:underline" href={`tel:${detailOrder.contact_zalo}`}>
                      {detailOrder.contact_zalo || '—'}
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500">Link Facebook: </span>
                    {detailOrder.contact_facebook ? (
                      <a
                        className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                        href={detailOrder.contact_facebook}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {detailOrder.contact_facebook} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-zinc-500">—</span>
                    )}
                  </div>
                </div>
                </>
              ) : detailOrder.fulfillment_mode_snapshot === 'apk_download' ? (
                <div className="space-y-1">
                  <p className="text-emerald-400 font-semibold">Đơn hàng cung cấp file cài đặt APK Android.</p>
                  {detailOrder.download_accessed_at && (
                    <p className="text-zinc-400 text-[11px]">Đã tải lần cuối: {formatDate(detailOrder.download_accessed_at)}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <div>
                    <span className="text-zinc-500">Tài khoản Locket: </span>
                    <span className="font-mono font-bold text-amber-300">
                      {formatLocketRecipient(detailOrder.locket_username)}
                    </span>
                  </div>
                  {detailOrder.queue_client_id && (
                    <div>
                      <span className="text-zinc-500">Queue Client ID: </span>
                      <span className="font-mono text-zinc-400">{detailOrder.queue_client_id}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {detailOrder.activation_provider_snapshot === 'lunakey' && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3 text-xs">
                <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px] block">Nguồn LunaKey</span>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-zinc-500">Job: </span><span className="font-semibold text-zinc-200">{detailOrder.provider_job_status || '—'}</span></div>
                  <div><span className="text-zinc-500">Số lần thử: </span><span className="font-semibold text-zinc-200">{detailOrder.provider_job_attempts ?? '—'}</span></div>
                  <div><span className="text-zinc-500">UID: </span><span className="font-mono text-zinc-300">{detailOrder.provider_uid || '—'}</span></div>
                  <div><span className="text-zinc-500">Category: </span><span className="font-mono text-zinc-300">{detailOrder.provider_category_snapshot || '—'}</span></div>
                  <div className="col-span-2"><span className="text-zinc-500">Request ID: </span><span className="font-mono text-zinc-300 break-all">{detailOrder.provider_request_id || '—'}</span></div>
                  <div><span className="text-zinc-500">Mã nguồn: </span><span className="font-mono text-zinc-300">{detailOrder.provider_order_code || '—'}</span></div>
                  <div><span className="text-zinc-500">Chi phí: </span><span className="font-semibold text-zinc-200">{detailOrder.provider_price_deducted != null ? `${new Intl.NumberFormat('vi-VN').format(detailOrder.provider_price_deducted)} ${detailOrder.provider_currency || ''}` : '—'}</span></div>
                  <div className="col-span-2"><span className="text-zinc-500">Số dư nguồn (snapshot): </span><span className="font-semibold text-zinc-200">{detailOrder.provider_balance_snapshot != null ? new Intl.NumberFormat('vi-VN').format(detailOrder.provider_balance_snapshot) : '—'}</span></div>
                </div>
                {detailOrder.provider_last_error_msg && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-300">
                    <span className="font-semibold">{detailOrder.provider_last_error_code || 'error'}: </span>{detailOrder.provider_last_error_msg}
                  </div>
                )}
                <p className="text-[11px] text-zinc-500">Số dư nguồn chỉ là ảnh chụp tại thời điểm phản hồi, không phải số dư trực tiếp.</p>

                {providerActionError && <p className="text-rose-400">{providerActionError}</p>}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isProviderActing}
                    onClick={handleProviderRetry}
                    className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-bold text-amber-300 disabled:opacity-50"
                  >
                    Thử lại (cùng request_id)
                  </button>
                </div>

                <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <span className="font-semibold text-zinc-300">Kết luận đối soát</span>
                  <div className="flex flex-wrap gap-2">
                    <select aria-label="Thành công"
                      value={reconcileOutcome}
                      onChange={(e) => setReconcileOutcome(e.target.value as 'completed' | 'failed')}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-200"
                    >
                      <option value="completed">Thành công</option>
                      <option value="failed">Thất bại</option>
                    </select>
                    <input aria-label="Ghi chú đối soát (tối thiểu 5 ký tự)"
                      value={reconcileNote}
                      onChange={(e) => setReconcileNote(e.target.value)}
                      placeholder="Ghi chú đối soát (tối thiểu 5 ký tự)"
                      className="min-w-[180px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-zinc-200"
                    />
                    <button
                      type="button"
                      disabled={isProviderActing}
                      onClick={handleProviderReconcile}
                      className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-semibold text-zinc-200 disabled:opacity-50"
                    >
                      Ghi nhận
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Payment Snapshot */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 space-y-2 text-xs">
              <span className="font-bold text-amber-400 uppercase tracking-wider text-[10px] block">Thanh toán</span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-zinc-500">Phương thức: </span>
                  <span className="font-semibold text-zinc-200 uppercase">{detailOrder.is_free_trial ? 'Dùng thử miễn phí' : detailOrder.is_pro_trial ? 'Dùng thử trả phí · ' + detailOrder.payment_method : detailOrder.payment_method}</span>
                </div>
                <div>
                  <span className="text-zinc-500">Giá: </span>
                  <span className="font-bold text-zinc-200">
                    {detailOrder.payment_method === 'coin'
                      ? `${detailOrder.price_coin_snapshot} Coin`
                      : `${new Intl.NumberFormat('vi-VN').format(detailOrder.price_vnd_snapshot)} đ`}
                  </span>
                </div>
                {detailOrder.payment_code && (
                  <div>
                    <span className="text-zinc-500">Mã thanh toán: </span>
                    <span className="font-mono text-zinc-300">{detailOrder.payment_code}</span>
                  </div>
                )}
                {detailOrder.transfer_code && (
                  <div>
                    <span className="text-zinc-500">Mã chuyển khoản: </span>
                    <span className="font-mono text-zinc-300">{detailOrder.transfer_code}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Timestamps & Admin Info */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 space-y-1 text-[11px] text-zinc-400">
              <div>Tạo lúc: <span className="text-zinc-300">{formatDate(detailOrder.created_at)}</span></div>
              {detailOrder.updated_at && <div>Cập nhật lúc: <span className="text-zinc-300">{formatDate(detailOrder.updated_at)}</span></div>}
              {detailOrder.handled_at && <div>Admin xử lý lúc: <span className="text-zinc-300">{formatDate(detailOrder.handled_at)}</span> (Admin ID: #{detailOrder.handled_by_admin_id})</div>}
              {detailOrder.admin_note && (
                <div className="pt-2 border-t border-zinc-800 mt-2">
                  <span className="font-semibold text-zinc-300">Ghi chú Admin: </span>
                  <span className="text-amber-300">{detailOrder.admin_note}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="rounded-xl border border-zinc-800 bg-zinc-800 px-5 py-2.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700 transition-colors"
              >
                Đóng
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Action Modals (Start, Complete, Cancel, Refund) */}
      {actionType && targetOrder && (
        <ModalPortal
          isOpen
          onClose={closeActionModal}
          dismissible={!isSubmittingAction}
          ariaLabelledBy="admin-order-action-title"
          overlayClassName="admin-shell admin-modal-overlay"
          className="admin-order-dialog max-w-md !rounded-3xl border border-zinc-800 bg-zinc-900 text-zinc-100"
          backdropClassName="bg-black/75 backdrop-blur-sm"
        >
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <h4 id="admin-order-action-title" className="text-base font-bold text-white">
                {actionType === 'start' && `Nhận xử lý đơn #${targetOrder.id}`}
                {actionType === 'complete' && `Hoàn tất đơn #${targetOrder.id}`}
                {actionType === 'cancel' && `Hủy đơn #${targetOrder.id}`}
                {actionType === 'refund' && `Hoàn tiền đơn #${targetOrder.id}`}
              </h4>
              <button
                type="button"
                onClick={closeActionModal}
                disabled={isSubmittingAction}
                aria-label="Đóng"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:text-white disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{actionError}</span>
              </div>
            )}

            {/* Start Action Body */}
            {actionType === 'start' && (
              <div className="space-y-3 text-xs">
                <p className="text-zinc-300">
                  Xác nhận chuyển đơn sang trạng thái <strong className="text-blue-400">Đang kích hoạt (Processing)</strong>?
                </p>
                <div>
                  <label htmlFor="admin-adminorders-1" className="block text-zinc-400 mb-1">Ghi chú quản trị viên (tùy chọn):</label>
                  <input id="admin-adminorders-1"
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="VD: Đã nhắn tin Zalo cho khách"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}

            {/* Complete Action Body */}
            {actionType === 'complete' && (
              <div className="space-y-3 text-xs">
                {isManualLocketProvider(targetOrder.activation_provider_snapshot) && <p className="rounded-xl bg-amber-500/10 p-3 text-amber-300">{targetOrder.activation_provider_snapshot === 'manual_locket_pro' ? 'Chỉ xác nhận hoàn tất sau khi đã xử lý và cấp link tải/cài đặt cho khách qua Zalo/Facebook. Nhắc khách mở link bằng Safari và làm theo hướng dẫn cài đặt trong chi tiết đơn.' : 'Chỉ xác nhận hoàn tất sau khi đã xử lý Locket và gửi DNS trực tiếp cho khách qua Zalo/Facebook.'}</p>}
                <p className="text-zinc-300">
                  Xác nhận đơn hàng đã được kích hoạt thành công và chuyển sang <strong className="text-emerald-400">Hoàn thành (Completed)</strong>?
                </p>
                <div>
                  <label htmlFor="admin-adminorders-2" className="block text-zinc-400 mb-1">Ghi chú quản trị viên (tùy chọn):</label>
                  <input id="admin-adminorders-2"
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="VD: Khách đã xác nhận Locket Gold hoạt động tốt"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}

            {/* Cancel Action Body */}
            {actionType === 'cancel' && (
              <div className="space-y-3 text-xs">
                <p className="text-rose-300">
                  ⚠️ Đơn hàng sẽ được chuyển sang trạng thái <strong>Đã hủy (Cancelled)</strong>. Vui lòng nhập lý do hủy đơn.
                </p>
                <div>
                  <label htmlFor="admin-adminorders-3" className="block text-zinc-400 mb-1">Lý do hủy đơn * (tối thiểu 5 ký tự):</label>
                  <textarea id="admin-adminorders-3"
                    rows={3}
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="VD: Không liên hệ được khách hàng qua số điện thoại Zalo..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>
            )}

            {/* Refund Action Body */}
            {actionType === 'refund' && (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 text-purple-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <Info className="h-4 w-4" />
                    <span>Quy trình hoàn tiền</span>
                  </div>
                  {targetOrder.payment_method === 'coin' ? (
                    <p>
                      Đơn thanh toán bằng <strong>Ví Coin</strong> ({targetOrder.price_coin_snapshot} Coin). Hệ thống sẽ tự động cộng hoàn số Coin này vào ví của khách hàng.
                    </p>
                  ) : (
                    <p>
                      Đơn thanh toán qua <strong>VietQR</strong> ({new Intl.NumberFormat('vi-VN').format(targetOrder.price_vnd_snapshot)} đ). Quản trị viên cần thực hiện chuyển khoản hoàn tiền thủ công trước khi xác nhận trên hệ thống.
                    </p>
                  )}
                </div>

                {targetOrder.payment_method === 'qr' && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmedExternal}
                        onChange={(e) => setConfirmedExternal(e.target.checked)}
                        className="mt-0.5 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-0"
                      />
                      <span className="text-zinc-200 font-semibold">
                        Tôi xác nhận đã chuyển khoản ngân hàng hoàn tiền thành công cho khách hàng *
                      </span>
                    </label>

                    <div>
                      <label htmlFor="admin-adminorders-4" className="block text-zinc-400 mb-1">Mã tham chiếu ngân hàng / FT *:</label>
                      <input id="admin-adminorders-4"
                        type="text"
                        value={refundRef}
                        onChange={(e) => setRefundRef(e.target.value)}
                        placeholder="VD: FT24090812345678"
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="admin-adminorders-5" className="block text-zinc-400 mb-1">Lý do hoàn tiền * (tối thiểu 5 ký tự):</label>
                  <textarea id="admin-adminorders-5"
                    rows={2}
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="VD: Khách hàng yêu cầu hủy đơn do không tương thích thiết bị..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={closeActionModal}
                disabled={isSubmittingAction}
                className="rounded-xl border border-zinc-800 bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-700 disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSubmitAction}
                disabled={
                  isSubmittingAction
                  || (actionType === 'cancel' && actionReason.trim().length < 5)
                  || (actionType === 'refund' && actionReason.trim().length < 5)
                  || (
                    actionType === 'refund'
                    && targetOrder.payment_method === 'qr'
                    && (!confirmedExternal || refundRef.trim().length < 3)
                  )
                }
                className={`rounded-xl px-4 py-2 text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-50 ${
                  actionType === 'start'
                    ? 'bg-sky-500 hover:bg-sky-400 text-zinc-950'
                    : actionType === 'complete'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950'
                    : actionType === 'cancel'
                    ? 'bg-rose-500 hover:bg-rose-400'
                    : 'bg-purple-600 hover:bg-purple-500'
                }`}
              >
                {isSubmittingAction ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang xử lý...</span>
                  </>
                ) : (
                  <span>
                    {actionType === 'start' && 'Xác nhận nhận xử lý'}
                    {actionType === 'complete' && 'Xác nhận hoàn tất'}
                    {actionType === 'cancel' && 'Xác nhận hủy đơn'}
                    {actionType === 'refund' && 'Xác nhận hoàn tiền'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
