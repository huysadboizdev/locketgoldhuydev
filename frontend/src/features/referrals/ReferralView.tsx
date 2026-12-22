import {useCallback, useEffect, useRef, useState} from 'react';
import {Copy, Gift, RefreshCw, Users} from 'lucide-react';
import {HistoryPagination, type HistoryPageSize} from '../../components/common/HistoryPagination';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {ApiError} from '../../api/client';
import {fetchNetflixOrder} from '../../api/netflix';
import type {NetflixOrder} from '../../types/netflix';
import {KeyDeliveryActions} from '../../components/KeyDeliveryActions';
import {createRedemption, fetchInvitees, fetchLedger, fetchRedemptions, fetchReferral} from './api';
import type {Invitee, LedgerEntry, Redemption, RedemptionMonths, ReferralSummary} from './types';
import {blockedReason, formatReferralDate, formatRewardStock, ledgerLabel, REDEMPTION_MONTHS, statusLabel} from './types';
import './referrals.css';

type HistoryTab = 'redemptions' | 'invitees' | 'ledger';
const message = (err: unknown) => err instanceof Error ? err.message : 'Không thể tải chương trình giới thiệu. Vui lòng thử lại.';

export function ReferralView() {
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [recipient, setRecipient] = useState(''), [confirming, setConfirming] = useState(false);
  const [months, setMonths] = useState<RedemptionMonths>(1);
  const [selectedCode, setSelectedCode] = useState('');
  const [keyDetail, setKeyDetail] = useState<{redemptionId: number; order: NetflixOrder} | null>(null);
  const [keyLoading, setKeyLoading] = useState<number | null>(null), [keyError, setKeyError] = useState('');
  const [tab, setTab] = useState<HistoryTab>('redemptions');
  const [page, setPage] = useState(0), [size, setSize] = useState<HistoryPageSize>(10);
  const [rows, setRows] = useState<(Invitee | LedgerEntry | Redemption)[]>([]);
  const [total, setTotal] = useState(0), [historyLoading, setHistoryLoading] = useState(true), [historyError, setHistoryError] = useState('');
  const mounted = useRef(false), sequence = useRef(0), historySequence = useRef(0), busyRef = useRef(false);
  const attempt = useRef<{recipient: string; idempotency_key: string; months: RedemptionMonths; plan_code?: string} | null>(null);
  const keySequence = useRef(0);
  const catalogSource = summary?.reward_source === 'locket_gold';
  const selectedProduct = summary?.reward_products?.find(product => product.plan_code === selectedCode);
  const chosenMonths = catalogSource ? selectedProduct?.months ?? 1 : months;
  const packageAvailable = !catalogSource || Boolean(selectedProduct?.available && selectedProduct.stock > 0);
  const balanceInsufficient = Boolean(summary && (catalogSource ? (summary.points ?? summary.progress) < summary.threshold : summary.available_months < chosenMonths));

  const load = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const response = await fetchReferral();
      if (!mounted.current || id !== sequence.current) return;
      if (!response.success || !response.referral) throw new Error('Không thể tải thông tin referral.');
      setSummary(response.referral); setError('');
      setSelectedCode(previous => previous || response.referral.reward_products?.find(product => product.available && product.stock > 0)?.plan_code || '');
    } catch (err) {if (mounted.current && id === sequence.current) setError(message(err));}
    finally {if (mounted.current && id === sequence.current) setLoading(false);}
  }, []);

  const loadHistory = useCallback(async () => {
    const id = ++historySequence.current; setHistoryLoading(true);
    try {
      const response = await (tab === 'redemptions' ? fetchRedemptions(page, size) : tab === 'invitees' ? fetchInvitees(page, size) : fetchLedger(page, size));
      if (!mounted.current || id !== historySequence.current) return;
      if (!response.success) throw new Error('Không thể tải lịch sử giới thiệu.');
      setRows(response.items); setTotal(response.pagination.total); setHistoryError('');
      if (page > 0 && page * size >= response.pagination.total) setPage(Math.max(0, Math.ceil(response.pagination.total / size) - 1));
    } catch (err) {if (mounted.current && id === historySequence.current) {setRows([]); setHistoryError(message(err));}}
    finally {if (mounted.current && id === historySequence.current) setHistoryLoading(false);}
  }, [tab, page, size]);
  const latestHistory = useRef(loadHistory);
  latestHistory.current = loadHistory;

  useEffect(() => {mounted.current = true; void load(); return () => {mounted.current = false; sequence.current++; historySequence.current++; keySequence.current++;};}, [load]);
  useEffect(() => {setRows([]); void loadHistory(); return () => {historySequence.current++;};}, [loadHistory]);
  useLiveRefresh(async () => {if (!busyRef.current) await Promise.all([load(), loadHistory()]);}, 15_000);

  const redeem = async () => {
    if (busyRef.current || !summary?.can_redeem || balanceInsufficient || !packageAvailable) return;
    const payload = attempt.current ?? {recipient: catalogSource ? '' : recipient.trim(), idempotency_key: crypto.randomUUID(), months: chosenMonths,
      ...(catalogSource ? {plan_code: selectedCode} : {})};
    attempt.current = payload; busyRef.current = true; setBusy(true); setNotice('');
    try {
      const result = await createRedemption(payload);
      if (!mounted.current) return;
      if (!result.success) throw new Error('Chưa thể tạo yêu cầu đổi thưởng.');
      attempt.current = null; setConfirming(false);
      setNotice(result.redemption.status === 'completed'
        ? `Yêu cầu #${result.redemption.id} đã giao thành công. Bạn có thể xem trong lịch sử.`
        : `Đã ghi nhận yêu cầu #${result.redemption.id}. Trạng thái: ${statusLabel[result.redemption.status] || result.redemption.status}.`);
      await Promise.all([load(), latestHistory.current()]);
    } catch (err) {
      if (mounted.current) {
        // A definitive validation rejection created no request. Let the user fix
        // their input; network/server uncertainty keeps the original retry key.
        if (err instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(err.status)
          && typeof err.data?.error === 'string') attempt.current = null;
        setNotice(message(err) + ' Kiểm tra lịch sử hoặc thử lại với cùng thông tin.');
      }
    }
    finally {busyRef.current = false; if (mounted.current) setBusy(false);}
  };

  const copy = async () => {
    if (!summary) return;
    try {await navigator.clipboard.writeText(new URL(summary.link_path, window.location.origin).href); setNotice('Đã sao chép link giới thiệu.');}
    catch {setNotice('Chưa sao chép được. Bạn có thể chọn và sao chép link bên dưới.');}
  };

  const showRewardKey = async (row: Redemption) => {
    if (!row.key_order_id) return;
    const id = ++keySequence.current;
    setKeyDetail(null); setKeyLoading(row.id); setKeyError('');
    try {
      const result = await fetchNetflixOrder(row.key_order_id);
      if (!mounted.current || id !== keySequence.current) return;
      if (!result.success || result.order.id !== row.key_order_id || result.order.product_type !== 'locket'
        || result.order.status !== 'completed' || !result.order.key) throw new Error('Key thưởng chưa sẵn sàng. Vui lòng làm mới lịch sử.');
      setKeyDetail({redemptionId: row.id, order: result.order});
    } catch (err) {if (mounted.current && id === keySequence.current) setKeyError(message(err));}
    finally {if (mounted.current && id === keySequence.current) setKeyLoading(null);}
  };

  return <section aria-label="Giới thiệu bạn bè" className="referral-view space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="referral-eyebrow"><Gift className="h-4 w-4"/>CÙNG BẠN BÈ NHẬN THƯỞNG</p><h1 className="mt-2 text-xl font-extrabold sm:text-2xl">Giới thiệu bạn bè</h1><p className="mt-2 text-sm text-zinc-500">{catalogSource ? 'Mỗi người mới mua thành công bất kỳ gói nào giúp bạn tích lũy 1 điểm giới thiệu.' : 'Mỗi người mới mua thành công bất kỳ gói nào giúp bạn tích lũy 1 tháng Locket.'}</p></div>
      <button type="button" className="referral-button" disabled={loading || busy} onClick={() => void Promise.all([load(), loadHistory()])}><RefreshCw className="h-4 w-4"/>Làm mới</button>
    </header>
    {error && <p role="alert" className="referral-alert">{error}</p>}
    {loading && <p role="status">Đang tải chương trình giới thiệu…</p>}
    {notice && <p role="status" className="referral-notice">{notice}</p>}
    {summary && <>
      <div className="referral-hero referral-panel">
        <div className="flex items-center gap-2 text-sm font-semibold"><Users className="h-5 w-5"/>Tiến độ vòng hiện tại</div>
        <p className="my-3 text-4xl font-black tracking-tight">{summary.progress}/{summary.threshold}</p>
        <div role="progressbar" aria-label="Người mua hợp lệ trong vòng" aria-valuemin={0} aria-valuemax={summary.threshold} aria-valuenow={Math.min(summary.threshold, summary.progress)} aria-valuetext={`${summary.progress}/${summary.threshold}`} className="referral-progress"><span style={{width: `${Math.min(100, summary.progress / summary.threshold * 100)}%`}}/></div>
        <p className="mt-2 text-xs text-zinc-500">Đã hoàn thành {summary.completed_cycles} vòng · {summary.qualified_count} người mua hợp lệ · {summary.registered_count} người đăng ký qua link</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(catalogSource ? [
          ['Điểm hiện tại', summary.points ?? summary.progress], ['Điểm tối thiểu giữ chỗ', summary.reserved_points ?? 0],
          ['Điểm đã dùng', summary.used_points ?? 0], ['Quà đã nhận', summary.completed_cycles],
        ] : [
          ['Tháng có thể dùng', summary.available_months], ['Tháng chờ đủ vòng', summary.pending_months],
          ['Tháng đang xử lý', summary.reserved_months], ['Tháng đã dùng', summary.used_months],
        ]).map(([label, value]) => <div key={label} aria-label={String(label)} className="referral-panel"><p className="text-xs text-zinc-500">{label}</p><p className="mt-2 text-2xl font-extrabold">{value}</p></div>)}
      </div>
      {(catalogSource ? (summary.debt_points ?? 0) : summary.debt_months) > 0 && <p className="referral-alert">Cần bù {catalogSource ? summary.debt_points : summary.debt_months} {catalogSource ? 'điểm' : 'tháng'} do đơn nguồn bị thu hồi. Thưởng mới sẽ bù khoản này trước.</p>}
      <div className="referral-panel space-y-3">
        <h2 className="font-bold">Link giới thiệu của bạn</h2>
        <div className="flex flex-wrap gap-2"><input aria-label="Link giới thiệu" readOnly value={new URL(summary.link_path, window.location.origin).href} className="referral-input flex-1" onFocus={e => e.target.select()}/><button type="button" className="referral-button" onClick={() => void copy()}><Copy className="h-4 w-4"/>Sao chép link</button></div>
        <p className="text-xs text-zinc-500">Mã: <strong className="font-mono">{summary.code}</strong> · Mỗi tài khoản được mời chỉ được tính ở lần mua hợp lệ đầu tiên. Không tính nạp ví, dùng thử hoặc đơn miễn phí.</p>
        {!summary.enabled && <p className="text-sm text-amber-700 dark:text-amber-300">Chương trình đang tạm ngưng ghi nhận lượt mới. Lịch sử và thưởng đã có vẫn được giữ.</p>}
      </div>
      <div className="referral-panel space-y-3">
        <h2 className="font-bold">{catalogSource ? 'Chọn quà Locket Gold' : 'Đổi tháng thưởng'}</h2>
        <p className="text-sm">Phần thưởng: <strong>{catalogSource ? 'Các gói trong mục Locket Gold' : summary.reward_plan?.name || 'Admin chưa chọn gói Locket'}</strong> · Chọn thời hạn 1, 3, 6 hoặc 12 tháng.</p>
        {catalogSource && <><p className="text-sm">Chọn 1 gói trong danh mục bên dưới. Mọi thời hạn đều yêu cầu ít nhất {summary.threshold} điểm và dùng toàn bộ điểm khi nhận quà thành công.</p><div className="grid gap-3 sm:grid-cols-2">{(summary.reward_products || []).map(product => <article key={product.plan_code} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700"><h3 className="text-sm font-bold">{product.name}</h3><p className="mt-2 text-xs text-zinc-500">{product.months} tháng · {formatRewardStock(product)}</p></article>)}{!summary.reward_products?.length && <p className="text-sm text-zinc-500">Chưa có gói Locket Gold phù hợp trong danh mục.</p>}</div></>}
        {!summary.can_redeem && <p className="text-sm text-amber-700 dark:text-amber-300">{blockedReason[summary.blocked_reason || ''] || summary.blocked_reason || 'Chưa đủ điều kiện đổi thưởng.'}</p>}
        {summary.can_redeem && <>
        {catalogSource ? <>
        <label className="block text-sm font-semibold" htmlFor="referral-gold-product">Gói Locket Gold nhận thưởng</label>
        <select id="referral-gold-product" className="referral-input w-full" value={selectedCode} disabled={busy || Boolean(attempt.current)}
          onChange={e => {setSelectedCode(e.target.value); setConfirming(false);}}>
          <option value="">Chọn gói Locket Gold</option>
          {(summary.reward_products || []).map(product => <option key={product.plan_code} value={product.plan_code} disabled={!product.available || product.stock < 1}>{product.name} · {product.months} tháng</option>)}
        </select>
        <p className="text-xs text-zinc-500">Nhận key đúng gói Locket Gold đã chọn. Không trừ Coin hoặc yêu cầu chuyển khoản; sau khi giao key, mở lịch sử để kích hoạt.</p>
        </> : <>
        <label className="block text-sm font-semibold" htmlFor="referral-months">Gói tháng thưởng</label>
        <select id="referral-months" className="referral-input w-full" value={months} disabled={busy || Boolean(attempt.current)}
          onChange={e => {setMonths(Number(e.target.value) as RedemptionMonths); setConfirming(false);}}>
          {REDEMPTION_MONTHS.map(value => <option key={value} value={value} disabled={value > summary.available_months}>{value} tháng</option>)}
        </select>
        <label className="block text-sm font-semibold" htmlFor="referral-recipient">Tài khoản Locket nhận thưởng</label>
        <input id="referral-recipient" className="referral-input w-full" placeholder="Username hoặc link hồ sơ Locket" maxLength={500} value={recipient} disabled={busy || Boolean(attempt.current)} onChange={e => {setRecipient(e.target.value); setConfirming(false);}}/>
        <p className="text-xs text-zinc-500">{summary.recipient ? `Tài khoản đã gắn: ${summary.recipient}. Nhập lại đúng tài khoản này khi đổi.` : 'Tài khoản nhận được cố định sau lần đổi đầu. Hãy kiểm tra kỹ trước khi xác nhận.'} Admin xử lý giao/gia hạn và cập nhật kết quả trong lịch sử.</p>
        </>}
        {!catalogSource && balanceInsufficient && <p className="text-sm text-amber-700 dark:text-amber-300">Số tháng hiện tại không đủ cho gói đã chọn.</p>}
        <button type="button" className="referral-primary" disabled={balanceInsufficient || !packageAvailable || busy} onClick={() => {if (!catalogSource && !recipient.trim()) {setNotice('Vui lòng nhập tài khoản Locket nhận thưởng.'); return;} setConfirming(true);}}>Dùng {chosenMonths} tháng miễn phí</button>
        {confirming && <div className="referral-confirm space-y-3" role="region" aria-label="Xác nhận đổi thưởng">
          {catalogSource ? <p className="text-sm">Nhận <strong>{selectedProduct?.name}</strong>. Bạn đang có {summary.points ?? summary.progress} điểm; hệ thống đưa toàn bộ điểm về 0 sau khi giao key thành công, kể cả điểm tích lũy thêm trong lúc chờ. Nếu không giao được, điểm được giữ nguyên.</p> : <p className="text-sm">Dùng <strong>{chosenMonths} tháng</strong> để nhận <strong>{summary.reward_plan?.name}</strong> cho <strong className="break-all">{recipient}</strong>. Hệ thống giữ {chosenMonths} tháng trong lúc chờ xử lý; chỉ đánh dấu đã dùng sau khi giao thành công.</p>}
          <div className="flex flex-wrap gap-2"><button type="button" className="referral-primary" disabled={busy || balanceInsufficient || !packageAvailable} onClick={() => void redeem()}>{busy ? 'Đang gửi…' : `Xác nhận đổi ${chosenMonths} tháng`}</button><button type="button" className="referral-button" disabled={busy || Boolean(attempt.current)} onClick={() => setConfirming(false)}>Quay lại</button></div>
        </div>}
        </>}
      </div>
    </>}
    <div className="referral-panel space-y-4">
      <h2 className="font-bold">Hoạt động và lịch sử</h2>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Lịch sử referral">{([['redemptions', 'Lịch sử đã dùng'], ['invitees', 'Người được mời'], ['ledger', 'Lịch sử thưởng']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={`referral-button ${tab === key ? 'referral-selected' : ''}`} onClick={() => {setTab(key); setPage(0);}}>{label}</button>)}</div>
      {historyError && <p role="alert" className="referral-alert">{historyError}</p>}
      {keyError && <p role="alert" className="referral-alert">{keyError}</p>}
      {keyDetail && <section aria-label={`Key thưởng #${keyDetail.redemptionId}`} className="referral-panel"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Key thưởng #{keyDetail.redemptionId}</h3><button type="button" className="referral-button" onClick={() => {keySequence.current++; setKeyDetail(null); setKeyLoading(null);}}>Đóng key thưởng</button></div><KeyDeliveryActions order={keyDetail.order}/></section>}
      {historyLoading ? <p role="status">Đang tải lịch sử…</p> : rows.length === 0 ? <p className="py-5 text-sm text-zinc-500">Chưa có hoạt động trong mục này.</p> : <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">{rows.map(row => <li key={row.id} className="py-4 text-sm">
        {tab === 'redemptions' && 'recipient' in row ? <><div className="flex flex-wrap justify-between gap-2"><strong>#{row.id} · {row.plan_name} · {row.months} tháng</strong><span className="referral-status">{statusLabel[row.status] || row.status}</span></div><p className="mt-2 text-zinc-500">{row.recipient ? `${row.recipient} · ` : ''}Tạo: {formatReferralDate(row.created_at)}{row.completed_at ? ` · Đã dùng: ${formatReferralDate(row.completed_at)}` : ''}</p>{row.reward_source === 'locket_gold' && row.status === 'completed' && typeof row.points_spent === 'number' && <p className="mt-2 text-zinc-500">Đã dùng {row.points_spent} điểm</p>}{row.note && <p className="mt-2 break-words">{row.note}</p>}{row.key_order_id && row.status === 'completed' && <button type="button" className="referral-button mt-3" disabled={keyLoading === row.id} onClick={() => void showRewardKey(row)}>{keyLoading === row.id ? 'Đang tải key…' : `Xem key thưởng #${row.id}`}</button>}</> : tab === 'invitees' && 'display_name' in row ? <><div className="flex flex-wrap justify-between gap-2"><strong>{row.display_name}</strong><span>{statusLabel[row.status] || row.status}</span></div><p className="mt-2 text-zinc-500">Đăng ký: {formatReferralDate(row.created_at)}{row.qualified_at ? ` · Mua hợp lệ: ${formatReferralDate(row.qualified_at)}` : ''}</p></> : 'kind' in row ? <><div className="flex flex-wrap justify-between gap-2"><strong>{ledgerLabel[row.kind] || row.kind}</strong><span>{(row.unit === 'points' ? row.points ?? 0 : row.months) > 0 ? '+' : ''}{row.unit === 'points' ? row.points ?? 0 : row.months} {row.unit === 'points' ? 'điểm' : 'tháng'}</span></div><p className="mt-2 text-zinc-500">{formatReferralDate(row.created_at)}{row.cycle_id ? ` · Vòng #${row.cycle_id}` : ''}</p>{row.note && <p className="mt-2">{row.note}</p>}</> : null}
      </li>)}</ul>}
      <HistoryPagination label="Phân trang lịch sử referral" page={page} pageSize={size} total={total} itemLabel="hoạt động" loading={historyLoading} onPageChange={setPage} onPageSizeChange={value => {setSize(value); setPage(0);}}/>
    </div>
  </section>;
}
