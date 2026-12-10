import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import App from '../App';
import {OverlayProvider} from '../context/OverlayContext';

const state = vi.hoisted(() => ({user: null as null | {id: number; role: string}, loading: false, settings: vi.fn()}));
vi.mock('../hooks/useAuth', () => ({useAuth: () => ({user: state.user, isAuthenticated: !!state.user, isLoading: state.loading})}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({toasts: [], hasAuthToast: false})}));
vi.mock('../hooks/useSiteSettings', () => ({useSiteSettings: state.settings}));
vi.mock('../pages/HomePage', () => ({HomePage: () => <main>Trang chủ kiểm thử</main>}));
vi.mock('../pages/DashboardPage', () => ({DashboardPage: () => <main>Dashboard kiểm thử</main>}));
vi.mock('../components/common/GlobalAnnouncementPopup', () => ({GlobalAnnouncementPopup: () => <aside>Popup khác</aside>}));
vi.mock('../features/purchaseGuide/GuideCompanion', () => ({GuideCompanion: () => <aside>Tinh linh</aside>}));
vi.mock('../features/orderActivity/OrderActivityNotifications', () => ({OrderActivityNotifications: () => null}));
vi.mock('../features/proTrial/useProTrial', () => ({useProTrial: () => ({status: null})}));

const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36';
const title = 'Hãy mở bằng Safari hoặc Chrome';
const setAgent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);
const mount = (path = '/') => render(<MemoryRouter initialEntries={[path]}><OverlayProvider><App/></OverlayProvider></MemoryRouter>);

beforeEach(() => {
  state.user = null; state.loading = false;
  state.settings.mockReset().mockReturnValue({isMaintenance: false, isBackendOffline: false, settings: {}, loading: false, retry: vi.fn()});
  localStorage.clear(); sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {cleanup(); vi.restoreAllMocks();});

it.each([
  ['Zalo', `${iphone} Zalo/24.12.01`],
  ['Zalo', `${android} Zalo android/24.12.01`],
  ['Messenger', `${iphone} [FBAN/MessengerForiOS;FBAV/490.0.0;]`],
  ['Messenger', `${android} [FBAN/Orca-Android;FBAV/490.0.0;]`],
  ['Messenger', `${android} [FB_IAB/MESSENGER;FBAV/490.0.0;]`],
])('immediately warns visitors opening the website in %s (%s)', (app, agent) => {
  setAgent(agent); state.loading = true;
  mount();
  const dialog = screen.getByRole('dialog', {name: title});
  expect(dialog).toHaveTextContent(`trong ${app}`);
  expect(dialog).toHaveTextContent('không truy cập bằng trình duyệt trong Zalo hoặc Messenger');
  expect(state.settings).not.toHaveBeenCalled();
  expect(screen.queryByText('Popup khác')).not.toBeInTheDocument();
  expect(screen.queryByText('Tinh linh')).not.toBeInTheDocument();
});

it.each([
  `${iphone} Version/18.0 Mobile/15E148 Safari/604.1`,
  `${iphone} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`,
  android,
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  `${android} [FBAN/FB4A;FBAV/490.0.0;]`,
])('leaves ordinary browsers and unrelated apps alone (%s)', agent => {
  setAgent(agent); mount();
  expect(screen.queryByRole('dialog', {name: title})).not.toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveTextContent('Trang chủ kiểm thử');
});

it.each([
  [`${iphone} Zalo/24.12`, 'Safari'],
  [`${android} [FBAN/Orca-Android;]`, 'Chrome'],
])('offers device instructions for %s', (agent, browser) => {
  setAgent(agent); mount('/login');
  expect(screen.getByRole('list', {name: 'Cách mở bằng trình duyệt'})).toHaveTextContent(`Mở ${browser}`);
});

it('copies the full current URL including the destination and fragment', async () => {
  setAgent(`${iphone} Zalo/24.12`);
  window.history.replaceState(null, '', '/login?returnTo=%2Fdashboard%3Ftab%3Dlocket#huong-dan');
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.create(navigator, {clipboard: {value: {writeText}}}));
  try {
    mount('/login');
    fireEvent.click(screen.getByRole('button', {name: 'Sao chép liên kết'}));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép liên kết'));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(screen.getByLabelText('Liên kết website')).toHaveValue(window.location.href);
  } finally {vi.unstubAllGlobals();}
});

it('keeps a selectable link available if clipboard permission is denied', async () => {
  setAgent(`${android} Zalo/24.12`);
  vi.stubGlobal('navigator', Object.create(navigator, {clipboard: {value: {writeText: vi.fn().mockRejectedValue(new Error('Denied'))}}}));
  try {
    mount(); fireEvent.click(screen.getByRole('button', {name: 'Sao chép liên kết'}));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('chọn liên kết bên dưới'));
    const link = screen.getByLabelText('Liên kết website') as HTMLInputElement;
    expect(link).toHaveAttribute('readonly');
    fireEvent.focus(link);
    expect(link.selectionEnd).toBe(link.value.length);
  } finally {vi.unstubAllGlobals();}
});

it('can continue after acknowledgement and warns again on a fresh page mount', async () => {
  setAgent(`${android} Zalo/24.12`);
  const view = mount();
  fireEvent.click(screen.getByRole('button', {name: 'Đã hiểu'}));
  expect(screen.queryByRole('dialog', {name: title})).not.toBeInTheDocument();
  expect(screen.getByRole('main')).toBeVisible();
  expect(document.body.style.overflow).not.toBe('hidden');
  view.unmount(); mount();
  expect(screen.getByRole('dialog', {name: title})).toBeVisible();
});

it('keeps the warning closed when authentication changes during the same page visit', async () => {
  setAgent(`${android} [FBAN/Orca-Android;]`);
  const view = mount();
  fireEvent.click(screen.getByRole('button', {name: 'Đã hiểu'}));
  state.user = {id: 71, role: 'user'};
  await act(async () => view.rerender(<MemoryRouter><OverlayProvider><App/></OverlayProvider></MemoryRouter>));
  expect(screen.queryByRole('dialog', {name: title})).not.toBeInTheDocument();
  expect(await screen.findByRole('main')).toHaveTextContent('Dashboard kiểm thử');
});
