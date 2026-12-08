import {useLayoutEffect, useRef, useState} from 'react';
import {BookOpen, Check, Copy, ExternalLink} from 'lucide-react';
import type {NetflixOrder} from '../types/netflix';
import {LocketActivationGuide} from '../features/locketActivationGuide/LocketActivationGuide';
import {useGuideAnchor} from '../features/purchaseGuide/PurchaseGuideProvider';

function useKeyCopy(key: string) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const sequence = useRef(0);
  useLayoutEffect(() => {
    sequence.current++;
    setCopied(false); setCopyError(false);
    return () => { sequence.current++; };
  }, [key]);
  const copy = async () => {
    const ticket = ++sequence.current;
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(key);
      if (sequence.current === ticket) setCopied(true);
    } catch {
      if (sequence.current === ticket) { setCopied(false); setCopyError(true); }
    }
  };
  return {copied, copyError, copy};
}

function LocketDelivery({order}: {order: NetflixOrder & {key: string}}) {
  const {copied, copyError, copy} = useKeyCopy(order.key);
  const [showGuide, setShowGuide] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const activateAnchor = useGuideAnchor('keyshop.locket-activate');
  const link = useRef<HTMLAnchorElement>(null);
  const manualUrl = 'https://dichvuchat.com/?tab=locket';
  const activationUrl = manualUrl + '&code=' + encodeURIComponent(order.key);
  return <div className="mt-4 space-y-4" data-locket-delivery={order.id}>
    <section className="gold-panel rounded-2xl border p-4 sm:p-5" aria-label="Tiếp tục kích hoạt Locket Gold">
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Bước tiếp theo</p>
      <h3 className="mt-1 text-base font-extrabold text-zinc-900 dark:text-white">Mã đã sẵn sàng · Kích hoạt Locket Gold</h3>
      <p className="mt-2 text-xs leading-6 text-zinc-600 dark:text-zinc-300">Mở trang kích hoạt với mã đã điền sẵn, nhập tài khoản Locket của bạn và xác nhận tại đó. Nhận mã chưa có nghĩa tài khoản đã lên Gold.</p>
      <div ref={activateAnchor} className="mt-4 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row">
          <a ref={link} href={activationUrl} target="_blank" rel="noopener noreferrer" onClick={() => setHandoff(true)}
            className="gold-primary inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold">Kích hoạt Locket Gold<ExternalLink className="h-4 w-4" /></a>
          <button type="button" onClick={event => { event.currentTarget.focus({preventScroll:true}); setShowGuide(true); }} className="gold-secondary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold"><BookOpen className="h-4 w-4" />Xem hướng dẫn</button>
        </div>
        <p className="text-[11px] leading-5 text-zinc-500">Trang dichvuchat mở ở tab mới. Hướng dẫn có ảnh giúp bạn tìm đúng tài khoản và làm tiếp từng bước.</p>
      </div>
      {handoff && <p role="status" className="mt-3 rounded-xl bg-zinc-100 p-3 text-xs leading-5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Bạn vừa chọn mở trang kích hoạt. Hãy làm tiếp ở tab dichvuchat; nếu chưa thấy tab mới, dùng phần “Mã và cách mở thủ công” bên dưới.</p>}
    </section>
    <details data-guide-back className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900">
      <summary className="min-h-11 cursor-pointer py-3 text-xs font-bold text-zinc-700 dark:text-zinc-200">Mã và cách mở thủ công</summary>
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 select-all break-all text-sm font-bold">{order.key}</code>
          <button type="button" onClick={() => void copy()} className="seasonal-secondary inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-300 px-3 text-xs font-bold dark:border-zinc-700">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Đã sao chép' : 'Sao chép mã kích hoạt'}</button></div>
        {copyError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">Trình duyệt chưa cho phép sao chép. Hãy chọn và sao chép mã thủ công rồi dán vào trang kích hoạt.</p>}
        <a href={manualUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-xs font-bold underline underline-offset-4">Mở trang kích hoạt thủ công<ExternalLink className="h-4 w-4" /></a>
        <p className="text-[11px] leading-5 text-zinc-500">Chọn mục Locket Gold trên trang đích và dán đúng mã của đơn này nếu mã chưa tự điền.</p>
      </div>
    </details>
    {showGuide && <LocketActivationGuide isOpen onClose={() => setShowGuide(false)} orderRef={String(order.id) + ':' + order.order_code}
      onActivate={() => { link.current?.click(); }} />}
  </div>;
}

function NetflixDelivery({order}: {order: NetflixOrder & {key: string}}) {
  const {copied, copyError, copy} = useKeyCopy(order.key);
  const [openFallback, setOpenFallback] = useState(false);
  const manualUrl = 'https://dichvuchat.com/?tab=netflix';
  const activate = async () => {
    // Clipboard and navigation both start within the same click gesture.
    const copyResult = copy();
    try { window.open(manualUrl, '_blank', 'noopener,noreferrer'); } catch { /* A direct link stays available. */ }
    setOpenFallback(true);
    await copyResult;
  };
  return <div className="mt-4 space-y-3">
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/20 bg-white p-3 dark:bg-zinc-900">
      <code className="min-w-0 flex-1 select-all break-all text-sm font-bold tracking-wide">{order.key}</code>
      <button type="button" onClick={() => void copy()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Đã sao chép' : 'Sao chép key'}</button>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={activate} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white hover:bg-red-700">Sao chép và mở Netflix<ExternalLink className="h-4 w-4" /></button>
      <a href={manualUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-300 px-4 text-sm font-bold dark:border-zinc-700">Mở trang nhập key<ExternalLink className="h-4 w-4" /></a>
    </div>
    {copyError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">Trình duyệt chưa cho phép sao chép. Hãy chọn và sao chép key thủ công, rồi dùng “Mở trang nhập key”.</p>}
    {openFallback && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">Nếu trang chưa mở, dùng liên kết “Mở trang nhập key” rồi dán key.</p>}
    <p className="text-xs text-zinc-600 dark:text-zinc-400">Dán key vừa sao chép vào dichvuchat.com và làm tiếp theo hướng dẫn tại đó. Việc giao key chưa xác nhận tài khoản đã được kích hoạt.</p>
  </div>;
}

// Only an owned delivered order can expose its key or a trusted activation destination.
export function KeyDeliveryActions({order}: {order: NetflixOrder}) {
  if (order.status !== 'completed' || !order.key) return null;
  const identity = String(order.id) + ':' + order.order_code + ':' + (order.product_type || 'netflix');
  const delivered = {...order, key: order.key};
  return order.product_type === 'locket' ? <LocketDelivery key={identity} order={delivered} /> : <NetflixDelivery key={identity} order={delivered} />;
}
