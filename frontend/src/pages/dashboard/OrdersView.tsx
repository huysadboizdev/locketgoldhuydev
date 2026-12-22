import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Eye, LoaderCircle, RefreshCw} from 'lucide-react';
import {fetchOrderDetail, fetchOrderHistory} from '../../api/endpoints';
import type {OrderHistoryEntry, OrderHistoryFilter} from '../../types/orderHistory';
import {formatAccount, orderStatusLabel} from '../../utils/activationOrderPresentation';
import {ModalPortal} from '../../components/common/ModalPortal';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {ActivationOrderDetails} from './ActivationOrderDetails';
import {NetflixStore} from './NetflixStore';
import {HistoryPagination, type HistoryPageSize} from '../../components/common/HistoryPagination';

const noop = () => undefined;
const identity = (entry: OrderHistoryEntry) => `${entry.source}:${entry.order.id}`;
const orderCode = (entry: OrderHistoryEntry) => entry.source === 'key' ? entry.order.order_code : `#${entry.order.id}`;
const serviceName = (entry: OrderHistoryEntry) => entry.service === 'netflix' ? 'Netflix'
  : entry.source === 'activation' && entry.order.activation_provider_snapshot === 'manual_locket_pro' ? 'Locket Gold Pro 6 in 1' : 'Locket Gold';
const keyStatus: Record<string, string> = {awaiting_payment: 'Chờ thanh toán', queued: 'Đang xếp hàng', processing: 'Đang lấy key',
  completed: 'Đã giao key', failed: 'Giao key thất bại', cancelled: 'Đã hủy', refunded: 'Đã hoàn tiền',
  refund_pending: 'Chờ hoàn tiền', awaiting_reconciliation: 'Đang đối soát'};
const status = (entry: OrderHistoryEntry) => entry.source === 'activation' ? orderStatusLabel(entry.order)
  : entry.service === 'locket' && entry.order.status === 'completed' ? 'Đã giao mã' : keyStatus[entry.order.status] || entry.order.status;
const amount = (entry: OrderHistoryEntry) => entry.source === 'key' && entry.order.funding_source === 'referral' ? 'Thưởng giới thiệu · Miễn phí' : entry.source === 'activation' && entry.order.is_free_trial ? 'Dùng thử miễn phí · 0đ' : entry.order.payment_method === 'coin'
  ? `${(entry.source === 'key' ? entry.order.coin_amount : entry.order.price_coin_snapshot).toLocaleString('vi-VN')} Coin`
  : `${(entry.source === 'key' ? entry.order.amount_vnd : entry.order.price_vnd_snapshot).toLocaleString('vi-VN')} ₫`;

export const OrdersView: React.FC<{onBalanceChanged?: () => void}> = ({onBalanceChanged = noop}) => {
  const [filter, setFilter] = useState<OrderHistoryFilter>('all');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<HistoryPageSize>(5);
  const [items, setItems] = useState<OrderHistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<OrderHistoryEntry | null>(null);
  const [detailError, setDetailError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const request = useRef(0);
  const criteria = useRef({filter, page, pageSize});
  criteria.current = {filter, page, pageSize};
  const balanceCallback = useRef(onBalanceChanged);
  balanceCallback.current = onBalanceChanged;
  const knownStatuses = useRef<Record<string, string>>({});

  const loadHistory = useCallback(async (silent = false) => {
    const generation = ++request.current;
    if (!silent) setLoading(true);
    try {
      const result = await fetchOrderHistory(pageSize, page * pageSize, filter);
      if (generation !== request.current || criteria.current.filter !== filter || criteria.current.page !== page || criteria.current.pageSize !== pageSize) return;
      if (!result.success) throw new Error('history unavailable');
      setItems(result.items);
      setTotal(result.pagination.total);
      setError('');
      const lastPage = Math.max(0, Math.ceil(result.pagination.total / pageSize) - 1);
      if (page > lastPage) {setItems([]); setPage(lastPage);}
      if (result.items.some((item) => item.order.status === 'refunded' && knownStatuses.current[identity(item)] !== 'refunded')) balanceCallback.current();
      result.items.forEach((item) => {knownStatuses.current[identity(item)] = item.order.status;});
      setSelected((current) => {
        if (current?.source !== 'activation') return current;
        const updated = result.items.find((item) => identity(item) === identity(current));
        return updated && updated.order.updated_at >= current.order.updated_at ? updated : current;
      });
    } catch {
      if (generation === request.current) setError('Không tải được lịch sử đơn hàng. Vui lòng thử làm mới.');
    } finally {
      if (generation === request.current) setLoading(false);
    }
  }, [filter, page, pageSize]);

  useEffect(() => {
    void loadHistory();
    return () => {request.current++;};
  }, [loadHistory, refreshVersion]);
  useLiveRefresh(() => loadHistory(true), 8_000);

  const selectedIdentity = selected ? identity(selected) : null;
  useEffect(() => {
    if (selected?.source !== 'activation') return;
    let cancelled = false;
    setDetailError('');
    void fetchOrderDetail(selected.order.id).then((result) => {
      if (!cancelled && result.success) setSelected((current) => current && identity(current) === selectedIdentity && result.order.updated_at >= current.order.updated_at
        ? {source: 'activation', service: 'locket', order: result.order} : current);
    }).catch(() => {if (!cancelled) setDetailError('Không tải được chi tiết đơn. Vui lòng thử làm mới.');});
    return () => {cancelled = true;};
  }, [selectedIdentity, refreshVersion]);

  const changeFilter = (value: OrderHistoryFilter) => {
    if (value === filter) return;
    request.current++;
    setFilter(value); setPage(0); setItems([]); setTotal(0); setLoading(true); setSelected(null); setDetailError('');
  };
  const refresh = () => setRefreshVersion((version) => version + 1);
  const changePage = (next: number) => {
    request.current++;
    setItems([]); setLoading(true); setError(''); setPage(next);
  };
  const changePageSize = (size: HistoryPageSize) => {
    if (size === pageSize) return;
    request.current++;
    setItems([]); setLoading(true); setError(''); setPage(0); setPageSize(size);
  };

  return <div className="space-y-5">
    <div className="flex items-start justify-between gap-3">
      <div><h2 className="text-lg font-bold text-zinc-900 dark:text-white">Lịch sử đơn hàng</h2>
        <p className="mt-1 text-xs text-zinc-500">Theo dõi đơn Netflix, Locket Gold và Pro; mở chi tiết để thanh toán, nhận key hoặc xem hướng dẫn.</p></div>
      <button type="button" onClick={refresh} className="flex min-h-11 shrink-0 items-center gap-1.5 text-xs text-zinc-500"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Làm mới</button>
    </div>
    <div className="flex flex-wrap gap-2" aria-label="Loại đơn hàng">
      {([['all', 'Tất cả'], ['locket', 'Locket Gold'], ['netflix', 'Netflix']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => changeFilter(value)} className={`seasonal-tab min-h-11 rounded-full px-4 py-2 text-xs font-bold ${filter === value ? 'bg-emerald-600 text-white' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}>{label}</button>)}
    </div>
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    <div className="overflow-x-auto rounded-3xl border border-zinc-200 dark:border-zinc-800">
      <table aria-label="Danh sách đơn hàng" className="block w-full text-left text-xs md:table">
        <thead className="hidden bg-zinc-50 text-zinc-500 dark:bg-zinc-950/50 md:table-header-group"><tr>
          {['Mã đơn', 'Dịch vụ', 'Gói dịch vụ', 'Thanh toán', 'Trạng thái', 'Ngày tạo', 'Thao tác'].map((label) => <th key={label} className="whitespace-nowrap px-4 py-3">{label}</th>)}
        </tr></thead>
        <tbody className="block divide-y divide-zinc-100 dark:divide-zinc-800 md:table-row-group">
          {loading ? <tr><td colSpan={7} className="px-4 py-10 text-center text-zinc-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Đang tải đơn...</td></tr>
            : items.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-zinc-500">Chưa có đơn hàng.</td></tr>
            : items.map((item) => <tr key={identity(item)} className="grid grid-cols-2 items-start gap-x-3 gap-y-2 p-4 hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50 md:table-row md:p-0">
              <td className="min-w-0 break-all font-mono text-[11px] font-semibold text-zinc-500 md:whitespace-nowrap md:px-4 md:py-4">{orderCode(item)}</td>
              <td className="text-right font-semibold text-emerald-700 dark:text-emerald-400 md:px-4 md:py-4 md:text-left">{serviceName(item)}</td>
              <td className="col-span-2 min-w-0 md:min-w-44 md:px-4 md:py-4"><span className="text-sm font-bold md:text-xs">{item.order.plan_name_snapshot}</span>
                <span className="mt-1 block break-words text-[11px] text-zinc-500">{item.source === 'activation' ? `${item.order.duration_days_snapshot} ngày · ${formatAccount(item.order)}`
                  : item.order.duration_days_snapshot != null ? `${item.order.duration_days_snapshot} ngày` : `${item.order.months_snapshot} tháng`}</span></td>
              <td className="pt-1 font-semibold md:whitespace-nowrap md:px-4 md:py-4">{amount(item)}</td>
              <td className="pt-1 text-right font-semibold md:whitespace-nowrap md:px-4 md:py-4 md:text-left">{status(item)}</td>
              <td className="self-center text-[11px] text-zinc-500 md:whitespace-nowrap md:px-4 md:py-4">{new Date(item.order.created_at * 1000).toLocaleString('vi-VN')}</td>
              <td className="text-right md:px-4 md:py-4 md:text-left"><button type="button" aria-label={`Xem đơn ${orderCode(item)}`} onClick={() => {setSelected(item); setDetailError('');}} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-semibold dark:border-zinc-700"><Eye className="h-3.5 w-3.5" />Xem</button></td>
            </tr>)}
        </tbody>
      </table>
    </div>
    <HistoryPagination label="Phân trang đơn hàng" page={page} pageSize={pageSize} total={total} loading={loading} onPageChange={changePage} onPageSizeChange={changePageSize} />
    {selected?.source === 'activation' && <ActivationOrderDetails key={selectedIdentity} selectedOrder={selected.order} onClose={() => setSelected(null)} error={detailError} onRefresh={refresh} />}
    {selected?.source === 'key' && <ModalPortal isOpen onClose={() => setSelected(null)} ariaLabel={`Chi tiết đơn ${selected.order.order_code}`} className="max-w-2xl !rounded-3xl">
      <div className="space-y-4 p-5"><button type="button" onClick={refresh} className="flex items-center gap-2 text-xs font-bold text-zinc-500"><RefreshCw className="h-4 w-4" />Làm mới chi tiết</button>
        <NetflixStore key={selectedIdentity} detailOnly detailOrder={selected.order} onCloseDetail={() => setSelected(null)} refreshVersion={refreshVersion} onBalanceChanged={onBalanceChanged} />
      </div>
    </ModalPortal>}
  </div>;
};
