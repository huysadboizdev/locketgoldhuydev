import {useId, useState, type ReactNode} from 'react';
import {Check, Copy, Globe2, X} from 'lucide-react';
import {ModalPortal} from '../../components/common/ModalPortal';
import {detectInAppBrowser} from './detection';

export function InAppBrowserNotice({children}: {children: ReactNode}) {
  const [browser] = useState(() => detectInAppBrowser(navigator.userAgent, navigator.maxTouchPoints));
  const [dismissed, setDismissed] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const titleId = useId();
  const descriptionId = useId();
  const linkId = useId();
  if (!browser || dismissed) return <>{children}</>;

  const link = window.location.href;
  const recommended = browser.platform === 'ios' ? 'Safari' : browser.platform === 'android' ? 'Chrome' : 'Safari hoặc Chrome';
  const close = () => setDismissed(true);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return <ModalPortal isOpen onClose={close} ariaLabelledBy={titleId} ariaDescribedBy={descriptionId} className="max-w-md">
    <div className="relative border-b border-amber-100 bg-gradient-to-br from-amber-50 to-white px-5 pb-5 pt-6 dark:border-amber-900/40 dark:from-amber-950/40 dark:to-zinc-900 sm:px-6">
      <button type="button" onClick={close} aria-label="Đóng hướng dẫn mở trình duyệt" className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-zinc-400 dark:hover:bg-zinc-800"><X size={19}/></button>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300" aria-hidden="true"><Globe2 size={30}/></div>
      <p className="mb-2 text-xs font-bold text-amber-700 dark:text-amber-400">Bạn đang mở trang trong {browser.app}</p>
      <h2 id={titleId} tabIndex={-1} data-autofocus="true" className="max-w-xs text-xl font-extrabold leading-snug text-zinc-900 outline-none dark:text-white">Hãy mở bằng Safari hoặc Chrome</h2>
    </div>
    <div className="space-y-4 p-5 sm:p-6">
      <p id={descriptionId} className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">Để đăng nhập, thanh toán và cài đặt dịch vụ ổn định, hãy dùng Safari hoặc Chrome; không truy cập bằng trình duyệt trong Zalo hoặc Messenger.</p>
      <ol aria-label="Cách mở bằng trình duyệt" className="list-decimal space-y-2 rounded-2xl bg-zinc-50 py-4 pl-9 pr-4 text-sm leading-6 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
        <li>Nhấn menu <strong>⋯</strong> hoặc biểu tượng chia sẻ trong {browser.app}.</li>
        <li>Chọn <strong>Mở bằng trình duyệt</strong> hoặc <strong>Mở bằng {recommended}</strong> nếu có.</li>
        <li>Nếu không thấy tùy chọn này, sao chép liên kết bên dưới. <strong>Mở {recommended}</strong>, dán vào thanh địa chỉ rồi truy cập.</li>
      </ol>
      <button type="button" onClick={() => void copy()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-zinc-950 hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/50">
        {copyState === 'copied' ? <Check size={18} aria-hidden="true"/> : <Copy size={18} aria-hidden="true"/>}
        {copyState === 'copied' ? 'Đã sao chép' : 'Sao chép liên kết'}
      </button>
      {copyState === 'copied' && <p role="status" className="text-xs leading-5 text-emerald-700 dark:text-emerald-400">Đã sao chép liên kết. Hãy mở {recommended} và dán vào thanh địa chỉ.</p>}
      {copyState === 'failed' && <p role="alert" className="text-xs leading-5 text-rose-700 dark:text-rose-400">Chưa sao chép được. Hãy nhấn giữ để chọn liên kết bên dưới và sao chép thủ công.</p>}
      <div>
        <label htmlFor={linkId} className="mb-1.5 block text-xs font-semibold text-zinc-500 dark:text-zinc-400">Liên kết website</label>
        <input id={linkId} type="text" readOnly value={link} onFocus={event => event.currentTarget.select()} className="min-h-11 w-full min-w-0 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"/>
      </div>
      <button type="button" onClick={close} className="min-h-11 w-full rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold text-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-zinc-700 dark:text-zinc-300">Đã hiểu</button>
    </div>
  </ModalPortal>;
}
