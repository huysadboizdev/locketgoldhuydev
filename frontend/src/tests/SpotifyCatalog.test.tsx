import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlanCatalog } from '../pages/dashboard/PlanCatalog';
import type { PlanItem } from '../types/api';

describe('Spotify catalog isolation', () => {
  it('keeps the manual Locket module separate from ordinary Locket and standalone Spotify', () => {
    const base = { price_vnd: 30000, price_coin: 30, duration_days: 180, supported_platforms: 'all', features: [] };
    const plans = [
      { ...base, id: 1, name: 'Ordinary Locket', service_type: 'locket', activation_provider: 'legacy_locket' },
      { ...base, id: 2, name: 'Photobooth Pro', service_type: 'locket', activation_provider: 'manual_locket' },
      { ...base, id: 3, name: 'Standalone Spotify', service_type: 'spotify' },
    ] as PlanItem[];
    render(<PlanCatalog plans={plans} isLoading={false} onSelectPlan={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Locket Gold - Photobooth & Spotify Premium' }));
    expect(screen.getByText('Photobooth Pro')).toBeInTheDocument();
    expect(screen.queryByText('Ordinary Locket')).not.toBeInTheDocument();
    expect(screen.queryByText('Standalone Spotify')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Locket Gold', exact: true }));
    expect(screen.queryByText('Photobooth Pro')).not.toBeInTheDocument();
  });
  it('uses Spotify description, explicit month duration and no Locket device badge', () => {
    const plan = { id: 77, name: 'Spotify Premium 6 tháng', slug: 'spotify-six', service_type: 'spotify',
      price_vnd: 60000, price_coin: 60, duration_days: 180, duration_value: 6, duration_unit: 'month',
      supported_platforms: 'ios', features: [], ios_fulfillment_mode: 'manual_contact', android_fulfillment_mode: 'disabled' } as PlanItem;
    render(<PlanCatalog plans={[plan]} isLoading={false} onSelectPlan={vi.fn()} />);
    expect(screen.queryByText(/Gói Locket Gold chính hãng/)).not.toBeInTheDocument();
    expect(screen.queryByText('Chỉ iOS')).not.toBeInTheDocument();
    expect(screen.getByText('6 tháng')).toBeInTheDocument();
    expect(screen.getByText(/Nâng cấp Spotify Premium, không cần mật khẩu/)).toBeInTheDocument();
  });
});
