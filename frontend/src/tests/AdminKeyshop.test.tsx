import React from 'react';
import {cleanup, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {AdminNetflix} from '../pages/admin/AdminNetflix';
import * as api from '../api/netflix';

vi.mock('../api/netflix');
afterEach(() => {cleanup(); vi.resetAllMocks();});

it('identifies imported Locket products and historical Netflix products separately', async () => {
  const base = {display_name: 'Historical plan', plan_code: '1m', months: 1, retail_price_vnd: 10000,
    is_enabled: 1, provider_price_vnd: 5000, provider_stock: 10, provider_available: 1};
  vi.mocked(api.fetchAdminNetflix).mockResolvedValue({success: true,
    status: {enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false, pause_reason: null}, jobs: {},
    products: [base, {...base, display_name: 'Gold plan', plan_code: 'locket-7d', product_type: 'locket', duration_days: 7, months: 0}]});
  vi.mocked(api.fetchAdminNetflixOrders).mockResolvedValue({success: true, items: [], total: 0, limit: 30, offset: 0});
  render(<AdminNetflix />);
  const locket = (await screen.findByRole('heading', {name: 'Gold plan'})).closest('article')!;
  expect(within(locket).getByText('Locket Gold key · 7 ngày')).toBeInTheDocument();
  const netflix = screen.getByRole('heading', {name: 'Historical plan'}).closest('article')!;
  expect(within(netflix).getByText('Netflix · 1 tháng')).toBeInTheDocument();
  expect(screen.getByRole('heading', {name: 'Cửa hàng key Netflix & Locket'})).toBeInTheDocument();
});
