import {apiClient} from '../../api/client';
import type {OrderActivityConfig, OrderActivityConfigResponse, OrderActivityResponse} from './types';

let pendingFeed: Promise<OrderActivityResponse> | null = null;
export function fetchActivityNotifications(): Promise<OrderActivityResponse> {
  if (!pendingFeed) pendingFeed = apiClient<OrderActivityResponse>('/api/activity-notifications', {cache: 'no-store'})
    .finally(() => {pendingFeed = null;});
  return pendingFeed;
}
export const getAdminActivityConfig = () => apiClient<OrderActivityConfigResponse>('/api/admin/activity-notifications', {cache: 'no-store'});
export const updateAdminActivityConfig = (config: OrderActivityConfig) => apiClient<OrderActivityConfigResponse>('/api/admin/activity-notifications', {
  method: 'PUT', body: JSON.stringify(config),
});
export const previewActivityNotifications = (config: OrderActivityConfig) => apiClient<OrderActivityResponse>('/api/admin/activity-notifications/preview', {
  method: 'POST', body: JSON.stringify(config),
});
