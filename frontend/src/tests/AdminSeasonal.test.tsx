import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminSeasonal } from '../features/seasonal/AdminSeasonal';
import { getAdminSeasonal, updateAdminSeasonal } from '../api/adminEndpoints';
import { SEASON_IDS, type SeasonalSettings } from '../features/seasonal/types';

vi.mock('../api/adminEndpoints', () => ({ getAdminSeasonal: vi.fn(), updateAdminSeasonal: vi.fn() }));
vi.mock('../features/seasonal/SeasonalPreview', () => ({
  SeasonalPreview: ({ season, dark, mobile, greeting }: any) => <div data-testid="season-preview">{season}:{dark ? 'dark' : 'light'}:{mobile ? 'mobile' : 'desktop'}:{greeting}</div>,
}));

function settings(): SeasonalSettings {
  return {
    mode: 'auto', manual_theme: 'christmas', override_until: null, effects: 'subtle',
    active_theme: 'christmas', active_until: '2026-12-27T00:00:00+07:00',
    next_transition_at: '2026-12-27T00:00:00+07:00', server_now: '2026-12-08T14:00:00+07:00', timezone: 'Asia/Ho_Chi_Minh',
    upcoming: { id: 'tet', start_at: '2027-01-23T00:00:00+07:00', end_at: '2027-02-13T00:00:00+07:00' },
    events: SEASON_IDS.map((id, index) => ({
      id, enabled: true, days_before: 7, days_after: 1, priority: 100 - index, greeting: `Greeting ${id}`,
      anchor_at: '2026-10-20T00:00:00+07:00', start_at: '2026-10-13T00:00:00+07:00', end_at: '2026-10-22T00:00:00+07:00',
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAdminSeasonal).mockResolvedValue({ success: true, seasonal: settings() });
  vi.mocked(updateAdminSeasonal).mockImplementation(async payload => ({ success: true, seasonal: { ...settings(), ...payload } }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps seven theme previews local while switching device and color mode', async () => {
  render(<AdminSeasonal />);
  fireEvent.click(await screen.findByRole('button', { name: 'Xem trước Tết Nguyên Đán' }));
  fireEvent.click(screen.getByRole('button', { name: 'Điện thoại' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tối' }));
  expect(screen.getByTestId('season-preview')).toHaveTextContent('tet:dark:mobile');
  expect(screen.getAllByRole('button', { name: /^Xem trước / })).toHaveLength(7);
  expect(updateAdminSeasonal).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Chế độ hoạt động')).toHaveValue('auto');
});

it('saves changed configuration while preserving the other six events and fields', async () => {
  render(<AdminSeasonal />);
  const greeting = await screen.findByLabelText('Lời chúc Giáng Sinh');
  fireEvent.change(greeting, { target: { value: 'An lành và ấm áp' } });
  fireEvent.change(screen.getByLabelText('Số ngày trước Giáng Sinh'), { target: { value: '24' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và áp dụng' }));
  await waitFor(() => expect(updateAdminSeasonal).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(updateAdminSeasonal).mock.calls[0][0];
  expect(payload).toEqual({
    mode: 'auto', manual_theme: 'christmas', override_until: null, effects: 'subtle',
    events: settings().events.map(({ anchor_at, start_at, end_at, ...event }) => event.id === 'christmas' ? { ...event, greeting: 'An lành và ấm áp', days_before: 24 } : event),
  });
  expect(await screen.findByText(/Đã lưu lúc/)).toBeInTheDocument();
});

it('interprets manual expiry in Vietnam time regardless of the device timezone', async () => {
  render(<AdminSeasonal />);
  fireEvent.change(await screen.findByLabelText('Chế độ hoạt động'), { target: { value: 'manual' } });
  fireEvent.change(screen.getByLabelText('Bộ giao diện thủ công'), { target: { value: 'tet' } });
  fireEvent.change(screen.getByLabelText('Hết hiệu lực (giờ Việt Nam)'), { target: { value: '2027-02-08T23:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và áp dụng' }));
  await waitFor(() => expect(updateAdminSeasonal).toHaveBeenCalledWith(expect.objectContaining({ mode: 'manual', manual_theme: 'tet', override_until: '2027-02-08T23:30:00+07:00' })));
});

it('retries a failed load without exposing an editable incomplete form', async () => {
  vi.mocked(getAdminSeasonal).mockRejectedValueOnce(new Error('Mất kết nối'));
  render(<AdminSeasonal />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Mất kết nối');
  expect(screen.queryByRole('button', { name: 'Lưu và áp dụng' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByLabelText('Chế độ hoạt động')).toBeInTheDocument();
  expect(getAdminSeasonal).toHaveBeenCalledTimes(2);
});

it('shows current/upcoming schedules and warns about overlapping enabled events', async () => {
  render(<AdminSeasonal />);
  const current = await screen.findByRole('region', { name: 'Lịch đang áp dụng' });
  expect(within(current).getByText('Giáng Sinh')).toBeInTheDocument();
  expect(within(current).getByText(/Tết Nguyên Đán/)).toBeInTheDocument();
  expect(screen.getByText(/Chồng lịch:/)).toBeInTheDocument();
  expect(screen.getByText(/Kết thúc là mốc không bao gồm/)).toBeInTheDocument();
});

it('retains edits after a save failure and lets the admin reset to the last saved values', async () => {
  vi.mocked(updateAdminSeasonal).mockRejectedValueOnce(new Error('Không thể lưu'));
  render(<AdminSeasonal />);
  const greeting = await screen.findByLabelText('Lời chúc Giáng Sinh');
  fireEvent.change(greeting, { target: { value: 'Draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và áp dụng' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Không thể lưu');
  expect(greeting).toHaveValue('Draft');
  fireEvent.click(screen.getByRole('button', { name: 'Khôi phục bản đã lưu' }));
  expect(greeting).toHaveValue('Greeting christmas');
  expect(updateAdminSeasonal).toHaveBeenCalledTimes(1);
});

it('keeps an empty numeric draft editable and rejects out-of-range scheduling values', async () => {
  render(<AdminSeasonal />);
  const days = await screen.findByLabelText('Số ngày trước Giáng Sinh');
  fireEvent.change(days, { target: { value: '' } });
  expect(days).toHaveValue(null);
  fireEvent.change(days, { target: { value: '61' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Lưu và áp dụng' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Số ngày phải từ 0–60');
  expect(updateAdminSeasonal).not.toHaveBeenCalled();
});

it('extends a recently expired annual occurrence and detects its overlap with the same year', async () => {
  const value = settings();
  value.server_now = '2026-10-22T00:00:00+07:00';
  value.events = value.events.map(event => {
    const halloween = event.id === 'halloween';
    const occurrences = [2026, 2027].map(year => ({
      anchor_at: `${year}-10-${halloween ? '31' : '20'}T00:00:00+07:00`,
      start_at: `${year}-10-${halloween ? '22' : '20'}T00:00:00+07:00`,
      end_at: halloween ? `${year}-11-01T00:00:00+07:00` : `${year}-10-22T00:00:00+07:00`,
    }));
    return { ...event, enabled: ['vietnam_women', 'halloween'].includes(event.id), days_before: halloween ? 9 : 0, days_after: halloween ? 0 : 1,
      ...occurrences[halloween ? 0 : 1], occurrences };
  });
  vi.mocked(getAdminSeasonal).mockResolvedValue({ success: true, seasonal: value });
  render(<AdminSeasonal />);
  const days = await screen.findByLabelText('Số ngày sau Ngày Phụ nữ Việt Nam');
  expect(screen.queryByText(/Chồng lịch:/)).not.toBeInTheDocument();
  fireEvent.change(days, { target: { value: '3' } });
  const eventGroup = screen.getByRole('group', { name: 'Ngày Phụ nữ Việt Nam' });
  expect(within(eventGroup).getByText(/24\/10\/26/)).toBeInTheDocument();
  expect(screen.getByText(/Chồng lịch:/)).toBeInTheDocument();
});

it('refreshes at server-relative override expiry, polls and resumes without losing unsaved edits', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2040-01-01T00:00:00Z'));
  const manual = { ...settings(), mode: 'manual' as const, override_until: '2026-12-08T14:00:02+07:00', next_transition_at: '2026-12-08T14:00:02+07:00' };
  const expired = { ...manual, active_theme: null, active_until: null, next_transition_at: null, server_now: '2026-12-08T14:00:02+07:00' };
  vi.mocked(getAdminSeasonal).mockResolvedValueOnce({ success: true, seasonal: manual }).mockResolvedValue({ success: true, seasonal: expired });
  await act(async () => { render(<AdminSeasonal />); });
  fireEvent.change(screen.getByLabelText('Lời chúc Giáng Sinh'), { target: { value: 'Unsaved at expiry' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(2);
  expect(within(screen.getByRole('region', { name: 'Lịch đang áp dụng' })).getByText('Giao diện cơ bản')).toBeInTheDocument();
  expect(screen.getByLabelText('Lời chúc Giáng Sinh')).toHaveValue('Unsaved at expiry');
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(3);
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(4);
  expect(screen.getByLabelText('Lời chúc Giáng Sinh')).toHaveValue('Unsaved at expiry');
});

it('ignores an older refresh that resolves after a save and does not refresh during save', async () => {
  let finishRefresh!: (value: Awaited<ReturnType<typeof getAdminSeasonal>>) => void;
  let finishSave!: (value: Awaited<ReturnType<typeof updateAdminSeasonal>>) => void;
  vi.mocked(getAdminSeasonal).mockResolvedValueOnce({ success: true, seasonal: settings() })
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve; }));
  vi.mocked(updateAdminSeasonal).mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));
  render(<AdminSeasonal />);
  const greeting = await screen.findByLabelText('Lời chúc Giáng Sinh');
  fireEvent.change(greeting, { target: { value: 'Saved draft' } });
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và áp dụng' }));
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(getAdminSeasonal).toHaveBeenCalledTimes(2);
  const updated = { ...settings(), ...vi.mocked(updateAdminSeasonal).mock.calls[0][0], active_theme: 'tet' as const, upcoming: null };
  await act(async () => { finishSave({ success: true, seasonal: updated }); });
  await act(async () => { finishRefresh({ success: true, seasonal: settings() }); });
  expect(greeting).toHaveValue('Saved draft');
  expect(within(screen.getByRole('region', { name: 'Lịch đang áp dụng' })).getByText('Tết Nguyên Đán')).toBeInTheDocument();
});
