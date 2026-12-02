import { useEffect, useRef } from 'react';

type RefreshDetail = { waitUntil: (task: Promise<unknown>) => void };

/** Keep the active screen's filters and drafts while refreshing its data. */
export function useAdminRefresh(refresh: () => Promise<unknown>) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const listener = (event: Event) => {
      const task = Promise.resolve().then(() => latest.current());
      const detail = (event as CustomEvent<RefreshDetail>).detail;
      if (detail?.waitUntil) detail.waitUntil(task);
      else void task.catch(() => undefined);
    };
    window.addEventListener('admin-refresh', listener);
    return () => window.removeEventListener('admin-refresh', listener);
  }, []);
}

export async function refreshAdminScreen() {
  const tasks: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent<RefreshDetail>('admin-refresh', {
    detail: { waitUntil: task => tasks.push(task) },
  }));
  await Promise.allSettled(tasks);
}
