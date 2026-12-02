import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { refreshAdminScreen, useAdminRefresh } from '../hooks/useAdminRefresh';

afterEach(cleanup);

it('refreshes with the current filters without remounting the screen', async () => {
  const load = vi.fn(async (_filter: string) => undefined);
  const { rerender } = renderHook(({ filter }) => useAdminRefresh(() => load(filter)), {
    initialProps: { filter: 'pending' },
  });
  rerender({ filter: 'completed' });
  await act(() => refreshAdminScreen());
  expect(load).toHaveBeenCalledExactlyOnceWith('completed');
});

it('keeps refresh pending until all active data requests finish, including failures', async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  renderHook(() => {
    useAdminRefresh(() => pending);
    useAdminRefresh(async () => { throw new Error('network unavailable'); });
  });
  let complete = false;
  const refresh = refreshAdminScreen().then(() => { complete = true; });
  await act(async () => { await Promise.resolve(); });
  expect(complete).toBe(false);
  await act(async () => { finish(); await refresh; });
  expect(complete).toBe(true);
});

it('does not refresh screens that have been left', async () => {
  const load = vi.fn(async () => undefined);
  const { unmount } = renderHook(() => useAdminRefresh(load));
  unmount();
  await refreshAdminScreen();
  expect(load).not.toHaveBeenCalled();
});
