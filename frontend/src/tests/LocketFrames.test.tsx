import React from 'react';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {LocketFrames} from '../features/locketFrames/LocketFrames';
import {apiClient, ApiError} from '../api/client';

vi.mock('../api/client', async importOriginal => ({...await importOriginal<typeof import('../api/client')>(), apiClient: vi.fn()}));
vi.mock('../hooks/useLiveRefresh', () => ({useLiveRefresh: vi.fn()}));
vi.mock('../components/common/ModalPortal', () => ({ModalPortal: ({isOpen, children}: {isOpen: boolean; children: React.ReactNode}) => isOpen ? <div role="dialog">{children}</div> : null}));
const frames = [{id: 1, source_key: 'one', name: 'Pink heart', category: 'Love', image_url: '/one.png'}, {id: 2, source_key: 'two', name: 'Blue sky', category: 'Sky', image_url: '/two.png'}];
const result = {id: 1, request_code: 'FRAME-000001', locket_username: 'alice', frame_id: 1, frame_name_snapshot: 'Pink heart', status: 'pending', image_url: '/one.png', created_at: 1};
const api = vi.mocked(apiClient);
beforeEach(() => {
  vi.clearAllMocks();
  api.mockImplementation(async url => url === '/api/frames' ? {success: true, items: frames, categories: ['Love', 'Sky']} : {success: true, items: [], pagination: {total: 0, limit: 10, offset: 0, has_more: false}} as never);
});
describe('Locket frame requests', () => {
  it('previews and reviews before creating a request', async () => {
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    expect(api.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
    expect(screen.getByText('Admin sẽ xử lý thủ công.')).toBeInTheDocument();
    api.mockResolvedValueOnce({success: true, request: result, idempotent: false});
    fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}));
    expect(await screen.findByText(/Đã gửi yêu cầu FRAME-000001/)).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/api/frame-requests', expect.objectContaining({method: 'POST', body: expect.stringContaining('alice')}));
  });
  it('keeps the reviewed payload and key after an uncertain failure', async () => {
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    api.mockRejectedValueOnce(new ApiError('Mất kết nối', 0));
    fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}));
    await screen.findByRole('button', {name: 'Thử gửi lại yêu cầu này'});
    expect(screen.queryByLabelText('Username hoặc link Locket')).not.toBeInTheDocument();
    const first = api.mock.calls.find(([, options]) => options?.method === 'POST');
    api.mockResolvedValueOnce({success: true, request: result, idempotent: true});
    fireEvent.click(screen.getByRole('button', {name: 'Thử gửi lại yêu cầu này'}));
    await screen.findByText(/Đã gửi yêu cầu FRAME-000001/);
    const posts = api.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[1][1]?.body).toBe(first?.[1]?.body);
  });
  it('filters the compact catalog and shows empty history', async () => {
    render(<LocketFrames/>);
    await screen.findByRole('button', {name: 'Xem khung Pink heart'});
    fireEvent.change(screen.getByLabelText('Danh mục khung'), {target: {value: 'Sky'}});
    expect(screen.queryByRole('button', {name: 'Xem khung Pink heart'})).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Xem khung Blue sky'})).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Bạn chưa gửi yêu cầu khung nào.')).toBeInTheDocument());
  });
  it('locks catalog selection until an uncertain request is resolved', async () => {
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    api.mockRejectedValueOnce(new ApiError('Timeout', 408));
    fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}));
    await screen.findByRole('button', {name: 'Thử gửi lại yêu cầu này'});
    expect(screen.getByRole('button', {name: 'Xem khung Blue sky'})).toBeDisabled();
  });
  it('sends only once while a confirmed request is in flight', async () => {
    let resolve!: (value: unknown) => void;
    const pending = new Promise(res => {resolve = res;});
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    api.mockImplementationOnce(() => pending);
    const send = screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'});
    fireEvent.click(send); fireEvent.click(send);
    expect(api.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
    await act(async () => resolve({success: true, request: result}));
    expect(await screen.findByText(/Đã gửi yêu cầu FRAME-000001/)).toBeInTheDocument();
  });
  it('loads the next page of the signed-in user history', async () => {
    api.mockImplementation(async url => {
      if (url === '/api/frames') return {success: true, items: [], categories: []};
      const next = url.includes('offset=10');
      return {success: true, items: [{...result, request_code: next ? 'FRAME-000011' : 'FRAME-000001'}], pagination: {total: 11, limit: 10, offset: next ? 10 : 0, has_more: !next}};
    });
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Trang sau'}));
    expect(await screen.findByText(/FRAME-000011/)).toBeInTheDocument();
    expect(screen.queryByText(/FRAME-000001/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Trang sau'})).toBeDisabled();
  });
  it('allows editing after a definitive rate-limit rejection', async () => {
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    api.mockRejectedValueOnce(new ApiError('Vui lòng thử lại sau', 429));
    fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}));
    await screen.findByText('Vui lòng thử lại sau');
    expect(screen.getByRole('button', {name: 'Sửa thông tin'})).toBeEnabled();
    fireEvent.click(screen.getByRole('button', {name: 'Sửa thông tin'}));
    expect(screen.getByLabelText('Username hoặc link Locket')).toHaveValue('alice');
  });
  it('shows a public rejection reason without displaying private admin notes', async () => {
    api.mockImplementation(async url => url === '/api/frames' ? {success: true, items: [], categories: []} : {success: true, items: [{...result, status: 'rejected', rejection_reason: 'Không tìm thấy username', admin_note: 'PRIVATE ADMIN NOTE'}], pagination: {total: 1, limit: 10, offset: 0, has_more: false}});
    render(<LocketFrames/>);
    expect(await screen.findByText(/Không tìm thấy username/)).toBeInTheDocument();
    expect(screen.queryByText(/PRIVATE ADMIN NOTE/)).not.toBeInTheDocument();
  });
  it('shows the current status returned by an idempotent replay', async () => {
    render(<LocketFrames/>);
    fireEvent.click(await screen.findByRole('button', {name: 'Xem khung Pink heart'}));
    fireEvent.change(screen.getByLabelText('Username hoặc link Locket'), {target: {value: 'alice'}});
    fireEvent.click(screen.getByRole('button', {name: 'Xem lại yêu cầu'}));
    api.mockResolvedValueOnce({success: true, request: {...result, status: 'completed'}, idempotent: true});
    fireEvent.click(screen.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}));
    expect(await screen.findByText('Hoàn thành · Admin sẽ xử lý thủ công.')).toBeInTheDocument();
  });
});
