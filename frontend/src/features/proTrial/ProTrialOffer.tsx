import {Gift,ArrowRight} from 'lucide-react';
import type {ProTrialStatus} from './useProTrial';

export const PRO_TRIAL_DESTINATION = '/dashboard?tab=wizard&service=pro';
export const hasFreeTrialOffer = (status?: ProTrialStatus | null) => !!status
  && status.eligible && !status.used && !status.pending && status.free_remaining > 0
  && !!status.available_plan_ids?.length;

export function ProTrialOffer({status,onOpen}: {status?: ProTrialStatus | null; onOpen:()=>void}) {
  if (!hasFreeTrialOffer(status)) return null;
  return <section aria-label="Dùng thử Pro miễn phí" className="my-3 space-y-2 rounded-2xl border border-amber-300/60 bg-amber-50 p-3 text-left text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
    <p className="flex items-start gap-2 text-sm font-bold leading-5"><Gift aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0"/><span>Hôm nay còn {status!.free_remaining}/2 suất dùng thử Pro miễn phí</span></p>
    <p className="text-xs leading-5">Mỗi tài khoản chỉ dùng thử một lần, miễn phí hoặc trả 5.000đ. Suất mới mở lúc 00:00 giờ Việt Nam.</p>
    <button type="button" onClick={onOpen} className="seasonal-action flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950">Xem gói dùng thử<ArrowRight aria-hidden="true" className="h-4 w-4"/></button>
  </section>;
}
