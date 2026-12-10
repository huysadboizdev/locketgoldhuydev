import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter, useLocation} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import App from '../App';
import {OverlayProvider} from '../context/OverlayContext';

const session = vi.hoisted(() => ({user: null as null | {id: number; username: string; role: string}}));
const popup = vi.hoisted(() => ({open: false}));
vi.mock('../hooks/useAuth', () => ({useAuth: () => ({user: session.user, isAuthenticated: !!session.user, isLoading: false})}));
vi.mock('../hooks/useSiteSettings', () => ({useSiteSettings: () => ({isMaintenance: false, isBackendOffline: false, settings: {}})}));
vi.mock('../pages/HomePage', () => ({HomePage: () => <main>Trang chủ</main>}));
vi.mock('../pages/DashboardPage', () => ({DashboardPage: () => <main>Trang khách hàng</main>}));
vi.mock('../pages/LoginPage', () => ({LoginPage: () => <main>Đăng nhập</main>}));
vi.mock('../pages/RegisterPage', () => ({RegisterPage: () => <main>Đăng ký</main>}));
vi.mock('../features/orderActivity/OrderActivityNotifications', () => ({OrderActivityNotifications: () => null}));
vi.mock('../components/common/GlobalAnnouncementPopup', async () => {
  const {ModalPortal} = await import('../components/common/ModalPortal');
  return {GlobalAnnouncementPopup: () => popup.open ? <ModalPortal isOpen ariaLabel="Thông báo kiểm tra" onClose={() => {}}><p>Thông báo</p></ModalPortal> : null};
});
vi.mock('../components/auth/AdminRoute', () => ({AdminRoute: () => <main>Quản trị</main>}));
beforeEach(() => {localStorage.clear();session.user = null;popup.open = false;});
afterEach(() => {cleanup();vi.useRealTimers();vi.restoreAllMocks();});
function GuideRoute() {
  const {pathname, search} = useLocation();
  return <output data-testid="guide-route">{pathname}{search}</output>;
}
const mount = (path = '/') => render(<MemoryRouter initialEntries={[path]}><OverlayProvider><App/></OverlayProvider><GuideRoute/></MemoryRouter>);
const landingTitle = 'Mình giúp bạn bắt đầu nhé!';
const dashboardTitle = 'Mình hướng dẫn bạn dùng trang nhé!';
const welcomePrompt = () => screen.queryByRole('dialog', {name: landingTitle}) || screen.queryByRole('dialog', {name: dashboardTitle}) || screen.queryByRole('complementary', {name: 'Lời chào tinh linh'});

it('automatically opens login and registration guidance for landing-page visitors', async () => {
  mount();
  expect(await screen.findByRole('dialog', {name: landingTitle})).toBeVisible();
  expect(screen.getByRole('button', {name: 'Đăng nhập', exact: true})).toBeVisible();
  expect(screen.getByRole('button', {name: 'Đăng ký tài khoản', exact: true})).toBeVisible();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
});

it.each([['Đăng nhập', '/login'], ['Đăng ký tài khoản', '/register']])('opens %s from the automatic landing guide', async (label, path) => {
  mount();
  fireEvent.click(await screen.findByRole('button', {name: label, exact: true}));
  await waitFor(() => {
    const destination = new URL(screen.getByTestId('guide-route').textContent!, 'https://example.invalid');
    expect(destination.pathname).toBe(path);
    expect(destination.searchParams.get('returnTo')).toBe('/dashboard');
  });
  expect(screen.queryByRole('dialog', {name: landingTitle})).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', {name: 'Bước hướng dẫn mua'})).not.toBeInTheDocument();
});

it('asks again after the visitor closes the automatic guide and reloads', async () => {
  const first = mount();
  await screen.findByRole('dialog', {name: landingTitle});
  fireEvent.click(screen.getByRole('button', {name: 'Đóng tinh linh'}));
  expect(welcomePrompt()).not.toBeInTheDocument();
  first.unmount();
  mount();
  expect(await screen.findByRole('dialog', {name: landingTitle})).toBeVisible();
});

it('waits for an existing dialog to close before automatically greeting visitors', async () => {
  popup.open = true;
  const view = mount();
  expect(screen.getByRole('dialog', {name: 'Thông báo kiểm tra'})).toBeVisible();
  expect(screen.queryByRole('dialog', {name: landingTitle})).not.toBeInTheDocument();
  popup.open = false;
  view.rerender(<MemoryRouter initialEntries={['/']}><OverlayProvider><App/></OverlayProvider><GuideRoute/></MemoryRouter>);
  expect(await screen.findByRole('dialog', {name: landingTitle})).toBeVisible();
});

it.each(['/login', '/register'])('keeps the automatic landing prompt out of the %s form', async path => {
  mount(path);
  await waitFor(() => expect(screen.getByTestId('guide-route')).toHaveTextContent(path));
  expect(screen.queryByRole('dialog', {name: landingTitle})).not.toBeInTheDocument();
});

it('asks existing accounts again after a reload and keeps manual help available', async () => {
  session.user = {id: 71, username: 'existing-customer', role: 'user'};
  const first = mount('/dashboard');
  fireEvent.click(await screen.findByRole('button', {name: 'Mình tự khám phá'}));
  expect(welcomePrompt()).not.toBeInTheDocument();
  first.unmount();
  mount('/dashboard');
  expect(await screen.findByRole('dialog', {name: dashboardTitle})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: 'Đóng tinh linh'}));
  fireEvent.click(screen.getByRole('button', {name: /Mở tinh linh hướng dẫn/i}));
  expect(await screen.findByRole('button', {name: 'Hướng dẫn mua'})).toBeVisible();
});

it('separates saved preferences when accounts switch', async () => {
  session.user = {id: 71, username: 'first', role: 'user'};
  const view = mount('/dashboard');
  fireEvent.click(await screen.findByRole('button', {name: 'Tạm ẩn trong 2 giờ'}));
  session.user = {id: 72, username: 'second', role: 'user'};
  view.rerender(<MemoryRouter initialEntries={['/dashboard']}><OverlayProvider><App/></OverlayProvider></MemoryRouter>);
  expect(await screen.findByRole('dialog', {name: dashboardTitle})).toBeVisible();
});

it('shows the welcome again for accounts that permanently dismissed the old version', () => {
  session.user = {id: 71, username: 'existing-customer', role: 'user'};
  localStorage.setItem('purchase-guide:v1:user:71', JSON.stringify({version: 1, introSeen: true, mode: 'minimized', completedJourneys: ['keyshop']}));
  mount('/dashboard');
  expect(screen.getByRole('dialog', {name: dashboardTitle})).toBeInTheDocument();
});

it('automatically introduces the dashboard without needing a launcher click', async () => {
  session.user = {id: 71, username: 'customer', role: 'user'};
  mount('/dashboard');
  const welcome = await screen.findByRole('dialog', {name: dashboardTitle});
  expect(welcome).toBeVisible();
  expect(screen.getByRole('button', {name: 'Hướng dẫn mình'})).toBeVisible();
  expect(screen.getByRole('button', {name: 'Mở ví Coin'})).toBeVisible();
  expect(screen.getByRole('button', {name: 'Đơn của tôi', exact: true})).toBeVisible();
  expect(screen.queryByRole('complementary', {name: 'Lời chào tinh linh'})).not.toBeInTheDocument();
});

it('automatically continues guidance after a guest becomes an authenticated customer', async () => {
  const view = mount('/');
  await screen.findByRole('dialog', {name: landingTitle});
  session.user = {id: 71, username: 'customer', role: 'user'};
  view.rerender(<MemoryRouter initialEntries={['/']}><OverlayProvider><App/></OverlayProvider><GuideRoute/></MemoryRouter>);
  expect(await screen.findByRole('dialog', {name: dashboardTitle})).toBeVisible();
  expect(screen.getByTestId('guide-route')).toHaveTextContent('/dashboard');
  expect(screen.queryByRole('dialog', {name: landingTitle})).not.toBeInTheDocument();
});

it.each([['Mở ví Coin', 'wallet'], ['Đơn của tôi', 'orders']])('guides customers directly to %s', async (label, tab) => {
  session.user = {id: 71, username: 'customer', role: 'user'};
  mount('/dashboard');
  fireEvent.click(await screen.findByRole('button', {name: label, exact: true}));
  expect(screen.getByTestId('guide-route')).toHaveTextContent(`/dashboard?tab=${tab}`);
  expect(screen.queryByRole('dialog', {name: dashboardTitle})).not.toBeInTheDocument();
});

it('waits for a blocking dashboard dialog before showing the automatic guide', async () => {
  popup.open = true;
  session.user = {id: 71, username: 'customer', role: 'user'};
  const view = mount('/dashboard');
  expect(screen.queryByRole('dialog', {name: dashboardTitle})).not.toBeInTheDocument();
  popup.open = false;
  view.rerender(<MemoryRouter initialEntries={['/dashboard']}><OverlayProvider><App/></OverlayProvider><GuideRoute/></MemoryRouter>);
  expect(await screen.findByRole('dialog', {name: dashboardTitle})).toBeVisible();
});

it.each(['guest', 'account'])('keeps the two-hour deadline across reloads for a %s', async audience => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T09:00:00Z'));
  if (audience === 'account') session.user = {id: 71, username: 'existing-customer', role: 'user'};
  const first = mount();
  fireEvent.click(screen.getByRole('button', {name: 'Tạm ẩn trong 2 giờ'}));
  expect(welcomePrompt()).not.toBeInTheDocument();
  first.unmount();
  await act(async () => {await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 - 1);});
  const reloaded = mount();
  expect(welcomePrompt()).not.toBeInTheDocument();
  reloaded.unmount();
  await act(async () => {await vi.advanceTimersByTimeAsync(1);});
  mount();
  expect(welcomePrompt()).toBeInTheDocument();
});

it('restores the welcome when the two-hour pause expires without a reload', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T09:00:00Z'));
  mount();
  fireEvent.click(screen.getByRole('button', {name: 'Tạm ẩn trong 2 giờ'}));
  await act(async () => {await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 - 1);});
  expect(welcomePrompt()).not.toBeInTheDocument();
  await act(async () => {await vi.advanceTimersByTimeAsync(1);});
  expect(welcomePrompt()).toBeInTheDocument();
});

it('allows opening help manually while the welcome is snoozed', () => {
  mount();
  fireEvent.click(screen.getByRole('button', {name: 'Tạm ẩn trong 2 giờ'}));
  fireEvent.click(screen.getByRole('button', {name: 'Mở tinh linh hướng dẫn'}));
  expect(screen.getByRole('dialog', {name: 'Tinh linh hướng dẫn'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Đóng tinh linh'}));
  expect(welcomePrompt()).not.toBeInTheDocument();
});

it('does not put the customer companion on admin pages', async () => {
  session.user = {id: 1, username: 'admin', role: 'admin'};
  mount('/admin');
  expect(await screen.findByText('Quản trị')).toBeVisible();
  expect(screen.queryByRole('button', {name: /Mở tinh linh hướng dẫn/i})).not.toBeInTheDocument();
});

it.each([
  ['Nâng cấp Locket Pro', 'wizard&service=pro'],
  ['Nâng cấp Locket Gold', 'locket'],
  ['Mua key Netflix', 'netflix'],
])('takes %s directly to its own module (%s)', async (choice, destination) => {
  session.user = {id: 71, username: 'existing-customer', role: 'user'};
  mount('/dashboard');
  fireEvent.click(await screen.findByRole('button', {name: 'Hướng dẫn mình'}));
  fireEvent.click(screen.getByRole('button', {name: choice, exact: true}));
  expect(screen.getByTestId('guide-route')).toHaveTextContent(`/dashboard?tab=${destination}`);
  expect(screen.getByRole('complementary', {name: 'Bước hướng dẫn mua'})).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each([
  ['Nâng cấp Locket Pro', 'wizard&service=pro'],
  ['Nâng cấp Locket Gold', 'locket'],
  ['Mua key Netflix', 'netflix'],
].flatMap(([choice, tab]) => [
  [choice, tab, 'Đăng nhập để mua gói', '/login'],
  [choice, tab, 'Đăng ký tài khoản', '/register'],
]))('keeps the selected %s destination (%s) through %s', async (choice, tab, action, path) => {
  mount('/');
  expect(screen.getByText('Trang chủ')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Xem hướng dẫn mua gói'}));
  fireEvent.click(screen.getByRole('button', {name: choice, exact: true}));
  expect(screen.getByTestId('guide-route')).toHaveTextContent('/');
  fireEvent.click(screen.getByRole('button', {name: action}));
  await waitFor(() => {
    const destination = new URL(screen.getByTestId('guide-route').textContent!, 'https://example.invalid');
    expect(destination.pathname).toBe(path);
    expect(destination.searchParams.get('returnTo')).toBe(`/dashboard?tab=${tab}`);
  });
  expect(screen.queryByRole('complementary', {name: 'Bước hướng dẫn mua'})).not.toBeInTheDocument();
});
