import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPlans } from '../pages/admin/AdminPlans';
import { OverlayProvider } from '../context/OverlayContext';
import {
  createAdminPlan,
  deleteAdminPlan,
  fetchAdminPlans,
  toggleAdminPlan,
  updateAdminPlan,
} from '../api/adminEndpoints';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminPlans: vi.fn(),
  createAdminPlan: vi.fn(),
  updateAdminPlan: vi.fn(),
  toggleAdminPlan: vi.fn(),
  deleteAdminPlan: vi.fn(),
  fetchAdminProviderStatus: vi.fn().mockResolvedValue({
    success: true,
    provider: { allowed_categories: ['yearly'] },
  }),
}));

const mockedFetchAdminPlans = vi.mocked(fetchAdminPlans);
const mockedCreateAdminPlan = vi.mocked(createAdminPlan);
const mockedUpdateAdminPlan = vi.mocked(updateAdminPlan);
const mockedToggleAdminPlan = vi.mocked(toggleAdminPlan);
const mockedDeleteAdminPlan = vi.mocked(deleteAdminPlan);

const renderPlans = () => render(
  <OverlayProvider>
    <AdminPlans />
  </OverlayProvider>,
);

const openCreatePlan = async () => {
  renderPlans();
  fireEvent.click(await screen.findByRole('button', { name: /Thêm Gói Mới/i }));
  return screen.getByRole('dialog', { name: 'Tạo Gói Dịch Vụ Mới' });
};

describe('AdminPlans create modal', () => {
  it('offers Pro directly as a service and saves it with automatic payment and manual fulfillment', async () => {
    mockedCreateAdminPlan.mockResolvedValue({success: true} as any);
    await openCreatePlan();
    const service = screen.getByLabelText('Dịch vụ');
    const proOption = service.querySelector('option[value="manual_locket_pro"]');
    expect(proOption).not.toBeNull();
    expect(proOption).toHaveTextContent('Locket Gold Pro 4 in 1');
    fireEvent.change(service, {target: {value: 'manual_locket_pro'}});
    expect(service).toHaveValue('manual_locket_pro');
    expect(screen.getByLabelText('Nguồn kích hoạt (Provider)')).toHaveValue('manual_locket_pro');
    expect(screen.getByLabelText('Nguồn kích hoạt (Provider)')).toBeDisabled();
    expect(screen.getByLabelText('Luồng xử lý iOS')).toHaveValue('manual_contact');
    expect(screen.getByLabelText('Luồng xử lý Android')).toHaveValue('manual_contact');
    expect(screen.getByLabelText('Tên gói *')).toHaveValue('');
    expect(screen.getByLabelText('Thời hạn (ngày) *')).toHaveValue(null);
    expect(screen.getByLabelText(/Giá VND/)).toHaveValue('');
    expect(screen.getByLabelText(/Danh sách tính năng/)).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Tên gói *'), {target: {value: 'Operator supplied plan'}});
    fireEvent.change(screen.getByLabelText('Mã Slug *'), {target: {value: 'operator-supplied-plan'}});
    fireEvent.change(screen.getByLabelText('Thời hạn (ngày) *'), {target: {value: '17'}});
    fireEvent.change(screen.getByLabelText(/Giá VND/), {target: {value: '41000'}});
    fireEvent.submit(screen.getByRole('button', {name: 'Tạo Gói Mới'}).closest('form')!);
    await waitFor(() => expect(mockedCreateAdminPlan).toHaveBeenCalledWith(expect.objectContaining({
      service_type: 'locket', activation_provider: 'manual_locket_pro',
      name: 'Operator supplied plan', duration_days: 17, price_vnd: 41000,
      ios_fulfillment_mode: 'manual_contact', android_fulfillment_mode: 'manual_contact',
    })));
  });

  it('returns to ordinary Locket when switching away from the Pro service', async () => {
    await openCreatePlan();
    fireEvent.change(screen.getByLabelText('Dịch vụ'), {target: {value: 'manual_locket_pro'}});
    expect(screen.getByLabelText('Nguồn kích hoạt (Provider)')).toHaveValue('manual_locket_pro');
    fireEvent.change(screen.getByLabelText('Dịch vụ'), {target: {value: 'locket'}});
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('locket');
    expect(screen.getByLabelText('Nguồn kích hoạt (Provider)')).toHaveValue('legacy_locket');
    expect(screen.getByLabelText('Nguồn kích hoạt (Provider)')).not.toBeDisabled();
    expect(screen.getByLabelText('Luồng xử lý Android')).toHaveValue('apk_download');
  });

  it.each(['manual_locket', 'spotify'])('keeps retired %s plans readable without editable sales controls', async (retired) => {
    mockedFetchAdminPlans.mockResolvedValue({ success: true, plans: [{
      id: 90, name: 'Historical plan', slug: 'old-plan', price_vnd: 30000, price_coin: 30,
      duration_days: 30, supported_platforms: 'all', is_active: false, features: [],
      service_type: retired === 'spotify' ? 'spotify' : 'locket',
      activation_provider: retired === 'spotify' ? 'legacy_locket' : 'manual_locket',
    }] } as any);
    renderPlans();
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
    expect(screen.getByLabelText('Tên gói *')).toHaveValue('Historical plan');
    expect(screen.getByLabelText('Tên gói *')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lưu Thay Đổi' })).toBeDisabled();
    expect(screen.getByRole('option', { name: /đã ngừng bán/ })).toBeDisabled();
  });
  it('creates a Pro module plan with both platform modes fixed to admin processing', async () => {
    mockedFetchAdminPlans.mockResolvedValue({ success: true, plans: [] });
    await openCreatePlan();
    fireEvent.change(screen.getByLabelText('Nguồn kích hoạt (Provider)'), { target: { value: 'manual_locket_pro' } });
    expect(screen.getByLabelText('Luồng xử lý iOS')).toHaveValue('manual_contact');
    expect(screen.getByLabelText('Luồng xử lý Android')).toHaveValue('manual_contact');
    expect(screen.getByLabelText('Luồng xử lý iOS')).toBeDisabled();
    expect(screen.getByText(/Admin sẽ gửi cho bạn một link DNS qua Zalo\/Facebook/)).toBeInTheDocument();
  });
  it('starts Pro commercial fields blank and saves only admin supplied details', async () => {
    await openCreatePlan();
    fireEvent.change(screen.getByLabelText('Nguồn kích hoạt (Provider)'), { target: { value: 'manual_locket_pro' } });
    expect(screen.queryByRole('option', { name: /Photobooth/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Spotify Premium' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tên gói *')).toHaveValue('');
    expect(screen.getByLabelText('Thời hạn (ngày) *')).toHaveValue(null);
    expect(screen.getByLabelText(/Giá VND/)).toHaveValue('');
    expect(screen.getByLabelText(/Danh sách tính năng/)).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Tên gói *'), { target: { value: 'My plan' } });
    fireEvent.change(screen.getByLabelText('Mã Slug *'), { target: { value: 'my-plan' } });
    const form = screen.getByRole('button', { name: 'Tạo Gói Mới' }).closest('form')!;
    fireEvent.submit(form);
    expect(mockedCreateAdminPlan).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Thời hạn (ngày) *'), { target: { value: '23' } });
    fireEvent.change(screen.getByLabelText(/Giá VND/), { target: { value: '37000' } });
    fireEvent.submit(form);
    await waitFor(() => expect(mockedCreateAdminPlan).toHaveBeenCalledWith(expect.objectContaining({
      activation_provider: 'manual_locket_pro', service_type: 'locket', name: 'My plan',
      duration_days: 23, price_vnd: 37000, features: [], short_description: '',
      ios_fulfillment_mode: 'manual_contact', android_fulfillment_mode: 'manual_contact',
    })));
  });
  beforeEach(() => {
    document.documentElement.classList.remove('dark', 'light');
    document.documentElement.classList.add('light');
    mockedFetchAdminPlans.mockResolvedValue({ success: true, plans: [] });
    mockedCreateAdminPlan.mockReset();
    mockedUpdateAdminPlan.mockReset();
    mockedToggleAdminPlan.mockReset();
    mockedDeleteAdminPlan.mockReset();
  });

  it('keeps admin styling inside the portal without forcing dark mode', async () => {
    const dialog = await openCreatePlan();

    expect(dialog.closest('.admin-shell')).not.toBeNull();
    expect(dialog.closest('.dark')).toBeNull();
  });

  it('associates every visible field label with its control', async () => {
    await openCreatePlan();

    expect(screen.getByLabelText('Tên gói *')).toBeInTheDocument();
    expect(screen.getByLabelText('Mã Slug *')).toBeInTheDocument();
    expect(screen.getByLabelText('Thời hạn (ngày) *')).toBeInTheDocument();
    expect(screen.getByLabelText(/Giá VND/)).toBeInTheDocument();
    expect(screen.getByLabelText('Giá Coin *')).toBeInTheDocument();
    expect(screen.getByLabelText('Nền tảng hỗ trợ')).toBeInTheDocument();
    expect(screen.getByLabelText(/Danh sách tính năng/)).toBeInTheDocument();
  });

  it('focuses the plan name instead of the close button when opened', async () => {
    await openCreatePlan();

    await waitFor(() => expect(screen.getByLabelText('Tên gói *')).toHaveFocus());
  });

  it('derives the read-only Coin price from the VND price', async () => {
    await openCreatePlan();

    const vndInput = screen.getByLabelText(/Giá VND/);
    const coinInput = screen.getByLabelText('Giá Coin *');
    expect(coinInput).toHaveAttribute('readonly');
    expect(coinInput).toHaveClass('focus-visible:ring-2');
    expect(coinInput).toHaveValue('');

    fireEvent.change(vndInput, { target: { value: '120.000' } });

    await waitFor(() => expect(coinInput).toHaveValue('120'));
  });

  it('announces validation errors to assistive technology', async () => {
    await openCreatePlan();

    const form = screen.getByRole('button', { name: 'Tạo Gói Mới' }).closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    expect(screen.getByRole('alert')).toHaveTextContent('Vui lòng nhập tên gói.');
  });
});
