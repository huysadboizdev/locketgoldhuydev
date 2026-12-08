import { useId, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Link2, X } from 'lucide-react';
import { ModalPortal } from '../../components/common/ModalPortal';
import { LocketProfileHelp } from '../../components/common/LocketProfileHelp';
import { normalizeProRecipient } from './recipient';
import './recipient.css';

export function ProRecipientForm({ value, onChange, onContinue, onBack }: {
  value: string; onChange: (value: string) => void; onContinue: (recipient: string) => void; onBack: () => void;
}) {
  const id = useId();
  const [help, setHelp] = useState(false);
  const [error, setError] = useState('');
  const normalized = normalizeProRecipient(value);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!normalized) { setError('Vui lòng nhập username hoặc link Locket hợp lệ: locket.cam/tên hoặc locket.camera/links/mã.'); return; }
    setError('');
    onContinue(normalized);
  }
  return <form onSubmit={submit} className="pro-recipient-form space-y-4">
    <div>
      <label htmlFor={`${id}-input`} className="mb-2 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Username hoặc link Locket</label>
      <div className="relative"><Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input id={`${id}-input`} value={value} onChange={event => { setError(''); onChange(event.target.value); }}
          placeholder="VD: huydev204 hoặc https://locket.cam/tên-của-bạn" maxLength={500}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-invalid={!!error} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          className="w-full rounded-2xl border border-zinc-300 bg-white py-3 pl-10 pr-4 text-sm text-zinc-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
      </div>
      <p id={`${id}-hint`} className="mt-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400">Chỉ cần điền tài khoản nhận Pro 4 in 1. Admin sẽ xử lý sau khi thanh toán được xác nhận.</p>
      {error && <p id={`${id}-error`} role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      {normalized && <p className="mt-3 flex items-start gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-all">Thông tin sẽ gửi cho admin: <strong>{normalized}</strong></span></p>}
    </div>
    <button type="button" onClick={() => setHelp(open => !open)} aria-expanded={help} aria-controls={`${id}-help`}
      className="pro-recipient-help-toggle min-h-11 text-left text-xs font-semibold text-amber-700 dark:text-amber-300">
      <span>Chưa biết lấy link hoặc username?</span><ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${help ? 'rotate-180' : ''}`} />
    </button>
    {help && <ModalPortal isOpen onClose={() => setHelp(false)} ariaLabelledBy={`${id}-help-title`} className="max-w-3xl !overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h3 id={`${id}-help-title`} className="text-sm font-bold text-zinc-900 dark:text-white">Cách lấy link hoặc username Locket</h3>
        <button type="button" onClick={() => setHelp(false)} aria-label="Đóng hướng dẫn lấy link Locket" className="seasonal-icon-button inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700"><X className="h-4 w-4" /></button>
      </div>
      <div id={`${id}-help`} className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4"><LocketProfileHelp /></div>
      <div className="shrink-0 border-t border-zinc-200 p-3 dark:border-zinc-800"><button type="button" onClick={() => setHelp(false)} className="gold-primary flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-bold">Đã hiểu, quay lại nhập</button></div>
    </ModalPortal>}
    <div className="flex flex-col-reverse justify-between gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:items-center dark:border-zinc-800">
      <button type="button" onClick={onBack} data-guide-back className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-zinc-500"><ArrowLeft className="h-4 w-4" />Quay lại</button>
      <button type="submit" disabled={!value.trim()} className="gold-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-50">Tiếp tục nhập liên hệ<ArrowRight className="h-4 w-4" /></button>
    </div>
  </form>;
}
