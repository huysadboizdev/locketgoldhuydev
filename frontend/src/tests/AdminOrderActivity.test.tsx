import React from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AdminOrderActivity} from '../features/orderActivity/AdminOrderActivity';
import {getAdminActivityConfig, previewActivityNotifications, updateAdminActivityConfig} from '../features/orderActivity/api';
import {refreshAdminScreen} from '../hooks/useAdminRefresh';
import {ApiError} from '../api/client';
import {activityConfig, activityFeed} from './orderActivityTestSupport';

vi.mock('../features/orderActivity/api', () => ({getAdminActivityConfig: vi.fn(), previewActivityNotifications: vi.fn(), updateAdminActivityConfig: vi.fn()}));
const renderAdmin = () => render(<MemoryRouter><AdminOrderActivity/></MemoryRouter>);
beforeEach(() => {
  vi.mocked(getAdminActivityConfig).mockResolvedValue({success: true, config: activityConfig({enabled: false})});
  vi.mocked(previewActivityNotifications).mockResolvedValue(activityFeed());
  vi.mocked(updateAdminActivityConfig).mockResolvedValue({success: true, config: activityConfig({revision: 2})});
});
afterEach(() => {cleanup(); vi.clearAllMocks();});

it('edits presets, previews one real historical order and saves the current revision', async () => {
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  fireEvent.click(screen.getByRole('button', {name: 'Liên tục'}));
  expect(screen.getByLabelText('Nghỉ tối thiểu (giây)')).toHaveValue(2);
  expect(screen.getByLabelText('Nghỉ tối đa (giây)')).toHaveValue(5);
  fireEvent.click(screen.getByRole('button', {name: 'Xem thử'}));
  expect(await screen.findByText('Đơn ngày 08/12/2026')).toBeInTheDocument();
  expect(updateAdminActivityConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Bật thông báo'));
  fireEvent.click(screen.getByRole('button', {name: 'Lưu cấu hình'}));
  await screen.findByText('Đã lưu cấu hình thông báo.');
  expect(updateAdminActivityConfig).toHaveBeenCalledWith(expect.objectContaining({enabled: true, revision: 1, delay_min_seconds: 2, delay_max_seconds: 5}));
});
it('rejects inverted delay bounds before preview or save', async () => {
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  fireEvent.change(screen.getByLabelText('Nghỉ tối thiểu (giây)'), {target: {value: '50'}});
  fireEvent.click(screen.getByRole('button', {name: 'Xem thử'}));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(previewActivityNotifications).not.toHaveBeenCalled();
});
it('keeps a dirty draft when header refresh retrieves a newer revision', async () => {
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  fireEvent.change(screen.getByLabelText('Nghỉ tối thiểu (giây)'), {target: {value: '25'}});
  vi.mocked(getAdminActivityConfig).mockResolvedValue({success: true, config: activityConfig({revision: 2, delay_min_seconds: 30})});
  await act(() => refreshAdminScreen());
  expect(screen.getByLabelText('Nghỉ tối thiểu (giây)')).toHaveValue(25);
});
it('preserves the draft after a revision conflict and permits explicitly loading the saved config', async () => {
  vi.mocked(updateAdminActivityConfig).mockRejectedValueOnce(new ApiError('Cấu hình đã thay đổi.', 409));
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  fireEvent.change(screen.getByLabelText('Nghỉ tối thiểu (giây)'), {target: {value: '25'}});
  fireEvent.click(screen.getByRole('button', {name: 'Lưu cấu hình'}));
  await screen.findByRole('alert'); expect(screen.getByLabelText('Nghỉ tối thiểu (giây)')).toHaveValue(25);
  vi.mocked(getAdminActivityConfig).mockResolvedValue({success: true, config: activityConfig({revision: 2, delay_min_seconds: 30})});
  fireEvent.click(screen.getByRole('button', {name: 'Tải cấu hình đã lưu'}));
  expect(await screen.findByDisplayValue('30')).toBeInTheDocument();
});
it('reports an empty real-order pool without fabricating a preview', async () => {
  vi.mocked(previewActivityNotifications).mockResolvedValue(activityFeed(activityConfig(), []));
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  fireEvent.click(screen.getByRole('button', {name: 'Xem thử'}));
  expect(await screen.findByText('Chưa có đơn hoàn tất phù hợp để xem thử.')).toBeInTheDocument();
});
it('prevents duplicate saves while a request is still running', async () => {
  let complete!: (value: any) => void;
  vi.mocked(updateAdminActivityConfig).mockImplementationOnce(() => new Promise(resolve => {complete = resolve;}));
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  const save = screen.getByRole('button', {name: 'Lưu cấu hình'});
  fireEvent.click(save); fireEvent.click(save);
  expect(updateAdminActivityConfig).toHaveBeenCalledTimes(1);
  await act(async () => complete({success: true, config: activityConfig({revision: 2})}));
  expect(await screen.findByText('Đã lưu cấu hình thông báo.')).toBeInTheDocument();
});
it('ignores an older header refresh after a newer refresh has completed', async () => {
  renderAdmin(); await screen.findByLabelText('Bật thông báo');
  let complete!: (value: any) => void;
  vi.mocked(getAdminActivityConfig).mockImplementationOnce(() => new Promise(resolve => {complete = resolve;}));
  let oldRefresh!: Promise<void>;
  act(() => {oldRefresh = refreshAdminScreen();});
  await act(async () => {});
  vi.mocked(getAdminActivityConfig).mockResolvedValueOnce({success: true, config: activityConfig({revision: 3, delay_min_seconds: 35})});
  await act(() => refreshAdminScreen());
  expect(screen.getByLabelText('Nghỉ tối thiểu (giây)')).toHaveValue(35);
  await act(async () => {complete({success: true, config: activityConfig({revision: 2, delay_min_seconds: 25})}); await oldRefresh;});
  expect(screen.getByLabelText('Nghỉ tối thiểu (giây)')).toHaveValue(35);
});
