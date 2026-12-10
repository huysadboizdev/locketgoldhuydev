import type {HistoricalOrderActivity, OrderActivityConfig, OrderActivityResponse} from '../features/orderActivity/types';

export const activityConfig = (patch: Partial<OrderActivityConfig> = {}): OrderActivityConfig => ({
  enabled: true, revision: 1, audience: 'all', show_auth_pages: false,
  first_delay_min_seconds: 8, first_delay_max_seconds: 15, display_seconds: 6,
  delay_min_seconds: 20, delay_max_seconds: 45, repeat_window_seconds: 600,
  history_days: null, service_types: ['locket', 'pro', 'netflix'], ...patch,
});
export const activityEvent = (key = 'order-a', actor = 'buyer-a'): HistoricalOrderActivity => ({
  event_key: key, actor_key: actor, actor_label: '@hu***', source: 'historical_order', service: 'locket',
  product_name: 'Locket Gold lịch sử', duration_label: '3 tháng', action: 'key_delivered',
  order_created_at: Date.parse('2026-12-08T12:00:00+07:00') / 1000,
  completed_at: Date.parse('2026-12-08T12:05:00+07:00') / 1000,
  destination: '/dashboard?tab=locket',
});
export const activityFeed = (config = activityConfig(), items = [activityEvent(), activityEvent('order-b', 'buyer-b')]): OrderActivityResponse => ({
  success: true, config, items, refresh_after_seconds: 60,
});
