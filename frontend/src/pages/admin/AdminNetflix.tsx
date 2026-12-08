import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Settings2, ShieldAlert } from 'lucide-react';
import { ApiError } from '../../api/client';
import { fetchAdminNetflix, resumeAdminNetflixProvider, syncAdminNetflixCatalog, updateAdminNetflixProduct } from '../../api/netflix';
import type { AdminNetflixProduct } from '../../api/netflix';
import { NetflixTelegramStatus } from '../../components/admin/NetflixTelegramStatus';
import { useAdminRefresh } from '../../hooks/useAdminRefresh';
import type { AdminNetflixNotifications } from '../../api/netflix';

const money = (value: number | null) => value == null ? '—' : `${value.toLocaleString('vi-VN')} ₫`;

export const AdminNetflix: React.FC<{onGoToTransactions?: () => void}> = ({onGoToTransactions}) => {
  const [products, setProducts] = useState<AdminNetflixProduct[]>([]);
  const [status, setStatus] = useState<{enabled: boolean; worker_enabled: boolean; configured: boolean; encryption_configured: boolean; paused: boolean; pause_reason: string | null} | null>(null);
  const [notifications, setNotifications] = useState<AdminNetflixNotifications | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestGeneration = useRef(0);

  const refresh = useCallback(async () => {
    const generation = ++requestGeneration.current;
    const overview = await fetchAdminNetflix();
    if (generation !== requestGeneration.current) return;
    setProducts(overview.products);
    setStatus(overview.status);
    setNotifications(overview.notifications ?? null);
    setPrices((prev) => Object.fromEntries(overview.products.map((p) => [p.plan_code, prev[p.plan_code] ?? String(p.retail_price_vnd)])));
    setEnabled((prev) => Object.fromEntries(overview.products.map((p) => [p.plan_code, prev[p.plan_code] ?? Boolean(p.is_enabled)])));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void refresh().catch(() => {if (!cancelled) setError('Không tải được dữ liệu quản lý cửa hàng key.');})
      .finally(() => {if (!cancelled) setLoading(false);});
    return () => {cancelled = true; requestGeneration.current++;};
  }, [refresh]);

  useAdminRefresh(async () => {
    setError('');
    try { await refresh(); }
    catch { setError('Không tải được dữ liệu quản lý cửa hàng key.'); }
  });

  const run = async (label: string, action: () => Promise<unknown>, success: string) => {
    setBusy(label); setError(''); setMessage('');
    try { await action(); await refresh(); setMessage(success); }
    catch (reason) { setError(reason instanceof ApiError ? `Thao tác thất bại: ${reason.message}` : 'Thao tác thất bại.'); }
    finally { setBusy(''); }
  };

  const sync = () => void run('sync', async () => {
    const result = await syncAdminNetflixCatalog();
    setProducts(result.products);
    setPrices((prev) => Object.fromEntries(result.products.map((p) => [p.plan_code, prev[p.plan_code] ?? String(p.retail_price_vnd)])));
  }, 'Đã đồng bộ danh mục nhà cung cấp.');

  const save = (product: AdminNetflixProduct) => {
    const price = Number(prices[product.plan_code]);
    if (!Number.isInteger(price) || price < 0 || price % 1000 !== 0) {
      setError('Giá bán phải là số nguyên không âm và chia hết cho 1.000.'); return;
    }
    void run(`save:${product.plan_code}`, () => updateAdminNetflixProduct(product.plan_code, {
      display_name: product.display_name, retail_price_vnd: price, is_enabled: Boolean(enabled[product.plan_code]),
    }), `Đã lưu ${product.display_name}.`);
  };

  const configsMissing = status && (!status.configured || !status.encryption_configured || !status.enabled || !status.worker_enabled);

  return <div className="admin-page space-y-5">
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-bold text-white">Cửa hàng key Netflix & Locket</h2><p className="mt-1 text-xs text-zinc-400">Đồng bộ danh mục, quản lý giá bán và tồn kho. Đơn mua key và đối soát được quản lý trong Giao dịch.</p></div>
        <button type="button" disabled={!!busy} onClick={sync} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-500 px-3.5 text-xs font-extrabold text-zinc-950 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />Đồng bộ nhà cung cấp</button>
      </div>
      {configsMissing && <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>Chưa sẵn sàng bán hết: cài đặt <code>LUNAKEY_NETFLIX_API_KEY</code>, <code>LUNAKEY_NETFLIX_API_SECRET</code>, <code>NETFLIX_KEY_ENCRYPTION_KEY</code>, bật <code>NETFLIX_ENABLED</code> và <code>NETFLIX_WORKER_ENABLED</code> trong môi trường backend rồi khởi động lại.</span></div>}
      {status && <div className="mt-4 flex flex-wrap gap-2 text-[11px]">{[
        ['Bán', status.enabled, 'đã bật', 'đã tắt'], ['Worker', status.worker_enabled, 'đã bật', 'đã tắt'],
        ['API', status.configured, 'đã cấu hình', 'thiếu cấu hình'], ['Mã hóa', status.encryption_configured, 'đã cấu hình', 'thiếu cấu hình'],
        ['Xử lý nhà cung cấp', !status.paused, 'đang cho phép', 'tạm dừng'],
      ].map(([label, ok, active, inactive]) => <span key={String(label)} className={`rounded-full border px-2.5 py-1 ${ok ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300' : 'border-rose-500/20 bg-rose-500/5 text-rose-300'}`}>{String(label)}: {ok ? active : inactive}</span>)}</div>}
      {status?.paused && <p className="mt-3 text-xs text-rose-300">Đã tạm dừng tự động sau lỗi nhà cung cấp: {status.pause_reason || 'cần kiểm tra cấu hình và liên hệ nhà cung cấp'}.</p>}
      {status?.paused && <button type="button" disabled={!!busy || !status.configured} onClick={() => void run('resume', () => resumeAdminNetflixProvider(), 'Đã bật lại xử lý đơn key.')} className="mt-3 rounded-lg border border-emerald-500/30 px-3 py-2 text-xs font-bold text-emerald-300 disabled:opacity-50">Bật lại sau khi đã kiểm tra cấu hình</button>}
    </section>

    <button type="button" onClick={() => onGoToTransactions ? onGoToTransactions() : window.location.assign('/admin?tab=payments')} className="min-h-10 rounded-xl border border-amber-500/30 px-4 py-2 text-xs font-bold text-amber-600">Xem đơn trong Giao dịch</button>

    {notifications && <NetflixTelegramStatus notifications={notifications} />}

    {message && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-300">{error}</p>}

    <section className="space-y-3">
      <div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-amber-400" /><h3 className="text-sm font-bold text-white">Gói, giá bán và tồn kho</h3></div>
      {loading ? <p className="text-xs text-zinc-500">Đang tải...</p> : products.length === 0 ? <div className="rounded-xl border border-dashed border-zinc-700 p-5 text-center text-xs text-zinc-500">Chưa có danh mục đã đồng bộ. Nhấn “Đồng bộ nhà cung cấp” sau khi cấu hình API.</div> : <div className="grid gap-3 xl:grid-cols-2">
        {products.map((product) => <article key={product.plan_code} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase text-zinc-500">{product.plan_code}</p><h4 className="mt-1 text-sm font-bold text-white">{product.display_name}</h4><p className="mt-1 text-xs text-zinc-400">{product.product_type === 'locket' ? 'Locket Gold key' : 'Netflix'} · {product.duration_days != null ? `${product.duration_days} ngày` : `${product.months} tháng`}</p></div><div className="text-right text-xs text-zinc-400">Tồn kho: <strong className="text-white">{product.provider_stock}</strong><br />Giá nhập: {money(product.provider_price_vnd)}</div></div>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="basis-full sm:basis-40 flex-1 text-[11px] text-zinc-400">Giá bán VND<input inputMode="numeric" value={prices[product.plan_code] ?? ''} onChange={(e) => setPrices((prev) => ({...prev,[product.plan_code]:e.target.value}))} className="mt-1 min-h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm font-bold text-white outline-none focus:border-amber-500" /></label>
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-zinc-700 px-3 text-xs text-zinc-300"><input type="checkbox" checked={Boolean(enabled[product.plan_code])} onChange={(e) => setEnabled((prev) => ({...prev,[product.plan_code]:e.target.checked}))} />Mở bán</label>
            <button type="button" disabled={!!busy} onClick={() => save(product)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-zinc-100 px-3 text-xs font-bold text-zinc-900 disabled:opacity-50"><Check className="h-3.5 w-3.5" />Lưu</button>
          </div>
        </article>)}
      </div>}
    </section>


  </div>;
};
