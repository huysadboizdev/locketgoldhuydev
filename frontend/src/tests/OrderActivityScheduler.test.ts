import {describe, expect, it} from 'vitest';
import {getGapMs, getInitialDelayMs, pickActivity, isActivityRoute, validateActivityConfig} from '../features/orderActivity/scheduler';
import {activityConfig, activityEvent} from './orderActivityTestSupport';

describe('historical activity scheduling', () => {
  it('draws a fresh inclusive random delay within the configured bounds', () => {
    const config = activityConfig();
    expect(getInitialDelayMs(config, () => 0)).toBe(8000);
    expect(getInitialDelayMs(config, () => .999999)).toBe(15000);
    expect(getGapMs(config, () => 0)).toBe(20000);
    expect(getGapMs(config, () => .999999)).toBe(45000);
    expect(getGapMs(activityConfig({delay_min_seconds: 2, delay_max_seconds: 5}), () => .999999)).toBe(5000);
  });
  it('keeps whole orders together, excludes cooldowns and prefers a different customer', () => {
    const a = activityEvent(), b = activityEvent('b', 'other');
    expect(pickActivity([a, b], {}, ['buyer-a'], 1_000_000, 600_000, () => 0).item).toBe(b);
    expect(pickActivity([a, b], {[b.event_key]: 999_000}, [], 1_000_000, 600_000, () => .99).item).toBe(a);
  });
  it('waits for a small pool without inventing orders or breaking the cooldown', () => {
    const a = activityEvent();
    expect(pickActivity([a], {[a.event_key]: 999_000}, [], 1_000_000, 600_000, () => 0)).toEqual({item: null, waitMs: 599_000});
    expect(pickActivity([], {}, [], 1_000_000, 600_000, () => 0)).toEqual({item: null, waitMs: 60_000});
    expect(pickActivity([a], {}, ['buyer-a'], 1_000_000, 600_000, () => 0).item).toBe(a);
  });
  it('allows public pages and the dashboard with explicit auth-page opt in', () => {
    for (const route of ['/', '/dns', '/track', '/dashboard', '/dashboard/orders']) expect(isActivityRoute(route, false)).toBe(true);
    for (const route of ['/admin', '/admin/orders', '/login', '/register', '/missing', '/dashboard-evil']) expect(isActivityRoute(route, false)).toBe(false);
    expect(isActivityRoute('/login', true)).toBe(true);
    expect(isActivityRoute('/register', true)).toBe(true);
  });
  it('validates bounds, real booleans, audiences and service filters before admin saves', () => {
    expect(validateActivityConfig(activityConfig())).toBeNull();
    for (const patch of [
      {display_seconds: NaN}, {display_seconds: 2}, {delay_min_seconds: 46}, {history_days: 1},
      {audience: 'invalid'}, {enabled: 'false'}, {service_types: []}, {service_types: ['pro', 'pro']},
      {service_types: ['spotify']}, {service_types: ['toString']}, {repeat_window_seconds: 0},
    ]) expect(validateActivityConfig({...activityConfig(), ...patch} as any)).toBeTruthy();
  });
});
