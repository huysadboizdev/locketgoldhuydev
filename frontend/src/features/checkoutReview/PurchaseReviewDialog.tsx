import React, {useEffect, useId, useState} from 'react';
import {AlertCircle, CheckCircle2, LoaderCircle, ShieldCheck, Sparkles} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import type {CheckoutReviewController} from './useCheckoutReview';
import {usePurchaseGuide} from '../purchaseGuide/PurchaseGuideProvider';

const money = (value: number) => `${value.toLocaleString('vi-VN')} đ`;
const fulfillment = {manual_contact: 'Admin hỗ trợ xử lý thủ công', key_delivery: 'Nhận key trong chi tiết đơn hàng',
  auto_activation: 'Kích hoạt qua hàng đợi', apk_download: 'Nhận quyền tải ứng dụng'};

export const PurchaseReviewDialog: React.FC<{controller: CheckoutReviewController}> = ({controller}) =>
  controller.open ? <ReviewContent controller={controller} /> : null;

function ReviewContent({controller: c}: {controller: CheckoutReviewController}) {
  const guide = usePurchaseGuide();
  const id = useId();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const r = c.review;
  const expired = !!r && now >= c.validUntil;
  const insufficient = r?.method === 'coin' && r.balance_coin < r.total_coin;
  const guided = guide?.state.status === 'guiding' && guide.state.journey === r?.source;
  const rows = r ? [
    ['Thời hạn', `${r.duration.value} ${r.duration.unit === 'days' ? 'ngày' : 'tháng'}`],
    [r.recipient.label, r.recipient.value],
    ...(r.platform ? [['Nền tảng', r.platform === 'ios' ? 'iOS' : 'Android']] : []),
    ...(r.contact.zalo ? [['Zalo liên hệ', r.contact.zalo]] : []),
    ...(r.contact.facebook ? [['Facebook liên hệ', r.contact.facebook]] : []),
    ['Bàn giao', r.source === 'keyshop' && r.product === 'locket' ? 'Mã và hướng dẫn nâng cấp trong chi tiết đơn' : fulfillment[r.fulfillment]],
    ['Thanh toán', r.trial?.is_free ? 'Dùng thử miễn phí · 0 đ' : r.method === 'coin' ? 'Ví Coin' : 'VietQR / chuyển khoản'],
  ] : [];
  return <ModalPortal isOpen onClose={c.close} dismissible={!c.submitting} className="max-w-xl" ariaLabelledBy={id}>
    <div className="border-b border-amber-200/70 bg-gradient-to-br from-amber-50 to-white p-5 dark:border-amber-900/40 dark:from-amber-950/40 dark:to-zinc-900 sm:p-6">
      <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"><Sparkles className="h-3.5 w-3.5" />Cùng tinh linh kiểm tra lần cuối</div>
      <h2 id={id} className="text-xl font-extrabold text-zinc-900 dark:text-white">Bạn kiểm tra lại gói trước khi mua nhé</h2>
      <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">Bạn đã kiểm tra đúng gói, thời hạn và thông tin nhận chưa?</p>
    </div>
    <div className="space-y-4 p-5 sm:p-6">
      {c.loading && <p role="status" className="flex items-center gap-2 py-6 text-sm text-zinc-500"><LoaderCircle className="h-5 w-5 animate-spin" />Đang kiểm tra thông tin và giá mới nhất…</p>}
      {c.error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{c.error}</p>}
      {r && <>
        <div className="rounded-2xl border border-zinc-200 p-4 dark:border-zinc-700">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">{r.source === 'keyshop' ? r.product === 'locket' ? 'Nâng cấp Locket Gold' : 'Key Netflix' : 'Gói nâng cấp Locket'}</p>
          <h3 className="mt-1 text-lg font-extrabold text-zinc-900 dark:text-white">{r.name}</h3>
          <dl className="mt-4 space-y-3">{rows.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm"><dt className="text-zinc-500">{label}</dt><dd className="max-w-full break-words font-semibold text-zinc-900 dark:text-zinc-100">{value}</dd></div>)}</dl>
          {r.features.length > 0 && <ul className="mt-4 space-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">{r.features.map((feature, index) => <li key={index} className="flex gap-2 text-sm text-zinc-600 dark:text-zinc-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature}</li>)}</ul>}
        </div>
        <div className="space-y-2 rounded-2xl bg-zinc-50 p-4 text-sm dark:bg-zinc-950">
          <div className="flex justify-between gap-3 text-zinc-500"><span>Giá gốc</span><span>{money(r.original_vnd)}</span></div>
          {r.discount_vnd > 0 && <div className="flex justify-between gap-3 text-emerald-600"><span>Giảm giá {r.coupon_code}</span><span>−{money(r.discount_vnd)}</span></div>}
          <div className="flex justify-between gap-3 border-t border-zinc-200 pt-3 text-base font-extrabold dark:border-zinc-800"><span>Tổng thanh toán</span><span className="text-amber-700 dark:text-amber-400">{r.trial?.is_free ? money(0) : r.method === 'coin' ? `${r.total_coin} Coin` : money(r.total_vnd)}</span></div>
          {r.method === 'coin' && !r.trial?.is_free && <p className="text-xs text-zinc-500">Ví hiện có {r.balance_coin} Coin · Sau mua: {Math.max(0, r.balance_after_coin ?? r.balance_coin - r.total_coin)} Coin</p>}
        </div>
        {r.notices.map((notice, index) => <p key={index} className="flex gap-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />{notice}</p>)}
        {r.method === 'qr' && <p className="text-xs leading-5 text-zinc-500">Sau khi bạn xác nhận, hệ thống mới tạo mã QR. Đơn được xử lý khi server xác nhận đã nhận tiền.</p>}
      </>}
      {insufficient && r && <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><AlertCircle className="h-5 w-5 shrink-0" />Ví cần thêm {r.total_coin - r.balance_coin} Coin. Quay lại để nạp ví hoặc chọn VietQR.</p>}
      {expired && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">Thông tin xem trước đã hết hạn. Hãy kiểm tra lại gói.</p>}
      {guided && <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Đọc lại thông tin bên trên. Nếu đã đúng, nhấn nút xác nhận đang sáng để tiếp tục; cần sửa thì chọn Quay lại chỉnh sửa.</p>}
      {(!r && !c.loading || expired) && <button type="button" onClick={c.reload} disabled={c.submitting} className="min-h-11 w-full rounded-xl border border-amber-400 px-4 text-sm font-bold text-amber-700 dark:text-amber-300">Kiểm tra lại gói</button>}
      <div className="flex flex-col-reverse gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800 sm:flex-row">
        <button type="button" onClick={c.close} disabled={c.submitting} className="seasonal-secondary min-h-11 rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300">Quay lại chỉnh sửa</button>
        <button type="button" onClick={() => void c.confirm()} disabled={!r || c.loading || c.submitting || expired || insufficient}
          data-guide-confirm={guided ? 'true' : undefined}
          className={`seasonal-action flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-zinc-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50 ${guided ? 'ring-4 ring-amber-400/50 ring-offset-2 shadow-lg shadow-amber-500/30 dark:ring-offset-zinc-900' : ''}`}>
          {c.submitting && <LoaderCircle className="h-4 w-4 animate-spin" />}{c.submitting ? 'Đang gửi yêu cầu…' : r ? r.trial?.is_free ? 'Xác nhận nhận miễn phí · 0 đ' : r.method === 'coin' ? `Xác nhận mua · ${r.total_coin} Coin` : `Xác nhận tạo QR · ${money(r.total_vnd)}` : 'Đợi kiểm tra gói'}
        </button>
      </div>
    </div>
  </ModalPortal>;
}
