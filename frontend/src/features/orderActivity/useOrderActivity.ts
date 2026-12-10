import {useCallback, useEffect, useRef, useState} from 'react';
import {fetchActivityNotifications} from './api';
import {getGapMs, getInitialDelayMs, isActivityRoute, pickActivity, validateActivityConfig} from './scheduler';
import type {HistoricalOrderActivity, OrderActivityResponse} from './types';

const SESSION_KEY = 'locket:historical-activity:v1';
const SNOOZE_KEY = 'locket:historical-activity:snoozed';
const REFRESH_MS = 60_000;
const STALE_MS = 120_000;
type Session = {revision: number | null; nextAt: number | null; seen: Record<string, number>; actors: string[]};
type Clock = {initialized: boolean; phase: 'waiting' | 'showing'; remaining: number; started: number | null; blocked: boolean; exhausted: boolean};

function readSession(): Session {
  const empty: Session = {revision: null, nextAt: null, seen: {}, actors: []};
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (!value || typeof value !== 'object') return empty;
    const seen: Record<string, number> = {};
    for (const [key, time] of Object.entries(value.seen || {}).slice(-300)) {
      if (key.length <= 128 && typeof time === 'number' && Number.isFinite(time) && time <= Date.now()
        && time > Date.now() - 3_600_000) seen[key] = time;
    }
    return {revision: Number.isSafeInteger(value.revision) ? value.revision : null,
      nextAt: typeof value.nextAt === 'number' && Number.isFinite(value.nextAt) ? value.nextAt : null,
      seen, actors: Array.isArray(value.actors) ? value.actors.filter((key: unknown) => typeof key === 'string' && key.length <= 128).slice(-5) : []};
  } catch {return empty;}
}
function readSnooze(): number {
  try {const value = Number(localStorage.getItem(SNOOZE_KEY)); return Number.isFinite(value) && value > Date.now() ? Math.min(value, Date.now() + 7_200_000) : 0;}
  catch {return 0;}
}
function inputFocused(): boolean {
  return document.activeElement instanceof HTMLElement && !!document.activeElement.closest('input, textarea, select, [contenteditable="true"]');
}
function validResponse(response: OrderActivityResponse): boolean {
  return response?.success === true && validateActivityConfig(response.config) === null && Array.isArray(response.items)
    && response.items.length <= 24 && response.items.every(item => item.source === 'historical_order'
      && typeof item.event_key === 'string' && typeof item.actor_key === 'string'
      && typeof item.actor_label === 'string' && typeof item.product_name === 'string'
      && ['locket', 'pro', 'netflix'].includes(item.service)
      && ['key_delivered', 'service_completed', 'free_trial_completed'].includes(item.action)
      && Number.isFinite(item.order_created_at) && item.order_created_at >= 0 && item.order_created_at < 253402300800
      && (item.completed_at === null || Number.isFinite(item.completed_at)));
}

export function useOrderActivity({enabled, paused, pathname, authenticated}: {
  enabled: boolean; paused: boolean; pathname: string; authenticated: boolean;
}) {
  const [feed, setFeed] = useState<OrderActivityResponse | null>(null);
  const [healthy, setHealthy] = useState(false);
  const [visible, setVisible] = useState(document.visibilityState === 'visible');
  const [online, setOnline] = useState(navigator.onLine !== false);
  const [typing, setTyping] = useState(inputFocused);
  const [item, setItem] = useState<HistoricalOrderActivity | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(readSnooze);
  const [wake, setWake] = useState(0);
  const session = useRef<Session | null>(null);
  if (!session.current) session.current = readSession();
  const memory = session.current;
  const clock = useRef<Clock>({initialized: false, phase: 'waiting', remaining: 0, started: null, blocked: false, exhausted: false});
  const checkedPool = useRef<OrderActivityResponse | null>(null);
  const currentItem = useRef<HistoricalOrderActivity | null>(null);
  const latestFeed = useRef(feed); latestFeed.current = feed;
  const lastSuccess = useRef(0);

  const persist = useCallback(() => {
    try {sessionStorage.setItem(SESSION_KEY, JSON.stringify(memory));} catch { /* Playback works with storage blocked. */ }
  }, [memory]);

  useEffect(() => {
    const visibility = () => setVisible(document.visibilityState === 'visible');
    const connectivity = () => setOnline(navigator.onLine !== false);
    const focus = () => setTyping(inputFocused());
    const blur = () => {queueMicrotask(focus);};
    const storage = (event: StorageEvent) => {if (event.key === SNOOZE_KEY) setSnoozedUntil(readSnooze());};
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', blur);
    window.addEventListener('online', connectivity); window.addEventListener('offline', connectivity);
    window.addEventListener('storage', storage);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('focusin', focus); document.removeEventListener('focusout', blur);
      window.removeEventListener('online', connectivity); window.removeEventListener('offline', connectivity);
      window.removeEventListener('storage', storage);
    };
  }, []);

  // A single fetch loop, independent from playback/hover/checkout state.
  useEffect(() => {
    if (!enabled || !visible || !online) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const load = async () => {
      let next = REFRESH_MS;
      try {
        const response = await fetchActivityNotifications();
        if (cancelled) return;
        if (!validResponse(response)) throw new Error('Invalid historical activity feed');
        attempts = 0;
        lastSuccess.current = Date.now();
        setFeed(response); setHealthy(true);
      } catch {
        if (cancelled) return;
        attempts++;
        next = Math.min(60_000, 15_000 * 2 ** Math.min(attempts - 1, 2));
        setHealthy(false);
      }
      if (!cancelled) timer = setTimeout(() => {void load();}, next);
    };
    void load();
    return () => {cancelled = true; clearTimeout(timer);};
  }, [enabled, visible, online]);

  // Hover/focus may stop the display clock, but must never keep stale data alive.
  useEffect(() => {
    if (!healthy) return;
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      const remaining = lastSuccess.current + STALE_MS - Date.now();
      if (remaining <= 0) setHealthy(false);
      else timer = setTimeout(expire, remaining);
    };
    expire();
    return () => clearTimeout(timer);
  }, [healthy, feed]);

  useEffect(() => {
    if (!snoozedUntil) return;
    const timer = setTimeout(() => setSnoozedUntil(0), Math.max(0, snoozedUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [snoozedUntil]);

  const finish = useCallback(() => {
    const config = latestFeed.current?.config;
    currentItem.current = null; setItem(null); setInteracting(false);
    clock.current.phase = 'waiting'; clock.current.started = null;
    clock.current.exhausted = false;
    clock.current.remaining = config ? getGapMs(config) : REFRESH_MS;
    memory.nextAt = Date.now() + clock.current.remaining;
    persist(); setWake(value => value + 1);
  }, [memory, persist]);
  const snooze = useCallback(() => {
    const until = Date.now() + 7_200_000;
    try {localStorage.setItem(SNOOZE_KEY, String(until));} catch { /* In-memory snooze still works. */ }
    setSnoozedUntil(until); finish();
  }, [finish]);

  useEffect(() => {
    const config = feed?.config;
    const timerClock = clock.current;
    const allowed = enabled && healthy && config?.enabled && visible && online && !typing && !paused
      && snoozedUntil <= Date.now() && Date.now() - lastSuccess.current < STALE_MS
      && isActivityRoute(pathname, config.show_auth_pages)
      && (config.audience === 'all' || config.audience === 'logged_in' && authenticated || config.audience === 'guests' && !authenticated);

    const scheduleGap = () => {
      currentItem.current = null; setItem(null); setInteracting(false);
      timerClock.phase = 'waiting'; timerClock.remaining = config ? getGapMs(config) : REFRESH_MS;
      timerClock.exhausted = false;
      memory.nextAt = Date.now() + timerClock.remaining;
      persist();
    };
    if (!allowed || !config) {
      if (currentItem.current) scheduleGap();
      if (timerClock.initialized) timerClock.blocked = true;
      return;
    }
    if (!timerClock.initialized || memory.revision !== config.revision) {
      const sameRevision = memory.revision === config.revision;
      if (currentItem.current) {currentItem.current = null; setItem(null); setInteracting(false);}
      timerClock.initialized = true; timerClock.phase = 'waiting';
      timerClock.remaining = sameRevision && memory.nextAt !== null
        ? Math.min(600_000, Math.max(3000, memory.nextAt - Date.now())) : getInitialDelayMs(config);
      memory.revision = config.revision; timerClock.blocked = false;
      timerClock.exhausted = false;
    }
    if (checkedPool.current !== feed) {
      checkedPool.current = feed;
      if (timerClock.exhausted && pickActivity(feed.items, memory.seen, memory.actors, Date.now(), config.repeat_window_seconds * 1000).item) {
        timerClock.remaining = Math.min(timerClock.remaining, getGapMs(config));
        timerClock.exhausted = false;
      }
    }
    if (currentItem.current && !feed.items.some(event => event.event_key === currentItem.current?.event_key)) scheduleGap();
    if (timerClock.blocked) {timerClock.remaining = Math.max(3000, timerClock.remaining); timerClock.blocked = false;}
    if (interacting && currentItem.current) return;
    if (timerClock.phase === 'waiting') {memory.nextAt = Date.now() + timerClock.remaining; persist();}

    timerClock.started = performance.now();
    const timer = setTimeout(() => {
      timerClock.started = null;
      if (Date.now() - lastSuccess.current >= STALE_MS) {scheduleGap(); setWake(value => value + 1); return;}
      if (timerClock.phase === 'showing') {scheduleGap();}
      else {
        const now = Date.now();
        memory.seen = Object.fromEntries(Object.entries(memory.seen).filter(([, at]) => now - at < 3_600_000).slice(-300));
        const next = pickActivity(feed.items, memory.seen, memory.actors, now, config.repeat_window_seconds * 1000);
        if (next.item) {
          timerClock.exhausted = false;
          currentItem.current = next.item; setItem(next.item);
          memory.seen[next.item.event_key] = now;
          memory.actors = [...memory.actors, next.item.actor_key].slice(-5);
          timerClock.phase = 'showing'; timerClock.remaining = config.display_seconds * 1000;
          // If auth remounts during this card, resume with a gap and a different order.
          memory.nextAt = now + timerClock.remaining + getGapMs(config);
        } else {
          timerClock.exhausted = true;
          timerClock.remaining = next.waitMs; memory.nextAt = now + next.waitMs;
        }
        persist();
      }
      setWake(value => value + 1);
    }, Math.max(0, timerClock.remaining));
    return () => {
      clearTimeout(timer);
      if (timerClock.started !== null) {
        timerClock.remaining = Math.max(0, timerClock.remaining - (performance.now() - timerClock.started));
        timerClock.started = null;
      }
      if (timerClock.phase === 'waiting') {memory.nextAt = Date.now() + timerClock.remaining; persist();}
    };
  }, [enabled, healthy, feed, visible, online, typing, paused, snoozedUntil, pathname, authenticated, interacting, wake, memory, persist]);

  return {item, dismiss: finish, snooze, setInteracting};
}
