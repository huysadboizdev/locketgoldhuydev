export type OrderActivityService = 'locket' | 'pro' | 'netflix';

export interface OrderActivityConfig {
  enabled: boolean;
  revision: number;
  audience: 'all' | 'guests' | 'logged_in';
  show_auth_pages: boolean;
  first_delay_min_seconds: number;
  first_delay_max_seconds: number;
  display_seconds: number;
  delay_min_seconds: number;
  delay_max_seconds: number;
  repeat_window_seconds: number;
  history_days: 7 | 30 | 90 | null;
  service_types: OrderActivityService[];
}

export interface HistoricalOrderActivity {
  event_key: string;
  actor_key: string;
  actor_label: string;
  source: 'historical_order';
  service: OrderActivityService;
  product_name: string;
  duration_label: string | null;
  action: 'key_delivered' | 'service_completed' | 'free_trial_completed';
  order_created_at: number;
  completed_at: number | null;
  destination: string;
}

export interface OrderActivityResponse {
  success: boolean;
  config: OrderActivityConfig;
  items: HistoricalOrderActivity[];
  refresh_after_seconds: number;
}

export interface OrderActivityConfigResponse {
  success: boolean;
  config: OrderActivityConfig;
}
