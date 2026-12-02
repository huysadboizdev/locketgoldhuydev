import { StrictMode, useEffect } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useLatestAdminRequest, type AdminRequestTicket } from '../hooks/useLatestAdminRequest';

afterEach(cleanup);

it('keeps the controller stable for a query and invalidates tickets when filters change', () => {
  const { result, rerender } = renderHook(({ query }) => useLatestAdminRequest(query), {
    initialProps: { query: 'users?page=2' },
  });
  const previousController = result.current;
  const previous = previousController.begin({ silent: false })!;
  expect(previous).not.toBeNull();
  rerender({ query: 'users?page=2' });
  expect(result.current).toBe(previousController);
  expect(previous.isCurrent()).toBe(true);
  rerender({ query: 'admins?page=1' });
  expect(previous.isCurrent()).toBe(false);
  expect(previousController.begin({ silent: false })).toBeNull();
  expect(result.current.begin({ silent: false })!.isCurrent()).toBe(true);
});

it('allows only the newest foreground response to update data, errors and loading', async () => {
  const { result } = renderHook(() => useLatestAdminRequest('users'));
  const view = { data: '', error: '', loading: true };
  let resolveOld!: (data: string) => void;
  const oldResponse = new Promise<string>(resolve => { resolveOld = resolve; });
  const old = result.current.begin({ silent: false })!;
  const oldLoad = oldResponse.then(data => {
    if (old.isCurrent()) view.data = data;
  }).finally(() => {
    if (old.isCurrent()) view.loading = false;
    old.finish();
  });
  const current = result.current.begin({ silent: false })!;
  view.data = 'new response';
  await act(async () => { resolveOld('old response'); await oldLoad; });
  expect(view).toEqual({ data: 'new response', error: '', loading: true });
  expect(current.isCurrent()).toBe(true);
  current.finish();
});

it('ignores a stale rejection after the latest request has succeeded', async () => {
  const { result, rerender } = renderHook(({ query }) => useLatestAdminRequest(query), {
    initialProps: { query: 'user' },
  });
  let rejectOld!: (error: Error) => void;
  const oldResponse = new Promise<never>((_, reject) => { rejectOld = reject; });
  const old = result.current.begin({ silent: false })!;
  let error = '';
  const oldLoad = oldResponse.catch(reason => {
    if (old.isCurrent()) error = reason.message;
  }).finally(() => old.finish());
  rerender({ query: 'admin' });
  const current = result.current.begin({ silent: false })!;
  await act(async () => { rejectOld(new Error('stale network error')); await oldLoad; });
  expect(error).toBe('');
  expect(current.isCurrent()).toBe(true);
});

it('skips polling during a foreground load so the loading owner stays current', () => {
  const { result } = renderHook(() => useLatestAdminRequest('overview:week'));
  const foreground = result.current.begin({ silent: false })!;
  expect(result.current.begin({ silent: true })).toBeNull();
  expect(foreground.isCurrent()).toBe(true);
  foreground.finish();
  expect(result.current.begin({ silent: true })!.isCurrent()).toBe(true);
});

it('deduplicates polling and lets foreground refresh replace it without stale finish clearing the refresh', () => {
  const { result } = renderHook(() => useLatestAdminRequest('orders'));
  const poll = result.current.begin({ silent: true })!;
  expect(result.current.begin({ silent: true })).toBeNull();
  const refresh = result.current.begin({ silent: false })!;
  expect(poll.isCurrent()).toBe(false);
  poll.finish();
  poll.finish();
  expect(refresh.isCurrent()).toBe(true);
  expect(result.current.begin({ silent: true })).toBeNull();
  refresh.finish();
  const nextPoll = result.current.begin({ silent: true })!;
  refresh.finish();
  expect(nextPoll.isCurrent()).toBe(true);
  expect(result.current.begin({ silent: true })).toBeNull();
});

it('invalidates tickets after finishing and on unmount without affecting a remount', () => {
  const first = renderHook(() => useLatestAdminRequest('users'));
  const completed = first.result.current.begin({ silent: false })!;
  completed.finish();
  expect(completed.isCurrent()).toBe(false);
  const pending = first.result.current.begin({ silent: false })!;
  first.unmount();
  expect(pending.isCurrent()).toBe(false);
  expect(first.result.current.begin({ silent: false })).toBeNull();
  const second = renderHook(() => useLatestAdminRequest('users'));
  const remounted = second.result.current.begin({ silent: false })!;
  pending.finish();
  expect(remounted.isCurrent()).toBe(true);
});

it('reactivates on StrictMode effect replay while invalidating the first lifecycle ticket', () => {
  const tickets: AdminRequestTicket[] = [];
  const { unmount } = renderHook(() => {
    const requests = useLatestAdminRequest('users');
    useEffect(() => {
      const ticket = requests.begin({ silent: false });
      if (ticket) tickets.push(ticket);
    }, [requests]);
  }, { wrapper: StrictMode });
  expect(tickets).toHaveLength(2);
  expect(tickets[0].isCurrent()).toBe(false);
  expect(tickets[1].isCurrent()).toBe(true);
  unmount();
  expect(tickets[1].isCurrent()).toBe(false);
});
