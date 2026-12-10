import React, {useId} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';

export type HistoryPageSize = 5 | 10 | 15;

interface HistoryPaginationProps {
  label: string;
  page: number;
  pageSize: HistoryPageSize;
  total: number;
  itemLabel?: string;
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: HistoryPageSize) => void;
}

export const HistoryPagination: React.FC<HistoryPaginationProps> = ({
  label, page, pageSize, total, itemLabel = 'đơn', loading = false, onPageChange, onPageSizeChange,
}) => {
  const selectId = useId();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : page * pageSize + 1;
  const last = Math.min((page + 1) * pageSize, total);
  const buttonClass = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';

  return <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label htmlFor={selectId} className="flex items-center gap-2 font-medium text-zinc-600 dark:text-zinc-300">
        Số dòng mỗi trang
        <select id={selectId} value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value) as HistoryPageSize)} className="min-h-11 min-w-16 rounded-xl border border-zinc-200 bg-white px-2 font-bold text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
          {[5, 10, 15].map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <div aria-live="polite" aria-atomic="true" className="space-y-1 text-zinc-500 dark:text-zinc-400">
        <p className="font-semibold text-zinc-700 dark:text-zinc-200">Trang {page + 1}/{pages} · {total} {itemLabel}</p>
        <p>{loading ? 'Đang tải dữ liệu…' : `Hiển thị ${first}–${last} / ${total} ${itemLabel}`}</p>
      </div>
    </div>
    <div className="flex items-center gap-2">
      <button type="button" disabled={loading || page === 0} onClick={() => onPageChange(page - 1)} className={buttonClass}><ChevronLeft aria-hidden="true" className="h-4 w-4" />Trang trước</button>
      <button type="button" disabled={loading || page + 1 >= pages} onClick={() => onPageChange(page + 1)} className={buttonClass}>Trang sau<ChevronRight aria-hidden="true" className="h-4 w-4" /></button>
    </div>
  </nav>;
};
