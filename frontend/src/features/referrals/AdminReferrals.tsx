import {useCallback, useEffect, useRef, useState} from 'react';
import {Gift, RefreshCw} from 'lucide-react';
import {AdminPagination} from '../../components/admin/AdminPagination';
import {useAdminRefresh} from '../../hooks/useAdminRefresh';
import {fetchAdminRedemptions, fetchReferralConfig, fetchReferralUsers, saveReferralConfig, transitionRedemption} from './api';
import type {Redemption, RedemptionAction, ReferralConfig, ReferralUser, RewardCatalogProduct} from './types';
import {formatReferralDate, formatRewardStock, statusLabel} from './types';
import './referrals.css';

type Selection = {row: Redemption; action: RedemptionAction};
const actionName: Record<RedemptionAction, string> = {start: 'Nhận xử lý', complete: 'Xác nhận đã giao', reject: 'Từ chối', review: 'Chuyển chờ đối soát', release: 'Đối soát không giao, trả tháng'};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Thao tác chưa thành công. Vui lòng thử lại.';

export function AdminReferrals() {
  const [config, setConfig] = useState<ReferralConfig | null>(null), [products, setProducts] = useState<RewardCatalogProduct[]>([]);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'redemptions' | 'users'>('redemptions');
  const [status, setStatus] = useState(''), [query, setQuery] = useState(''), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [total, setTotal] = useState(0);
  const [rows, setRows] = useState<(Redemption | ReferralUser)[]>([]), [listLoading, setListLoading] = useState(true), [listError, setListError] = useState('');
  const [selection, setSelection] = useState<Selection | null>(null), [note, setNote] = useState('');
  const mounted = useRef(false), configSeq = useRef(0), listSeq = useRef(0), dirty = useRef(false), editVersion = useRef(0);
  const savingRef = useRef(false), busyRef = useRef(false);

  const loadConfig = useCallback(async () => {
    if (savingRef.current) return;
    const id = ++configSeq.current;
    try {
      const result = await fetchReferralConfig();
      if (!mounted.current || id !== configSeq.current || savingRef.current) return;
      if (!result.success) throw new Error('Không thể tải cấu hình referral.');
      setProducts(result.products || []);
      if (!dirty.current) setConfig({...result.config, reward_source: 'locket_gold'});
      setError('');
    } catch (err) {if (mounted.current && id === configSeq.current) setError(errorMessage(err));}
    finally {if (mounted.current && id === configSeq.current) setLoading(false);}
  }, []);

  const loadList = useCallback(async () => {
    const id = ++listSeq.current; setListLoading(true);
    try {
      const result = await (tab === 'redemptions' ? fetchAdminRedemptions(page, status, search) : fetchReferralUsers(page, search));
      if (!mounted.current || id !== listSeq.current) return;
      if (!result.success) throw new Error('Không thể tải dữ liệu referral.');
      setRows(result.items); setTotal(result.pagination.total); setListError('');
      if (page > 0 && page * 10 >= result.pagination.total) setPage(Math.max(0, Math.ceil(result.pagination.total / 10) - 1));
    } catch (err) {if (mounted.current && id === listSeq.current) {setRows([]); setListError(errorMessage(err));}}
    finally {if (mounted.current && id === listSeq.current) setListLoading(false);}
  }, [tab, page, status, search]);
  const latestList = useRef(loadList);
  latestList.current = loadList;

  useEffect(() => {mounted.current = true; void loadConfig(); return () => {mounted.current = false; configSeq.current++; listSeq.current++;};}, [loadConfig]);
  useEffect(() => {setRows([]); void loadList(); return () => {listSeq.current++;};}, [loadList]);
  useAdminRefresh(async () => {await Promise.all([loadConfig(), loadList()]);});

  const edit = (patch: Partial<ReferralConfig>) => {
    dirty.current = true; editVersion.current++; setNotice(''); setConfig(value => value ? {...value, ...patch} : value);
  };
  const save = async () => {
    if (!config || savingRef.current) return;
    const version = editVersion.current; configSeq.current++; savingRef.current = true; setSaving(true); setError(''); setNotice('');
    try {
      const result = await saveReferralConfig({enabled: config.enabled, redemption_enabled: config.redemption_enabled, reward_source: 'locket_gold'});
      if (!mounted.current) return;
      if (!result.success) throw new Error('Không thể lưu cấu hình referral.');
      if (version === editVersion.current) {setConfig(result.config); dirty.current = false;}
      setNotice('Đã lưu cấu hình referral.');
    } catch (err) {if (mounted.current) setError(errorMessage(err));}
    finally {savingRef.current = false; if (mounted.current) setSaving(false);}
  };
  const transition = async () => {
    if (!selection || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const result = await transitionRedemption(selection.row.id, selection.action, note.trim());
      if (!mounted.current) return;
      if (!result.success) throw new Error('Chưa thể cập nhật yêu cầu.');
      setSelection(null); setNote(''); setNotice('Đã cập nhật yêu cầu và sổ thưởng.'); await latestList.current();
    } catch (err) {if (mounted.current) setError(errorMessage(err));}
    finally {busyRef.current = false; if (mounted.current) setBusy(false);}
  };
  const actions = (row: Redemption): RedemptionAction[] => row.reward_source === 'locket_gold' ? [] : row.status === 'pending' ? ['start', 'reject'] : row.status === 'processing' ? ['complete', 'review'] : row.status === 'review' ? ['complete', 'release'] : [];

  return <section aria-label="Quản trị referral" className="referral-view space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-extrabold"><Gift className="h-5 w-5 text-amber-500"/>Giới thiệu và quà thưởng</h2><p className="mt-2 text-sm text-zinc-500">Từ 12 điểm, khách chọn một gói Locket Gold 1/3/6/12 tháng. Toàn bộ điểm chỉ về 0 sau khi giao key thành công. Lịch sử đã dùng luôn được giữ.</p></div><button type="button" className="referral-button" disabled={loading || saving || busy} onClick={() => void Promise.all([loadConfig(), loadList()])}><RefreshCw className="h-4 w-4"/>Làm mới referral</button></header>
    {error && <p role="alert" className="referral-alert">{error}</p>}
    {notice && <p role="status" className="referral-notice">{notice}</p>}
    {loading && <p role="status">Đang tải cấu hình referral…</p>}
    {config && <form className="referral-panel space-y-4" onSubmit={event => {event.preventDefault(); void save();}}>
      <h3 className="font-bold">Cấu hình chương trình</h3>
      <div className="flex flex-wrap gap-x-6 gap-y-3"><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={config.enabled} onChange={e => edit({enabled: e.target.checked})}/>Bật ghi nhận referral</label><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={config.redemption_enabled} onChange={e => edit({redemption_enabled: e.target.checked})}/>Bật đổi thưởng</label></div>
      <p className="text-sm font-semibold">Nguồn thưởng: các gói trong mục Locket Gold</p>
      <div className="grid gap-3 sm:grid-cols-2">{products.map(product => <article key={product.plan_code} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700"><h4 className="text-sm font-bold">{product.name}</h4><p className="mt-2 text-xs text-zinc-500">{product.months} tháng · {formatRewardStock(product)}</p></article>)}</div>
      {products.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Chưa có gói Locket Gold 1/3/6/12 tháng phù hợp. Kiểm tra đồng bộ và bật gói tại mục Netflix & Locket key.</p>}
      <p className="text-xs text-zinc-500">Mỗi người mua hợp lệ đóng góp 1 điểm. Khách nhận một key đúng gói Locket Gold đã chọn và dùng toàn bộ điểm, gồm cả điểm thêm trong lúc chờ. Giao thất bại giữ nguyên điểm. Hệ thống dùng chung tồn kho với cửa hàng, không trừ Coin hoặc tạo QR cho phần thưởng.</p>
      <button type="submit" className="referral-primary" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu cấu hình referral'}</button>
    </form>}
    <div className="referral-panel space-y-4">
      <div role="tablist" aria-label="Dữ liệu referral" className="flex flex-wrap gap-2">{([['redemptions', 'Yêu cầu đổi thưởng'], ['users', 'Người giới thiệu']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={`referral-button ${tab === key ? 'referral-selected' : ''}`} onClick={() => {setTab(key); setPage(0); setSelection(null);}}>{label}</button>)}</div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {event.preventDefault(); setSearch(query.trim()); setPage(0); setSelection(null);}}>
        <label className="min-w-0 flex-1 text-xs font-semibold">Tìm kiếm<input className="referral-input mt-2 w-full" value={query} maxLength={200} onChange={e => setQuery(e.target.value)} placeholder="Tài khoản hoặc mã yêu cầu"/></label>
        {tab === 'redemptions' && <label className="text-xs font-semibold">Trạng thái<select className="referral-input mt-2 block" value={status} onChange={e => {setStatus(e.target.value); setPage(0); setSelection(null);}}><option value="">Tất cả</option>{['pending', 'processing', 'review', 'completed', 'rejected', 'released'].map(value => <option key={value} value={value}>{statusLabel[value]}</option>)}</select></label>}
        <button type="submit" className="referral-button">Tìm kiếm</button>
      </form>
      {listError && <p role="alert" className="referral-alert">{listError}</p>}
      {selection && <div className="referral-confirm space-y-3" role="region" aria-label="Xác nhận xử lý thưởng">
        <p className="font-bold">{actionName[selection.action]} #{selection.row.id}</p>
        <p className="break-all text-sm">{selection.row.recipient} · {selection.row.plan_name} · {selection.row.months} tháng</p>
        {selection.action === 'release' && <p className="text-sm">Chỉ trả tháng sau khi đã đối soát chắc chắn chưa giao quyền lợi. Không dùng thao tác này khi kết quả còn chưa rõ.</p>}
        <label htmlFor="referral-action-note" className="block text-sm font-semibold">Lý do hoặc bằng chứng giao thưởng</label>
        <textarea id="referral-action-note" rows={3} className="referral-input w-full" maxLength={2000} value={note} onChange={e => setNote(e.target.value)} disabled={busy}/>
        <div className="flex flex-wrap gap-2"><button type="button" className="referral-primary" disabled={busy || (selection.action !== 'start' && note.trim().length < 5)} onClick={() => void transition()}>{busy ? 'Đang cập nhật…' : 'Xác nhận thao tác'}</button><button type="button" className="referral-button" disabled={busy} onClick={() => {setSelection(null); setNote('');}}>Hủy</button></div>
      </div>}
      {listLoading ? <p role="status">Đang tải dữ liệu…</p> : rows.length === 0 ? <p className="py-5 text-sm text-zinc-500">Chưa có dữ liệu phù hợp.</p> : <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">{rows.map(row => <li key={row.id} className="space-y-3 py-4 text-sm">
        {'recipient' in row ? <><div className="flex flex-wrap justify-between gap-2"><strong>#{row.id} · {row.username || `Người dùng #${row.user_id ?? '—'}`}</strong><span className="referral-status">{statusLabel[row.status] || row.status}</span></div><p className="break-all">{row.recipient ? `${row.recipient} · ` : ''}{row.plan_name} · {row.months} tháng</p><p className="text-xs text-zinc-500">Tạo: {formatReferralDate(row.created_at)} · Hoàn tất: {formatReferralDate(row.completed_at)}</p>{row.note && <p className="break-words text-zinc-500">{row.note}</p>}{row.reward_source === 'locket_gold' && <p className="text-xs text-zinc-500">Giao key tự động từ Locket Gold{row.key_order_id ? ` · Đơn key #${row.key_order_id}` : ''}. <a href="/admin?tab=payments" className="font-semibold text-amber-700 underline dark:text-amber-300">Xem và đối soát tại Giao dịch</a></p>}<div className="flex flex-wrap gap-2">{actions(row).map(action => <button key={action} type="button" aria-label={`${actionName[action]} #${row.id}`} className="referral-button" disabled={busy} onClick={() => {setSelection({row, action}); setNote(''); setError('');}}>{actionName[action]}</button>)}</div></> : <><strong>{row.username}</strong><p className="text-zinc-500">{row.registered_count} đăng ký · {row.qualified_count} người mua · Vòng hiện tại {row.progress}/12 · {row.completed_cycles} vòng đã chốt</p>{typeof row.points === 'number' ? <p>{`Điểm hiện tại: ${row.points} điểm · Đã dùng: ${row.used_points ?? 0} điểm`}{(row.debt_points ?? 0) > 0 ? ` · Cần bù: ${row.debt_points} điểm` : ''}</p> : <p>Có thể dùng: <strong>{row.available_months}</strong> tháng · Đã dùng: {row.used_months} tháng{row.debt_months > 0 ? ` · Cần bù: ${row.debt_months} tháng` : ''}</p>}</>}
      </li>)}</ul>}
      {!listLoading && <AdminPagination page={page + 1} pages={Math.ceil(total / 10)} total={total} itemLabel={tab === 'users' ? 'người giới thiệu' : 'yêu cầu'} onPageChange={value => {setPage(value - 1); setSelection(null);}}/>}
    </div>
  </section>;
}
