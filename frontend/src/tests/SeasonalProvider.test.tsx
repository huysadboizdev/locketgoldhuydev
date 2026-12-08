import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeasonalProvider, useSeasonal, useSeasonalCheckoutLock } from '../features/seasonal/SeasonalProvider';
import type { SeasonalSettings } from '../features/seasonal/types';

const config = (id: SeasonalSettings['active_theme'] = 'christmas'): SeasonalSettings => ({
  mode: 'auto', manual_theme: 'christmas', override_until: null, effects: 'subtle', events: [],
  active_theme: id, active_until: null, next_transition_at: null,
  server_now: '2026-12-08T12:00:00+07:00', timezone: 'Asia/Ho_Chi_Minh', upcoming: null,
});
function Probe({ locked = false }: { locked?: boolean }) {
  useSeasonalCheckoutLock(locked);
  const { season, effectsEnabled, toggleEffects } = useSeasonal();
  return <button onClick={toggleEffects}>{season || 'base'}:{effectsEnabled ? 'on' : 'off'}</button>;
}
function Fixture({ settings, locked = false, route = '/', refresh = vi.fn() }: {
  settings: SeasonalSettings | undefined; locked?: boolean; route?: string; refresh?: () => void;
}) {
  return <MemoryRouter initialEntries={[route]}><SeasonalProvider settings={settings} refresh={refresh}>
    <Probe locked={locked} />
  </SeasonalProvider></MemoryRouter>;
}
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('seasonal presentation', () => {
  it('uses only server-selected theme and falls back safely without settings', () => {
    const { rerender } = render(<Fixture settings={undefined} />);
    expect(screen.getByRole('button').textContent).toBe('base:off');
    rerender(<Fixture settings={config()} />);
    expect(screen.getByRole('button').textContent).toBe('christmas:on');
  });
  it('keeps admin neutral even when the public site has a holiday', () => {
    render(<Fixture settings={config()} route="/admin?tab=system" />);
    expect(screen.getByRole('button').textContent).toBe('base:off');
  });
  it('persists the user effect preference without mutating the active season', () => {
    const { unmount } = render(<Fixture settings={config()} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').textContent).toBe('christmas:off');
    unmount();
    render(<Fixture settings={config('tet')} />);
    expect(screen.getByRole('button').textContent).toBe('tet:off');
  });
  it('holds the active palette across settings updates while checkout is open', () => {
    const { rerender } = render(<Fixture settings={config()} locked />);
    rerender(<Fixture settings={config('tet')} locked />);
    expect(screen.getByRole('button').textContent).toBe('christmas:on');
    rerender(<Fixture settings={config('tet')} />);
    expect(screen.getByRole('button').textContent).toBe('tet:on');
  });
  it('refreshes at the next server transition using server-relative time', () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    render(<Fixture refresh={refresh} settings={{ ...config(), next_transition_at: '2026-12-08T12:00:02+07:00' }} />);
    act(() => vi.advanceTimersByTime(2100));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('honors prefers-reduced-motion even when effects are enabled by admin', () => {
    const previous = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    try {
      render(<Fixture settings={config()} />);
      expect(screen.getByRole('button').textContent).toBe('christmas:off');
    } finally { window.matchMedia = previous; }
  });
});
