import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardPage } from '../pages/DashboardPage';
import {OverlayProvider} from '../context/OverlayContext';
import {PurchaseGuideProvider} from '../features/purchaseGuide/PurchaseGuideProvider';
import {GuideCompanion} from '../features/purchaseGuide/GuideCompanion';

vi.mock('../api/endpoints', () => ({
  fetchPlans: vi.fn(() => new Promise(() => {})),
  fetchWalletBalance: vi.fn(() => new Promise(() => {})),
  fetchUserOrders: vi.fn(() => new Promise(() => {})),
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'huy', display_name: 'Huy', email: 'huy@example.com' },
    logout: vi.fn(),
  }),
}));

vi.mock('../hooks/useToast', () => ({
  useToast: () => ({ success: vi.fn() }),
}));


vi.mock('../hooks/useReviews', () => ({
  useReviews: () => ({
    myReview: null,
    myReviewLoading: false,
    hasReview: false,
    isEligible: false,
    refreshMyReview: vi.fn().mockResolvedValue(undefined),
    submitReview: vi.fn(),
    updateReview: vi.fn(),
    deleteReview: vi.fn(),
  }),
}));

vi.mock('../hooks/useLiveRefresh', () => ({ useLiveRefresh: vi.fn() }));
vi.mock('../components/layout/ThemeToggle', () => ({ ThemeToggle: () => null }));
vi.mock('../pages/dashboard/OverviewView', () => ({ OverviewView: () => null }));
vi.mock('../pages/dashboard/ActivationWizard', () => ({ ActivationWizard: ({includeLocketKeys, serviceScope, onGoToOrders}: {includeLocketKeys?: boolean; serviceScope?: 'pro'; onGoToOrders?: () => void}) =>
  <div data-testid="wizard-catalog" data-service-scope={serviceScope} data-include-locket-keys={String(!!includeLocketKeys)}><button onClick={onGoToOrders}>Xem tất cả đơn hàng</button></div> }));
vi.mock('../pages/dashboard/NetflixStore', () => ({NetflixStore: function MockStore({productType, onGoToOrders}: {productType?: string; onGoToOrders?: () => void}) {
  const identity = React.useRef(Math.random());
  return <div data-testid="keyshop-section" data-instance={identity.current}>{productType}<button onClick={onGoToOrders}>Xem tất cả đơn hàng</button></div>;
}}));
vi.mock('../pages/dashboard/WalletView', () => ({ WalletView: () => null }));
vi.mock('../pages/dashboard/OrdersView', () => ({ OrdersView: () => <div data-testid="orders-history-hub" /> }));
vi.mock('../pages/dashboard/FeedbackView', () => ({ FeedbackView: () => null }));
vi.mock('../features/locketFrames/LocketFrames', () => ({LocketFrames: () => <div data-testid="locket-frames-page"/>}));
vi.mock('../components/reviews/PostServiceReviewPrompt', () => ({ PostServiceReviewPrompt: () => null }));

function renderDashboard(entry = '/dashboard') {
  const view = render(
    <MemoryRouter initialEntries={[entry]}>
      <OverlayProvider><PurchaseGuideProvider scope="user:1"><DashboardPage /><GuideCompanion authenticated /></PurchaseGuideProvider></OverlayProvider>
    </MemoryRouter>
  );
  const welcome = screen.getByRole('dialog', { name: 'Mình hướng dẫn bạn dùng trang nhé!' });
  fireEvent.click(within(welcome).getByRole('button', { name: 'Đóng tinh linh' }));
  return view;
}

describe('dashboard support launcher', () => {
  it('keeps the removed tools unavailable from their old URL', () => {
    renderDashboard('/dashboard?tab=customize&tool=caption');
    expect(screen.queryByRole('button',{name:'Tùy chỉnh Locket'})).not.toBeInTheDocument();
    expect(screen.getAllByRole('button',{name:'Khung Locket'})).toHaveLength(1);
  });
  it('opens the frame library from desktop/mobile navigation and its direct URL', () => {
    const view=renderDashboard('/dashboard?tab=frames');
    expect(screen.getByTestId('locket-frames-page')).toBeInTheDocument();
    const buttons=screen.getAllByRole('button',{name:'Khung Locket'});
    expect(buttons).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button',{name:'Tổng quan'})[0]);
    fireEvent.click(screen.getByRole('button',{name:'Thêm'}));
    fireEvent.click(within(screen.getByRole('dialog',{name:'Thêm tiện ích'})).getByRole('button',{name:'Khung Locket'}));
    expect(screen.getByTestId('locket-frames-page')).toBeInTheDocument();
    view.unmount();
  });
  it.each(['Locket Gold', 'Netflix', 'Locket Gold Pro 4 in 1'])('opens the central order history from %s', (section) => {
    renderDashboard();
    fireEvent.click(screen.getAllByRole('button', {name: section === 'Locket Gold Pro 4 in 1' ? /Locket Gold Pro 4 in 1/ : section})[0]);
    fireEvent.click(screen.getByRole('button', {name: 'Xem tất cả đơn hàng'}));
    expect(screen.getByTestId('orders-history-hub')).toBeInTheDocument();
  });
  it('distinguishes Locket key, manual Pro and Netflix in navigation', () => {
    renderDashboard();
    expect(screen.getAllByRole('button', {name: /Locket Gold Pro 4 in 1/})).toHaveLength(2);
    expect(screen.getAllByRole('button', {name: 'Locket Gold'})).toHaveLength(2);
    expect(screen.getAllByRole('button', {name: 'Netflix'})).toHaveLength(1);
    expect(screen.queryByRole('button', {name: 'Netflix & Locket key'})).not.toBeInTheDocument();
  });

  it('switches key sections without remounting the shared payment UI', () => {
    renderDashboard();
    fireEvent.click(screen.getAllByRole('button', {name: 'Locket Gold'})[0]);
    const identity = screen.getByTestId('keyshop-section').getAttribute('data-instance');
    expect(screen.getByTestId('keyshop-section')).toHaveTextContent('locket');
    fireEvent.click(screen.getAllByRole('button', {name: 'Netflix'})[0]);
    expect(screen.getByTestId('keyshop-section')).toHaveTextContent('netflix');
    expect(screen.getByTestId('keyshop-section')).toHaveAttribute('data-instance', identity);
  });

  it.each([0, 1])('opens only Pro from navigation button %i', (index) => {
    renderDashboard();
    fireEvent.click(screen.getAllByRole('button', {name: /Locket Gold Pro 4 in 1/})[index]);
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-service-scope', 'pro');
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-include-locket-keys', 'false');
    expect(screen.queryByTestId('keyshop-section')).not.toBeInTheDocument();
  });

  it.each(['/dashboard?tab=wizard', '/dashboard?tab=wizard&service=pro'])('keeps direct Pro entry isolated: %s', (entry) => {
    renderDashboard(entry);
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-service-scope', 'pro');
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-include-locket-keys', 'false');
  });

  it('opens only Pro from the new activation shortcut', () => {
    renderDashboard();
    fireEvent.click(screen.getByRole('button', {name: 'Kích hoạt mới'}));
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-service-scope', 'pro');
    expect(screen.getByTestId('wizard-catalog')).toHaveAttribute('data-include-locket-keys', 'false');
  });

  it('keeps a clearly labeled support button visible on the dashboard', () => {
    renderDashboard();

    expect(screen.getByRole('button', { name: 'Mở tinh linh hướng dẫn' })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('button', {name: 'Mở tinh linh hướng dẫn'})).toBeInTheDocument();
  });

  it('opens the three configured support channels from the dashboard', () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('button', { name: 'Mở tinh linh hướng dẫn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liên hệ hỗ trợ' }));
    const dialog = screen.getByRole('dialog', { name: 'Hỗ trợ trực tiếp' });
    const channels = [
      ['Facebook', 'https://www.facebook.com/huygoodboizdev/'],
      ['Zalo', 'https://zalo.me/0763076124'],
      ['Telegram', 'https://t.me/huydev204'],
    ];

    channels.forEach(([name, href]) => {
      const link = within(dialog).getByRole('link', { name: new RegExp(name) });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  it('closes the support panel with Escape', () => {
    renderDashboard();

    fireEvent.click(screen.getByRole('button', { name: 'Mở tinh linh hướng dẫn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liên hệ hỗ trợ' }));
    expect(screen.getByRole('dialog', { name: 'Hỗ trợ trực tiếp' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Hỗ trợ trực tiếp' })).not.toBeInTheDocument();
  });
});
