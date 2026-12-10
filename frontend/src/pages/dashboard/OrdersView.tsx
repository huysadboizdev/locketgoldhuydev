import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Eye, LoaderCircle, RefreshCw} from 'lucide-react';
import {fetchOrderDetail, fetchOrderHistory} from '../../api/endpoints';
import type {OrderHistoryEntry, OrderHistoryFilter} from '../../types/orderHistory';
import {formatAccount, orderStatusLabel} from '../../utils/activationOrderPresentation';
import {ModalPortal} from '../../components/common/ModalPortal';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {ActivationOrderDetails} from './ActivationOrderDetails';
import {NetflixStore} from './NetflixStore';

const noop = () => undefined;
const PAGE_SIZE = 20;
const identity = (entry: OrderHistoryEntry) => `${entry.source}:${entry.order.id}`;
const orderCode = (entry: OrderHistoryEntry) => entry.source === 'key' ? entry.order.order_code : `#${entry.order.id}`;
const serviceName = (entry: OrderHistoryEntry) => entry.service === 'netflix' ? 'Netflix'
  : entry.source === 'activation' && entry.order.activation_provider_snapshot === 'manual_locket_pro' ? 'Locket Gold Pro 4 in 1' : 'Locket Gold';
const keyStatus: Record<string, string> = {awaiting_payment: 'Chờ thanh toán', queued: 'Đang xếp hàng', processing: 'Đang lấy key',
  completed: 'Đã giao key', failed: 'Giao key thất bại', cancelled: 'Đã hủy', refunded: 'Đã hoàn tiền',
  refund_pending: 'Chờ hoàn tiền', awaiting_reconciliation: 'Đang đối soát'};
const status = (entry: OrderHistoryEntry) => entry.source === 'activation' ? orderStatusLabel(entry.order)
  : entry.service === 'locket' && entry.order.status === 'completed' ? 'Đã giao mã' : keyStatus[entry.order.status] || entry.order.status;
const amount = (entry: OrderHistoryEntry) => entry.source === 'activation' && entry.order.is_free_trial ? 'Dùng thử miễn phí · 0đ' : entry.order.payment_method === 'coin'
  ? `${(entry.source === 'key' ? entry.order.coin_amount : entry.order.price_coin_snapshot).toLocaleString('vi-VN')} Coin`
  : `${(entry.source === 'key' ? entry.order.amount_vnd : entry.order.price_vnd_snapshot).toLocaleString('vi-VN')} ₫`;

export const OrdersView: React.FC<{onBalanceChanged?: () => void}> = ({onBalanceChanged = noop}) => {
  const [filter, setFilter] = useState<OrderHistoryFilter>('all');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<OrderHistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<OrderHistoryEntry | null>(null);
  const [detailError, setDetailError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const request = useRef(0);
  const criteria = useRef({filter, page});
  criteria.current = {filter, page};
  const balanceCallback = useRef(onBalanceChanged);
  balanceCallback.current = onBalanceChanged;
  const knownStatuses = useRef<Record<string, string>>({});

  const loadHistory = useCallback(async (silent = false) => {
    const generation = ++request.current;
    if (!silent) setLoading(true);
    try {
      const result = await fetchOrderHistory(PAGE_SIZE, page * PAGE_SIZE, filter);
      if (generation !== request.current || criteria.current.filter !== filter || criteria.current.page !== page) return;
      if (!result.success) throw new Error('history unavailable');
      setItems(result.items);
      setTotal(result.pagination.total);
      setError('');
      const lastPage = Math.max(0, Math.ceil(result.pagination.total / PAGE_SIZE) - 1);
      if (page > lastPage) setPage(lastPage);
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
  }, [filter, page]);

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

  return <div className="space-y-5">
    <div className="flex items-start justify-between gap-3">
      <div><h2 className="text-lg font-bold text-zinc-900 dark:text-white">Lịch sử đơn hàng</h2>
        <p className="mt-1 text-xs text-zinc-500">Theo dõi đơn Netflix, Locket Gold và Pro; mở chi tiết để thanh toán, nhận key hoặc xem hướng dẫn.</p></div>
      <button type="button" onClick={refresh} className="flex min-h-10 shrink-0 items-center gap-1.5 text-xs text-zinc-500"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Làm mới</button>
    </div>
    <div className="flex flex-wrap gap-2" aria-label="Loại đơn hàng">
      {([['all', 'Tất cả'], ['locket', 'Locket Gold'], ['netflix', 'Netflix']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => changeFilter(value)} className={`seasonal-tab rounded-full px-4 py-2 text-xs font-bold ${filter === value ? 'bg-emerald-600 text-white' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}>{label}</button>)}
    </div>
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    <div className="overflow-x-auto rounded-3xl border border-zinc-200 dark:border-zinc-800">
      <table aria-label="Danh sách đơn hàng" className="w-full text-left text-xs">
        <thead className="bg-zinc-50 text-zinc-500 dark:bg-zinc-950/50"><tr>
          {['Mã đơn', 'Dịch vụ', 'Gói dịch vụ', 'Thanh toán', 'Trạng thái', 'Ngày tạo', 'Thao tác'].map((label) => <th key={label} className="whitespace-nowrap px-4 py-3">{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {loading ? <tr><td colSpan={7} className="px-4 py-10 text-center text-zinc-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Đang tải đơn...</td></tr>
            : items.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-zinc-500">Chưa có đơn hàng.</td></tr>
            : items.map((item) => <tr key={identity(item)} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50">
              <td className="whitespace-nowrap px-4 py-4 font-mono text-[11px] font-semibold">{orderCode(item)}</td>
              <td className="px-4 py-4 font-semibold">{serviceName(item)}</td>
              <td className="min-w-44 px-4 py-4"><span className="font-bold">{item.order.plan_name_snapshot}</span>
                <span className="mt-1 block text-[11px] text-zinc-500">{item.source === 'activation' ? `${item.order.duration_days_snapshot} ngày · ${formatAccount(item.order)}`
                  : item.order.duration_days_snapshot != null ? `${item.order.duration_days_snapshot} ngày` : `${item.order.months_snapshot} tháng`}</span></td>
              <td className="whitespace-nowrap px-4 py-4">{amount(item)}</td>
              <td className="whitespace-nowrap px-4 py-4 font-semibold">{status(item)}</td>
              <td className="whitespace-nowrap px-4 py-4 text-[11px] text-zinc-500">{new Date(item.order.created_at * 1000).toLocaleString('vi-VN')}</td>
              <td className="px-4 py-4"><button type="button" aria-label={`Xem đơn ${orderCode(item)}`} onClick={() => {setSelected(item); setDetailError('');}} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-semibold dark:border-zinc-700"><Eye className="h-3.5 w-3.5" />Xem</button></td>
            </tr>)}
        </tbody>
      </table>
    </div>
    <nav aria-label="Phân trang đơn hàng" className="flex items-center justify-between gap-3 text-xs">
      <span>Trang {page + 1}/{Math.max(1, Math.ceil(total / PAGE_SIZE))} · {total} đơn</span>
      <div className="flex gap-2">
        <button type="button" disabled={loading || page === 0} onClick={() => {request.current++; setLoading(true); setPage((current) => current - 1);}} className="rounded-xl border px-3 py-2 disabled:opacity-40">Trang trước</button>
        <button type="button" disabled={loading || (page + 1) * PAGE_SIZE >= total} onClick={() => {request.current++; setLoading(true); setPage((current) => current + 1);}} className="rounded-xl border px-3 py-2 disabled:opacity-40">Trang sau</button>
      </div>
    </nav>
    {selected?.source === 'activation' && <ActivationOrderDetails key={selectedIdentity} selectedOrder={selected.order} onClose={() => setSelected(null)} error={detailError} onRefresh={refresh} />}
    {selected?.source === 'key' && <ModalPortal isOpen onClose={() => setSelected(null)} ariaLabel={`Chi tiết đơn ${selected.order.order_code}`} className="max-w-2xl !rounded-3xl">
      <div className="space-y-4 p-5"><button type="button" onClick={refresh} className="flex items-center gap-2 text-xs font-bold text-zinc-500"><RefreshCw className="h-4 w-4" />Làm mới chi tiết</button>
        <NetflixStore key={selectedIdentity} detailOnly detailOrder={selected.order} onCloseDetail={() => setSelected(null)} refreshVersion={refreshVersion} onBalanceChanged={onBalanceChanged} />
      </div>
    </ModalPortal>}
  </div>;
};
