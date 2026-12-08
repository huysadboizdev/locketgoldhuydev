import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isSeasonId, SEASON_DESIGNS } from './designs';
import type { SeasonId, SeasonalSettings } from './types';

interface SeasonalContextValue {
  season: SeasonId | null;
  greeting: string;
  effectsEnabled: boolean;
  effectsAvailable: boolean;
  checkoutActive: boolean;
  motionReduced: boolean;
  toggleEffects: () => void;
  acquireLock: () => () => void;
}
const fallback: SeasonalContextValue = { season: null, greeting: '', effectsEnabled: false, effectsAvailable: false, checkoutActive: false, motionReduced: false,
  toggleEffects: () => {}, acquireLock: () => () => {} };
const Context = createContext(fallback);
export const useSeasonal = () => useContext(Context);

export function useSeasonalCheckoutLock(active: boolean) {
  const { acquireLock } = useSeasonal();
  useEffect(() => active ? acquireLock() : undefined, [active, acquireLock]);
}

export function SeasonalProvider({ settings, refresh, children }: {
  settings?: SeasonalSettings; refresh: () => void; children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  const desired = !isAdmin && settings?.mode !== 'off' && isSeasonId(settings?.active_theme) ? settings.active_theme : null;
  const desiredRef = useRef(desired);
  desiredRef.current = desired;
  const held = useRef<SeasonId | null>(null);
  const locks = useRef(new Set<symbol>());
  const [lockCount, setLockCount] = useState(0);
  const [effectsOff, setEffectsOff] = useState(() => {
    try { return localStorage.getItem('seasonal-effects') === 'off'; } catch { return false; }
  });
  const [motionReduced, setMotionReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const change = () => setMotionReduced(media?.matches ?? false);
    media?.addEventListener?.('change', change);
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => { media?.removeEventListener?.('change', change); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  const acquireLock = useCallback(() => {
    const token = Symbol('checkout');
    if (locks.current.size === 0) held.current = desiredRef.current;
    locks.current.add(token);
    setLockCount(locks.current.size);
    return () => { locks.current.delete(token); setLockCount(locks.current.size); };
  }, []);
  const toggleEffects = useCallback(() => setEffectsOff(previous => {
    const next = !previous;
    try { localStorage.setItem('seasonal-effects', next ? 'off' : 'on'); } catch { /* Private storage is optional. */ }
    return next;
  }), []);

  // The server clock and zone decide the event, even on a device with an incorrect clock.
  useEffect(() => {
    if (!settings?.next_transition_at) return;
    const remaining = Date.parse(settings.next_transition_at) - Date.parse(settings.server_now);
    if (!Number.isFinite(remaining)) return;
    const timer = window.setTimeout(refresh, Math.min(2_147_000_000, Math.max(250, remaining + 50)));
    return () => window.clearTimeout(timer);
  }, [settings?.next_transition_at, settings?.server_now, refresh]);
  const season = isAdmin ? null : lockCount ? held.current : desired;
  const greeting = (season && settings?.events.find(e => e.id === season)?.greeting) || (season ? SEASON_DESIGNS[season].greeting : '');
  const effectsAvailable = !!season && settings?.effects === 'subtle' && !motionReduced;
  const effectsEnabled = effectsAvailable && !effectsOff;
  const checkoutActive = lockCount > 0;
  const value = useMemo(() => ({ season, greeting, effectsEnabled, effectsAvailable, checkoutActive, motionReduced, toggleEffects, acquireLock }),
    [season, greeting, effectsEnabled, effectsAvailable, checkoutActive, motionReduced, toggleEffects, acquireLock]);
  return <Context.Provider value={value}>
    <div className="seasonal-root" data-season={season || undefined} data-effects={effectsEnabled ? 'subtle' : 'off'}
      data-season-paused={hidden ? 'true' : undefined}>
      {children}
    </div>
  </Context.Provider>;
}
