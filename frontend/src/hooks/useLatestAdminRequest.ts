import { useLayoutEffect, useMemo } from 'react';

export type AdminRequestTicket = {
  isCurrent(): boolean;
  finish(): void;
};

export type AdminRequestGuard = {
  begin(options: { silent: boolean }): AdminRequestTicket | null;
};

/**
 * Pass a key containing every search/filter/page/range parameter. The returned
 * object is stable for that key; include it in a loader's useCallback dependencies
 * together with the query values read by the loader. Check isCurrent before every
 * success/error/loading update, then call finish in finally, after those checks.
 */
export function useLatestAdminRequest(queryKey: string): AdminRequestGuard {
  const controller = useMemo(() => {
    let active = false;
    let generation = 0;
    let pending = false;

    const requests: AdminRequestGuard = {
      begin({ silent }) {
        // Polling must never displace a foreground loading owner or another poll.
        if (!active || (silent && pending)) return null;
        const requestGeneration = ++generation;
        pending = true;
        let finished = false;
        const isCurrent = () => active && !finished && generation === requestGeneration;
        return {
          isCurrent,
          finish() {
            if (isCurrent()) pending = false;
            finished = true;
          },
        };
      },
    };

    return {
      requests,
      activate() { active = true; },
      deactivate() {
        active = false;
        generation++;
        pending = false;
      },
    };
    // Each committed query has a distinct controller, including A -> B -> A.
  }, [queryKey]);

  // Cleanup precedes passive loader effects for the next query. Setup also runs
  // again during StrictMode replay, without reviving any old lifecycle tickets.
  useLayoutEffect(() => {
    controller.activate();
    return () => controller.deactivate();
  }, [controller]);

  return controller.requests;
}
