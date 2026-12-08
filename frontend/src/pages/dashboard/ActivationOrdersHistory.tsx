import React, {useState, useEffect, useCallback, useRef} from 'react';
import type {ActivationOrder} from '../../types/api';
import {fetchUserOrders} from '../../api/endpoints';
import {fetchSpotifyOrders} from '../../api/spotify';
import {CheckCircle2, Clock, Apple, Smartphone, Loader2, ChevronLeft, ChevronRight, Eye} from 'lucide-react';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {ActivationOrderDetails} from './ActivationOrderDetails';
import {formatAccount, orderStatusLabel} from '../../utils/activationOrderPresentation';

export const ActivationOrdersHistory: React.FC<{service: 'locket' | 'spotify'; refreshVersion: number}> = ({service, refreshVersion}) => {
  const serviceRef = useRef(service);
  serviceRef.current = service;
  const requestGeneration = useRef(0);
  const [orders, setOrders] = useState<ActivationOrder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [totalOrders, setTotalOrders] = useState(0);
  const limit = 10;

  // Detail Modal State
  const [selectedOrder, setSelectedOrder] = useState<ActivationOrder | null>(null);
  const loadOrders = useCallback(async (p: number, silent = false) => {
    const generation = ++requestGeneration.current;
    if (!silent) setIsLoading(true);
    try {
      const res = await (service === 'spotify' ? fetchSpotifyOrders : fetchUserOrders)(limit, p * limit);
      if (res && res.success && serviceRef.current === service && generation === requestGeneration.current) {
        setOrders(res.items);
        setSelectedOrder((previous) => previous ? res.items.find((item) => item.id === previous.id) || previous : null);
        setTotalOrders(res.pagination.total);
      }
    } catch {}
    finally {
      if (!silent && generation === requestGeneration.current) setIsLoading(false);
    }
  }, [service]);

  useEffect(() => {
    loadOrders(page);
    return () => {requestGeneration.current++;};
  }, [page, loadOrders, refreshVersion]);

  useLiveRefresh(() => loadOrders(page, true), 8_000);

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-zinc-900 dark:text-white">
            {service === 'spotify' ? 'Đơn Spotify Premium' : 'Đơn Locket Gold / Pro thủ công'}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {service === 'spotify' ? 'Theo dõi đơn Spotify và thông tin hỗ trợ.' : 'Theo dõi trạng thái, tiến trình kích hoạt và lấy hướng dẫn theo thiết bị.'}
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin text-amber-500 mx-auto mb-2" />
          <span>Đang tải danh sách đơn...</span>
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 dark:border-zinc-800 p-7 sm:p-10 text-center bg-white/60 dark:bg-zinc-900/40">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Bạn chưa có đơn kích hoạt Locket Gold nào.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60">
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 md:hidden">
            {orders.map((ord) => (
              <article key={ord.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono font-bold text-zinc-400">ĐƠN #{ord.id}</p>
                    <h4 className="mt-0.5 truncate text-sm font-bold text-zinc-900 dark:text-white">{ord.plan_name_snapshot}</h4>
                    <p className="text-[11px] text-zinc-500">
                      {ord.duration_days_snapshot} ngày · {formatAccount(ord)}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    ord.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : ord.status === 'failed' || ord.status === 'cancelled'
                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}>
                    {orderStatusLabel(ord)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-zinc-50 dark:bg-zinc-950/50 p-3 text-[11px]">
                  <div>
                    <span className="block text-zinc-400">{service === 'spotify' ? 'Dịch vụ' : 'Thiết bị'}</span>
                    <span className="mt-0.5 flex items-center gap-1 font-semibold text-zinc-700 dark:text-zinc-300">
                      {service === 'spotify' ? 'Spotify Premium' : <>{ord.platform === 'ios' ? <Apple className="h-3 w-3" /> : <Smartphone className="h-3 w-3" />}{ord.platform === 'ios' ? 'iPhone/iPad' : 'Android'}</>}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-zinc-400">Thanh toán</span>
                    <span className="mt-0.5 block font-semibold text-zinc-700 dark:text-zinc-300">
                      {ord.payment_method === 'coin'
                        ? `${new Intl.NumberFormat('vi-VN').format(ord.price_coin_snapshot)} Coin`
                        : `${new Intl.NumberFormat('vi-VN').format(ord.price_vnd_snapshot)} đ`}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedOrder(ord)}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 text-xs font-bold text-zinc-700 dark:text-zinc-200"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Xem chi tiết
                </button>
              </article>
            ))}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/40 text-zinc-500 font-semibold">
                <tr>
                  <th className="py-3 px-4">Mã đơn</th>
                  <th className="py-3 px-4">Gói dịch vụ</th>
                  <th className="py-3 px-4">Tài khoản</th>
                  <th className="py-3 px-4">Thiết bị</th>
                  <th className="py-3 px-4">Thanh toán</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {orders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                    <td className="py-3.5 px-4 font-mono font-bold text-zinc-900 dark:text-white">
                      #{ord.id}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">{ord.plan_name_snapshot}</span>
                      <span className="block text-[10px] text-zinc-400">{ord.duration_days_snapshot} ngày</span>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-amber-600 dark:text-amber-400">
                      {formatAccount(ord)}
                    </td>
                    <td className="py-3.5 px-4">
                      {service === 'spotify' ? <span className="text-xs text-emerald-600">Spotify Premium</span> : ord.platform === 'ios' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          <Apple className="h-3 w-3" />
                          <span>iOS</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          <Smartphone className="h-3 w-3" />
                          <span>Android</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                        {ord.payment_method === 'coin'
                          ? `${new Intl.NumberFormat('vi-VN').format(ord.price_coin_snapshot)} Coin`
                          : `${new Intl.NumberFormat('vi-VN').format(ord.price_vnd_snapshot)} đ`}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {ord.status === 'completed' && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{orderStatusLabel(ord)}</span>
                        </span>
                      )}
                      {ord.status === 'processing' && (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold text-[11px]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{orderStatusLabel(ord)}</span>
                        </span>
                      )}
                      {ord.status === 'queued' && (
                        <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-semibold text-[11px]">
                          <Clock className="h-3.5 w-3.5" />
                          <span>Đang xếp hàng</span>
                        </span>
                      )}
                      {ord.status === 'awaiting_payment' && (
                        <span className="text-zinc-500 font-medium text-[11px]">
                          Chờ thanh toán
                        </span>
                      )}
                      {ord.status === 'paid' && (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold text-[11px]">
                          {orderStatusLabel(ord)}
                        </span>
                      )}
                      {ord.status === 'failed' && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold text-[11px]">
                          Thất bại
                        </span>
                      )}
                      {ord.status === 'refunded' && (
                        <span className="text-purple-600 dark:text-purple-400 font-semibold text-[11px]">
                          Đã hoàn Coin
                        </span>
                      )}
                      {ord.status === 'cancelled' && (
                        <span className="text-zinc-500 font-semibold text-[11px]">
                          Đã hủy
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(ord)}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Xem</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalOrders > limit && (
            <div className="flex items-center justify-between p-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
              <span className="text-zinc-500">
                Hiển thị {page * limit + 1} - {Math.min((page + 1) * limit, totalOrders)} trên {totalOrders} đơn
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="p-1 rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 font-semibold text-zinc-800 dark:text-zinc-200">
                  {page + 1} / {Math.ceil(totalOrders / limit)}
                </span>
                <button
                  type="button"
                  disabled={(page + 1) * limit >= totalOrders}
                  onClick={() => setPage((p) => p + 1)}
                  className="p-1 rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedOrder && <ActivationOrderDetails selectedOrder={selectedOrder} service={service} onClose={() => setSelectedOrder(null)} />}
    </div>
  );
};
