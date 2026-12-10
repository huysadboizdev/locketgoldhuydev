import {apiClient} from '../../api/client';
import type {FrameRequest, FrameRequestList, FrameRequestPayload, LocketFrame} from './types';

export const fetchFrames = () => apiClient<{success: true; items: LocketFrame[]; categories: string[]}>('/api/frames', {cache: 'no-store'});
export const createFrameRequest = (payload: Readonly<FrameRequestPayload>) => apiClient<{success: true; request: FrameRequest; idempotent: boolean}>('/api/frame-requests', {method: 'POST', body: JSON.stringify(payload)});
export const fetchMyFrameRequests = (offset = 0, limit = 10) => apiClient<FrameRequestList>(`/api/frame-requests/mine?limit=${limit}&offset=${offset}`, {cache: 'no-store'});
export function fetchAdminFrameRequests(params: {offset?: number; limit?: number; status?: string; q?: string; request_id?: number} = {}) {
  const query = new URLSearchParams({limit: String(params.limit ?? 10), offset: String(params.offset ?? 0)});
  if (params.status) query.set('status', params.status);
  if (params.q) query.set('q', params.q);
  if (params.request_id) query.set('request_id', String(params.request_id));
  return apiClient<FrameRequestList>(`/api/admin/frame-requests?${query}`, {cache: 'no-store'});
}
export const updateFrameRequest = (id: number, action: 'start' | 'complete' | 'reject', note: string) => apiClient<{success: true; request: FrameRequest}>(`/api/admin/frame-requests/${id}/${action}`, {method: 'POST', body: JSON.stringify({note: note.trim() || undefined})});
export const retryFrameNotification = (id: number, confirmUnclear: boolean) => apiClient<{success: true; request?: FrameRequest}>(`/api/admin/frame-requests/${id}/retry-notification`, {method: 'POST', body: JSON.stringify(confirmUnclear ? {confirm_unclear: true} : {})});
