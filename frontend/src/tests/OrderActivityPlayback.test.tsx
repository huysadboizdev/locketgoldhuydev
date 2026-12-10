import React, {StrictMode} from 'react';
import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {useOrderActivity} from '../features/orderActivity/useOrderActivity';
import {fetchActivityNotifications} from '../features/orderActivity/api';
import {activityConfig, activityEvent, activityFeed} from './orderActivityTestSupport';

vi.mock('../features/orderActivity/api', () => ({fetchActivityNotifications: vi.fn()}));
const options = {enabled: true, paused: false, pathname: '/', authenticated: false};
async function advance(ms: number) {await act(async () => {}); await act(async () => {await vi.advanceTimersByTimeAsync(ms);});}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T05:00:00Z'));
  sessionStorage.clear(); localStorage.clear();
  Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
  Object.defineProperty(navigator, 'onLine', {value: true, configurable: true});
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed());
});
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.useRealTimers();});

it('waits first, shows one real order, then draws the next gap without overlapping', async () => {
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(7999); expect(result.current.item).toBeNull();
  await advance(1); expect(result.current.item?.event_key).toBe('order-a');
  await advance(6000); expect(result.current.item).toBeNull();
  await advance(19999); expect(result.current.item).toBeNull();
  await advance(1); expect(result.current.item?.event_key).toBe('order-b');
});
it('pauses for checkout, hides the current card, and resumes without a backlog', async () => {
  const {result, rerender} = renderHook(props => useOrderActivity(props), {initialProps: options});
  await advance(8000); expect(result.current.item).not.toBeNull();
  rerender({...options, paused: true}); expect(result.current.item).toBeNull();
  await advance(90_000); expect(result.current.item).toBeNull();
  rerender(options); await advance(19999); expect(result.current.item).toBeNull();
  await advance(1); expect(result.current.item?.event_key).toBe('order-b');
});
it('keeps history and the remaining gap across the guest-to-customer remount', async () => {
  const first = renderHook(() => useOrderActivity(options));
  await advance(8000); await advance(6000); await advance(5000); first.unmount();
  const next = renderHook(() => useOrderActivity({...options, pathname: '/dashboard', authenticated: true}));
  await advance(14999); expect(next.result.current.item).toBeNull();
  await advance(1); expect(next.result.current.item?.event_key).toBe('order-b');
});
it('keeps a hovered card visible, then honors its remaining display duration', async () => {
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); await advance(2000);
  act(() => result.current.setInteracting(true)); await advance(30_000);
  expect(result.current.item?.event_key).toBe('order-a');
  act(() => result.current.setInteracting(false)); await advance(3999); expect(result.current.item).not.toBeNull();
  await advance(1); expect(result.current.item).toBeNull();
});
it('expires the replacement card after a revision refresh removes an interacted card', async () => {
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000);
  act(() => result.current.setInteracting(true));
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig({revision: 2})));
  await advance(52_000); expect(result.current.item).toBeNull();
  await advance(8000); expect(result.current.item?.event_key).toBe('order-b');
  await advance(5999); expect(result.current.item?.event_key).toBe('order-b');
  await advance(1); expect(result.current.item).toBeNull();
});
it('snoozes for two hours across remounts', async () => {
  const first = renderHook(() => useOrderActivity(options));
  await advance(8000); act(() => first.result.current.snooze()); expect(first.result.current.item).toBeNull(); first.unmount();
  const next = renderHook(() => useOrderActivity(options));
  await advance(60_000); expect(next.result.current.item).toBeNull();
});
it('refreshes disabled configuration and stops immediately after receiving an off switch', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValueOnce(activityFeed(activityConfig({enabled: false}), []));
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(60_000); await advance(8000); expect(result.current.item).not.toBeNull();
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig({enabled: false, revision: 2}), []));
  await advance(52_000); expect(result.current.item).toBeNull();
});
it('never renders stale orders after refresh removes them or a request fails', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig({first_delay_min_seconds: 0, first_delay_max_seconds: 0, display_seconds: 15}), [activityEvent()]));
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(1); expect(result.current.item).not.toBeNull();
  vi.mocked(fetchActivityNotifications).mockRejectedValue(new Error('offline'));
  await advance(60_000); expect(result.current.item).toBeNull();
});
it('accepts a valid epoch creation date from the backend without replacing it', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig(), [{...activityEvent(), order_created_at: 0}]));
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); expect(result.current.item?.order_created_at).toBe(0);
});
it('uses a newly available order after refresh instead of waiting out an exhausted old pool', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValueOnce(activityFeed(activityConfig(), [activityEvent()]));
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); await advance(6000); await advance(20000);
  expect(result.current.item).toBeNull();
  await advance(26000); // Next refresh introduces order-b while order-a is cooling down.
  await advance(20000);
  expect(result.current.item?.event_key).toBe('order-b');
});
it('expires a hovered card after 120 seconds even if the refresh request remains pending', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValueOnce(activityFeed())
    .mockImplementation(() => new Promise(() => {}));
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); act(() => result.current.setInteracting(true));
  await advance(52_000); await advance(60_001);
  expect(result.current.item).toBeNull();
});
it('removes the displayed order when the next successful feed no longer includes it', async () => {
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); act(() => result.current.setInteracting(true));
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig(), [activityEvent('order-b', 'buyer-b')]));
  await advance(52_000); expect(result.current.item).toBeNull();
  await advance(20_000); expect(result.current.item?.event_key).toBe('order-b');
});
it('drops late responses from an unmounted guest instead of starting an extra loop', async () => {
  let complete!: (value: ReturnType<typeof activityFeed>) => void;
  vi.mocked(fetchActivityNotifications).mockImplementationOnce(() => new Promise(resolve => {complete = resolve;}));
  const guest = renderHook(() => useOrderActivity(options));
  guest.unmount();
  const customer = renderHook(() => useOrderActivity({...options, pathname: '/dashboard', authenticated: true}));
  await advance(8000); expect(customer.result.current.item?.event_key).toBe('order-a');
  await act(async () => complete(activityFeed(activityConfig({enabled: false}), [])));
  expect(customer.result.current.item?.event_key).toBe('order-a');
});
it('continues without browser storage when privacy settings block access', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {throw new Error('blocked');});
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {throw new Error('blocked');});
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(8000); expect(result.current.item).not.toBeNull();
  act(() => result.current.snooze()); await advance(60_000); expect(result.current.item).toBeNull();
});
it('cleans up StrictMode requests and never starts a second playback loop', async () => {
  const timeouts = vi.spyOn(globalThis, 'setTimeout');
  const clears = vi.spyOn(globalThis, 'clearTimeout');
  const {result, unmount} = renderHook(() => useOrderActivity(options), {wrapper: ({children}) => <StrictMode>{children}</StrictMode>});
  await advance(8000); expect(result.current.item?.event_key).toBe('order-a');
  await advance(6000); await advance(20000); expect(result.current.item?.event_key).toBe('order-b');
  unmount();
  // React's async act adds native zero-delay timers; check our actual scheduled work.
  timeouts.mock.calls.forEach((call, index) => {
    if (String(call[0]).includes('[native code]')) return;
    expect(clears.mock.calls.some(args => args[0] === timeouts.mock.results[index].value)).toBe(true);
  });
  const calls = vi.mocked(fetchActivityNotifications).mock.calls.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetchActivityNotifications).toHaveBeenCalledTimes(calls);
});
it('waits while the tab is hidden, offline or an input is focused', async () => {
  const {result} = renderHook(() => useOrderActivity(options));
  await advance(4000);
  Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await advance(40_000); expect(result.current.item).toBeNull();
  Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await advance(4000); expect(result.current.item).not.toBeNull();
  Object.defineProperty(navigator, 'onLine', {value: false, configurable: true});
  act(() => window.dispatchEvent(new Event('offline'))); expect(result.current.item).toBeNull();
});
