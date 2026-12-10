import React from 'react';
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {MemoryRouter, useLocation} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OrderActivityNotifications} from '../features/orderActivity/OrderActivityNotifications';
import {ActivityNotificationCard} from '../features/orderActivity/ActivityNotificationCard';
import {fetchActivityNotifications} from '../features/orderActivity/api';
import {activityConfig, activityEvent, activityFeed} from './orderActivityTestSupport';

const state = vi.hoisted(() => ({user: null as null | {id: number; role: string}, overlay: false, toasts: [] as object[], checkout: false, progress: null as any, guiding: false}));
vi.mock('../hooks/useAuth', () => ({useAuth: () => ({user: state.user, isAuthenticated: !!state.user, isLoading: false})}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({toasts: state.toasts})}));
vi.mock('../context/OverlayContext', () => ({useOverlay: () => ({hasActiveOverlay: state.overlay})}));
vi.mock('../features/seasonal/SeasonalProvider', () => ({useSeasonal: () => ({checkoutActive: state.checkout})}));
vi.mock('../features/purchaseGuide/PurchaseGuideProvider', () => ({usePurchaseGuide: () => ({progress: state.progress, state: {status: state.guiding ? 'guiding' : 'idle'}})}));
vi.mock('../features/orderActivity/api', () => ({fetchActivityNotifications: vi.fn()}));
function Location() {return <output aria-label="route">{useLocation().pathname + useLocation().search}</output>;}
function Fixture({route = '/', loading = false, unavailable = false}) {
  return <MemoryRouter initialEntries={[route]}><OrderActivityNotifications loading={loading} unavailable={unavailable}/><Location/></MemoryRouter>;
}
async function advance(ms: number) {await act(async () => {}); await act(async () => {await vi.advanceTimersByTimeAsync(ms);});}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T05:00:00Z')); vi.spyOn(Math, 'random').mockReturnValue(0);
  Object.assign(state, {user: null, overlay: false, toasts: [], checkout: false, progress: null, guiding: false});
  Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
  Object.defineProperty(navigator, 'onLine', {value: true, configurable: true});
  sessionStorage.clear(); localStorage.clear();
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed());
});
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.useRealTimers();});

it('shows the masked owner and historical date to guests, then navigates through login', async () => {
  render(<Fixture/>); await advance(8000);
  const card = screen.getByRole('complementary', {name: 'Đơn hàng đã hoàn tất'});
  expect(card).toHaveTextContent('@hu***'); expect(card).toHaveTextContent('đã nhận key');
  expect(card).toHaveTextContent('08/12/2026'); expect(card).not.toHaveTextContent('vừa mua');
  fireEvent.click(within(card).getByRole('button', {name: 'Xem dịch vụ'}));
  expect(screen.getByLabelText('route')).toHaveTextContent('/login?returnTo=%2Fdashboard%3Ftab%3Dlocket');
});
it('shows Pro completion in the dashboard and uses the product destination', async () => {
  state.user = {id: 2, role: 'user'};
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig(), [{...activityEvent(), service: 'pro', product_name: 'Pro 4 in 1', action: 'service_completed', destination: '/dashboard?tab=wizard&service=pro'}]));
  render(<Fixture route="/dashboard"/>); await advance(8000);
  expect(screen.getByRole('complementary')).toHaveTextContent('đã hoàn tất gói');
  fireEvent.click(screen.getByRole('button', {name: 'Xem dịch vụ'}));
  expect(screen.getByLabelText('route')).toHaveTextContent('/dashboard?tab=wizard&service=pro');
});
it('describes a free trial without claiming a paid purchase', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig(), [{...activityEvent(), service: 'pro', action: 'free_trial_completed'}]));
  render(<Fixture/>); await advance(8000);
  expect(screen.getByRole('complementary')).toHaveTextContent('dùng thử Pro miễn phí');
});
it('adds a handle marker to masked labels returned by the history endpoint', () => {
  render(<ActivityNotificationCard item={{...activityEvent(), actor_label: 'hu***'}} onClose={() => {}}/>);
  expect(screen.getByRole('complementary')).toHaveTextContent('@hu***');
});
it('continues to hold the card while keyboard focus remains after the pointer leaves', () => {
  const interacting = vi.fn();
  render(<ActivityNotificationCard item={activityEvent()} onClose={() => {}} onView={() => {}} onInteracting={interacting}/>);
  const card = screen.getByRole('complementary');
  fireEvent.mouseEnter(card);
  act(() => screen.getByRole('button', {name: 'Xem dịch vụ'}).focus());
  fireEvent.mouseLeave(card);
  expect(interacting).toHaveBeenLastCalledWith(true);
});
it.each(['/admin', '/admin/orders', '/missing', '/login', '/register'])('suppresses cards on %s by default', async route => {
  render(<Fixture route={route}/>); await advance(30_000); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});
it('allows auth pages only when the configuration enables them', async () => {
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig({show_auth_pages: true})));
  render(<Fixture route="/login"/>); await advance(8000); expect(screen.getByRole('complementary')).toBeInTheDocument();
});
it.each(['guests', 'logged_in'] as const)('enforces the %s audience', async audience => {
  state.user = audience === 'guests' ? {id: 2, role: 'user'} : null;
  vi.mocked(fetchActivityNotifications).mockResolvedValue(activityFeed(activityConfig({audience})));
  render(<Fixture/>); await advance(30_000); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});
it.each(['overlay', 'checkout', 'guiding', 'toasts', 'progress'] as const)('yields to %s without showing cards', async blocker => {
  if (blocker === 'toasts') state.toasts = [{}];
  else if (blocker === 'progress') state.progress = {pendingPayment: true};
  else state[blocker] = true;
  render(<Fixture/>); await advance(30_000); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});
it('stops for loading and backend maintenance/offline state', async () => {
  const {rerender} = render(<Fixture loading/>); await advance(30_000);
  expect(fetchActivityNotifications).not.toHaveBeenCalled();
  rerender(<Fixture unavailable/>); await advance(30_000); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});
it('waits while the visitor types and resumes after leaving the field', async () => {
  render(<><input aria-label="Thông tin"/><Fixture/></>);
  fireEvent.focus(screen.getByRole('textbox')); screen.getByRole('textbox').focus();
  await advance(30_000); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  screen.getByRole('textbox').blur(); await advance(8000); expect(screen.getByRole('complementary')).toBeInTheDocument();
});
