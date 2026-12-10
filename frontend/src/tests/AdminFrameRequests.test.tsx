import React from 'react';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {AdminFrameRequests} from '../pages/admin/AdminFrameRequests';
import {apiClient} from '../api/client';
vi.mock('../api/client', () => ({apiClient: vi.fn()}));
vi.mock('../hooks/useLiveRefresh', () => ({useLiveRefresh: vi.fn()}));
vi.mock('../components/common/ModalPortal', () => ({ModalPortal: ({isOpen, children}: {isOpen: boolean; children: React.ReactNode}) => isOpen ? <div role="dialog">{children}</div> : null}));
const api = vi.mocked(apiClient);
const row = {id: 1, request_code: 'FRAME-000001', website_username: 'webuser', locket_username: 'alice', frame_id: 1, frame_name_snapshot: 'Pink heart', image_url: '/one.png', status: 'pending', notification_status: 'unclear', created_at: 1};
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/admin?tab=frame-requests&request_id=1');
  api.mockImplementation(async (_url, options) => options?.method === 'POST' ? {success: true, request: {...row, status: 'processing'}} : {success: true, items: [row], pagination: {total: 1, limit: 10, offset: 0, has_more: false}} as never);
});
it('opens linked request and transitions pending to processing', async () => {
  render(<AdminFrameRequests/>);
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Bắt đầu xử lý'}));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/admin/frame-requests/1/start', expect.objectContaining({method: 'POST'})));
});
it('requires explicit delivery review before retrying an unclear notification', async () => {
  render(<AdminFrameRequests/>);
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', {name: 'Gửi lại thông báo'}));
  expect(api.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  const send = screen.getByRole('button', {name: 'Xác nhận gửi lại'});
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Tôi đã kiểm tra Telegram/));
  fireEvent.click(send);
  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/admin/frame-requests/1/retry-notification', expect.objectContaining({body: JSON.stringify({confirm_unclear: true})})));
});
it('requires a meaningful note before rejecting and sends the reviewed note', async () => {
  render(<AdminFrameRequests/>);
  await screen.findByRole('dialog');
  await screen.findByRole('button', {name: 'Bắt đầu xử lý'});
  fireEvent.click(screen.getByRole('button', {name: 'Từ chối yêu cầu'}));
  expect(screen.getByRole('button', {name: 'Xác nhận từ chối'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Lý do từ chối (bắt buộc)'), {target: {value: 'Không tìm thấy tài khoản Locket'}});
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận từ chối'}));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/admin/frame-requests/1/reject', expect.objectContaining({body: JSON.stringify({note: 'Không tìm thấy tài khoản Locket'})})));
});
it('marks a processing request completed', async () => {
  api.mockImplementation(async (_url, options) => options?.method === 'POST' ? {success: true, request: {...row, status: 'completed'}} : {success: true, items: [{...row, status: 'processing'}], pagination: {total: 1, limit: 10, offset: 0, has_more: false}});
  render(<AdminFrameRequests/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Đánh dấu hoàn thành'}));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/admin/frame-requests/1/complete', expect.objectContaining({method: 'POST'})));
});
it('checks current server status before sending an action', async () => {
  render(<AdminFrameRequests/>);
  const start = await screen.findByRole('button', {name: 'Bắt đầu xử lý'});
  api.mockResolvedValueOnce({success: true, items: [{...row, status: 'completed'}], pagination: {total: 1, limit: 10, offset: 0, has_more: false}});
  fireEvent.click(start);
  expect(await screen.findByText(/Trạng thái yêu cầu đã thay đổi/)).toBeInTheDocument();
  expect(api.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  expect(screen.queryByRole('button', {name: 'Bắt đầu xử lý'})).not.toBeInTheDocument();
});
it('ignores an old search response after newer filter results', async () => {
  window.history.replaceState({}, '', '/admin?tab=frame-requests');
  let resolve!: (value: unknown) => void;
  const old = new Promise(res => {resolve = res;});
  api.mockImplementation(async url => {
    const q = new URL(url, 'https://example.test').searchParams.get('q');
    if (q === 'old') return old;
    return {success: true, items: [{...row, request_code: q === 'new' ? 'FRAME-000002' : row.request_code}], pagination: {total: 1, limit: 10, offset: 0, has_more: false}};
  });
  render(<AdminFrameRequests/>);
  await screen.findByRole('button', {name: 'FRAME-000001'});
  fireEvent.change(screen.getByLabelText('Tìm yêu cầu'), {target: {value: 'old'}});
  fireEvent.change(screen.getByLabelText('Tìm yêu cầu'), {target: {value: 'new'}});
  await screen.findByRole('button', {name: 'FRAME-000002'});
  await act(async () => resolve({success: true, items: [{...row, request_code: 'OLD-RESULT'}], pagination: {total: 99, limit: 10, offset: 0, has_more: true}}));
  expect(screen.queryByRole('button', {name: 'OLD-RESULT'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'FRAME-000002'})).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Trạng thái'), {target: {value: 'processing'}});
  await waitFor(() => expect(api).toHaveBeenCalledWith(expect.stringContaining('status=processing'), expect.anything()));
});
it('requires another delivery review after a retry fails with an unknown result', async () => {
  api.mockImplementation(async (_url, options) => {
    if (options?.method === 'POST') throw new Error('Mất kết nối khi gửi lại');
    return {success: true, items: [row], pagination: {total: 1, limit: 10, offset: 0, has_more: false}};
  });
  render(<AdminFrameRequests/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Gửi lại thông báo'}));
  fireEvent.click(screen.getByLabelText(/Tôi đã kiểm tra Telegram/));
  fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi lại'}));
  await screen.findByText('Mất kết nối khi gửi lại');
  expect(screen.getByLabelText(/Tôi đã kiểm tra Telegram/)).not.toBeChecked();
  expect(screen.getByRole('button', {name: 'Xác nhận gửi lại'})).toBeDisabled();
});
