import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeasonalProvider, useSeasonalCheckoutLock } from '../features/seasonal/SeasonalProvider';
import { SeasonalEffects } from '../features/seasonal/SeasonalEffects';
import { SeasonalBanner } from '../features/seasonal/SeasonalDecor';
import type { SeasonalSettings } from '../features/seasonal/types';
import { OverlayProvider } from '../context/OverlayContext';
import { ModalPortal } from '../components/common/ModalPortal';

const settings: SeasonalSettings = { mode: 'auto', manual_theme: 'christmas', override_until: null,
  effects: 'subtle', events: [], active_theme: 'christmas', active_until: null,
  next_transition_at: null, server_now: '2026-12-08T12:00:00+07:00', timezone: 'Asia/Ho_Chi_Minh', upcoming: null };
function Scene({ locked = false }: { locked?: boolean }) {
  useSeasonalCheckoutLock(locked);
  return <><SeasonalBanner /><SeasonalEffects /></>;
}
function Fixture({ config = settings, locked = false, route = '/' }: {
  config?: SeasonalSettings; locked?: boolean; route?: string;
}) {
  return <MemoryRouter initialEntries={[route]}><SeasonalProvider settings={config} refresh={vi.fn()}><Scene locked={locked} /></SeasonalProvider></MemoryRouter>;
}
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('visible seasonal effects', () => {
  it('renders Christmas snow and lets the visitor stop and resume it', () => {
    const view = render(<Fixture />);
    expect(view.container.querySelector('[data-seasonal-effects="christmas"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt hiệu ứng lễ hội' }));
    expect(view.container.querySelector('[data-seasonal-effects]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bật hiệu ứng lễ hội' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Bật hiệu ứng lễ hội' }));
    expect(view.container.querySelector('[data-seasonal-effects="christmas"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tắt hiệu ứng lễ hội' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('switches the effect artwork along with the season', () => {
    const view = render(<Fixture />);
    view.rerender(<Fixture config={{ ...settings, active_theme: 'halloween' }} />);
    expect(view.container.querySelector('[data-seasonal-effects="christmas"]')).toBeNull();
    expect(view.container.querySelector('[data-seasonal-effects="halloween"]')).toBeTruthy();
  });
  it('removes the overlay while any checkout is open and restores it afterwards', () => {
    const view = render(<Fixture />);
    view.rerender(<Fixture locked />);
    expect(view.container.querySelector('[data-seasonal-effects]')).toBeNull();
    view.rerender(<Fixture />);
    expect(view.container.querySelector('[data-seasonal-effects]')).toBeTruthy();
  });
  it('does not offer an ineffective enable button when the admin disables effects', () => {
    const view = render(<Fixture config={{ ...settings, effects: 'off' }} />);
    expect(screen.getByRole('button', { name: 'Hiệu ứng đã tắt bởi quản trị viên' })).toBeDisabled();
    expect(view.container.querySelector('[data-seasonal-effects]')).toBeNull();
  });
  it('respects reduced motion and labels the disabled control accurately', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    const view = render(<Fixture />);
    expect(screen.getByRole('button', { name: 'Hiệu ứng đã giảm theo thiết bị' })).toBeDisabled();
    expect(view.container.querySelector('[data-seasonal-effects]')).toBeNull();
  });
  it('keeps admin and non-seasonal pages free of the effect layer', () => {
    const admin = render(<Fixture route="/admin" />);
    expect(admin.container.querySelector('[data-seasonal-effects]')).toBeNull();
    admin.unmount();
    const base = render(<Fixture config={{ ...settings, mode: 'off', active_theme: null }} />);
    expect(base.container.querySelector('[data-seasonal-effects]')).toBeNull();
  });
  it('preserves the current palette inside body-portaled dialogs', () => {
    render(<MemoryRouter><OverlayProvider><SeasonalProvider settings={settings} refresh={vi.fn()}>
      <ModalPortal isOpen onClose={vi.fn()} ariaLabel="Chi tiết đơn"><button className="gold-primary">Tiếp tục</button></ModalPortal>
    </SeasonalProvider></OverlayProvider></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Tiếp tục' }).closest('[data-season]')).toHaveAttribute('data-season', 'christmas');
  });
});
