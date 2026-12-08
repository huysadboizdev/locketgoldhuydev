import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlanCatalog } from '../pages/dashboard/PlanCatalog';
import { OverlayProvider } from '../context/OverlayContext';
import type { PlanItem } from '../types/api';
const base = { price_vnd: 30000, price_coin: 30, duration_days: 180, supported_platforms: 'all', features: [] };
const renderCatalog = (plans: PlanItem[]) => render(<OverlayProvider><PlanCatalog plans={plans} isLoading={false} onSelectPlan={vi.fn()} /></OverlayProvider>);
describe('Pro catalog and retired sales', () => {
  it('filters ordinary Locket plans inside the catalog', () => {
    renderCatalog([{...base, id: 1, name: 'Ordinary Locket', activation_provider: 'legacy_locket'},
      {...base, id: 4, name: 'Admin Pro plan', activation_provider: 'manual_locket_pro'}] as PlanItem[]);
    fireEvent.click(screen.getByRole('button', {name: 'Locket Gold'}));
    expect(screen.getByRole('button', {name: 'Locket Gold'})).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Ordinary Locket')).toBeInTheDocument();
    expect(screen.queryByText('Admin Pro plan')).not.toBeInTheDocument();
  });
  it('shows the Pro module even when there are no plans', () => {
    renderCatalog([]);
    fireEvent.click(screen.getByRole('button', { name: 'Locket Gold Pro 4 in 1' }));
    expect(screen.getByText('Chưa có gói dịch vụ trong danh mục này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Spotify Premium' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Photobooth/ })).not.toBeInTheDocument();
  });
  it('hides retired plans and shows only admin supplied Pro benefits', () => {
    renderCatalog([
      { ...base, id: 1, name: 'Ordinary Locket', activation_provider: 'legacy_locket' },
      { ...base, id: 2, name: 'Old Photobooth', activation_provider: 'manual_locket' },
      { ...base, id: 3, name: 'Standalone Spotify', service_type: 'spotify' },
      { ...base, id: 4, name: 'Admin Pro plan', activation_provider: 'manual_locket_pro' },
    ] as PlanItem[]);
    expect(screen.queryByText('Old Photobooth')).not.toBeInTheDocument();
    expect(screen.queryByText('Standalone Spotify')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Locket Gold Pro 4 in 1' }));
    expect(screen.getByText('Admin Pro plan')).toBeInTheDocument();
    expect(screen.queryByText('Ordinary Locket')).not.toBeInTheDocument();
    expect(screen.queryByText(/Đầy đủ đặc quyền/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết gói Admin Pro plan/ }));
    expect(screen.queryByText(/toàn bộ quyền lợi VIP/)).not.toBeInTheDocument();
    expect(screen.queryByText(/gửi DNS/)).not.toBeInTheDocument();
  });
  it('keeps an operator supplied long Pro duration finite', () => {
    renderCatalog([{ ...base, id: 4, name: 'Long Pro plan', duration_days: 4000,
      activation_provider: 'manual_locket_pro' }] as PlanItem[]);
    expect(screen.getByText('4.000 ngày')).toBeInTheDocument();
    expect(screen.queryByText('Vĩnh viễn')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết gói Long Pro plan/ }));
    expect(screen.getAllByText('4.000 ngày')).toHaveLength(2);
    expect(screen.queryByText('Vĩnh viễn')).not.toBeInTheDocument();
  });
});
