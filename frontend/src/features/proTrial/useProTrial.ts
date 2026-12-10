import {useCallback, useEffect, useState} from 'react';
import {apiClient} from '../../api/client';
import type {PlanItem} from '../../types/api';

export interface ProTrialStatus {
  available_plan_ids?: number[];
  day: string;
  free_remaining: number;
  daily_limit: number;
  resets_at: number;
  server_time: number;
  used: boolean;
  pending: boolean;
  eligible: boolean;
  message: string;
  price_vnd: number;
}

export const isProTrial = (plan: PlanItem | null) => !!plan
  && plan.activation_provider === 'manual_locket_pro' && plan.price_vnd === 5000;

export function useProTrial(enabled: boolean, scope?: string | number) {
  const [status, setStatus] = useState<ProTrialStatus | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    setStatus(null);
    setError('');
    if (!enabled) return;
    let live = true;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const request = ++generation;
      clearTimeout(timer);
      try {
        const result = await apiClient<{success: boolean; trial: ProTrialStatus}>('/api/pro-trial/status', {cache: 'no-store'});
        if (!live || request !== generation) return;
        if (!result.success || !result.trial) throw new Error('Không tải được lượt dùng thử.');
        setStatus(result.trial);
        setError('');
        // Server-relative delay also works when the device clock is incorrect.
        const untilReset = (result.trial.resets_at - result.trial.server_time) * 1000 + 100;
        timer = setTimeout(refresh, Math.min(30_000, Math.max(500, untilReset)));
      } catch {
        if (!live || request !== generation) return;
        setStatus(null);
        setError('Chưa kiểm tra được lượt dùng thử. Vui lòng thử lại.');
        timer = setTimeout(refresh, 30_000);
      }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {live = false; generation++; clearTimeout(timer); window.removeEventListener('focus', refresh);};
  }, [enabled, scope, revision]);
  return {status, error, reload};
}

export type ProTrialState = ReturnType<typeof useProTrial>;
