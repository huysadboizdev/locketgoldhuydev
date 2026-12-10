import {expect, it, vi} from 'vitest';
import {apiClient} from '../api/client';
import {fetchActivityNotifications, getAdminActivityConfig, previewActivityNotifications, updateAdminActivityConfig} from '../features/orderActivity/api';
import {activityConfig, activityFeed} from './orderActivityTestSupport';

vi.mock('../api/client', () => ({apiClient: vi.fn()}));
it('shares only the pending public request across StrictMode or auth remounts', async () => {
  let resolve!: (value: ReturnType<typeof activityFeed>) => void;
  vi.mocked(apiClient).mockImplementationOnce(() => new Promise(done => {resolve = done;}));
  const first = fetchActivityNotifications(), second = fetchActivityNotifications();
  expect(apiClient).toHaveBeenCalledTimes(1);
  resolve(activityFeed()); await Promise.all([first, second]);
  vi.mocked(apiClient).mockResolvedValueOnce(activityFeed());
  await fetchActivityNotifications(); expect(apiClient).toHaveBeenCalledTimes(2);
});
it('uses the public feed and protected admin contracts without invoking purchase routes', async () => {
  vi.mocked(apiClient).mockClear();
  vi.mocked(apiClient).mockResolvedValue(activityFeed());
  const config = activityConfig();
  await fetchActivityNotifications(); await getAdminActivityConfig();
  await previewActivityNotifications(config); await updateAdminActivityConfig(config);
  expect(apiClient).toHaveBeenNthCalledWith(1, '/api/activity-notifications', {cache: 'no-store'});
  expect(apiClient).toHaveBeenNthCalledWith(2, '/api/admin/activity-notifications', {cache: 'no-store'});
  expect(apiClient).toHaveBeenNthCalledWith(3, '/api/admin/activity-notifications/preview', {method: 'POST', body: JSON.stringify(config)});
  expect(apiClient).toHaveBeenNthCalledWith(4, '/api/admin/activity-notifications', {method: 'PUT', body: JSON.stringify(config)});
});
