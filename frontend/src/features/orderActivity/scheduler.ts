import type {HistoricalOrderActivity, OrderActivityConfig, OrderActivityService} from './types';

export const ACTIVITY_DESTINATIONS: Record<OrderActivityService, string> = {
  locket: '/dashboard?tab=locket', pro: '/dashboard?tab=wizard&service=pro', netflix: '/dashboard?tab=netflix',
};

export function randomInt(min: number, max: number, rng = Math.random): number {
  return min + Math.floor(rng() * (max - min + 1));
}
export function getInitialDelayMs(config: OrderActivityConfig, rng = Math.random): number {
  return 1000 * randomInt(config.first_delay_min_seconds, config.first_delay_max_seconds, rng);
}
export function getGapMs(config: OrderActivityConfig, rng = Math.random): number {
  return 1000 * randomInt(config.delay_min_seconds, config.delay_max_seconds, rng);
}

export function pickActivity(items: HistoricalOrderActivity[], seen: Record<string, number>, actors: string[],
  now: number, cooldownMs: number, rng = Math.random): {item: HistoricalOrderActivity | null; waitMs: number} {
  const available = items.filter(item => seen[item.event_key] === undefined || now - seen[item.event_key] >= cooldownMs);
  const differentActors = available.filter(item => !actors.includes(item.actor_key));
  const pool = differentActors.length ? differentActors : available;
  if (pool.length) return {item: pool[randomInt(0, pool.length - 1, rng)], waitMs: 0};
  const earliest = Math.min(...items.map(item => (seen[item.event_key] ?? now) + cooldownMs - now));
  return {item: null, waitMs: items.length ? Math.max(1000, earliest) : 60_000};
}

export function isActivityRoute(path: string, authPages: boolean): boolean {
  return ['/', '/dns', '/track', '/dashboard'].includes(path) || path.startsWith('/dashboard/')
    || authPages && ['/login', '/register'].includes(path);
}

export function validateActivityConfig(config: OrderActivityConfig): string | null {
  if (typeof config !== 'object' || config === null) return 'Cấu hình không hợp lệ.';
  if (typeof config.enabled !== 'boolean' || typeof config.show_auth_pages !== 'boolean') return 'Công tắc cần là giá trị bật/tắt.';
  if (!['all', 'guests', 'logged_in'].includes(config.audience)) return 'Đối tượng hiển thị không hợp lệ.';
  const bounds: Array<[keyof OrderActivityConfig, number, number]> = [
    ['revision', 1, Number.MAX_SAFE_INTEGER], ['first_delay_min_seconds', 0, 120], ['first_delay_max_seconds', 0, 120],
    ['display_seconds', 3, 15], ['delay_min_seconds', 2, 600], ['delay_max_seconds', 2, 600], ['repeat_window_seconds', 60, 3600],
  ];
  for (const [key, min, max] of bounds) {
    const value = config[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return 'Thời gian cần là số nguyên trong giới hạn cho phép.';
  }
  if (config.first_delay_min_seconds > config.first_delay_max_seconds || config.delay_min_seconds > config.delay_max_seconds) return 'Thời gian tối thiểu phải nhỏ hơn hoặc bằng tối đa.';
  if (config.history_days !== null && ![7, 30, 90].includes(config.history_days)) return 'Khoảng lịch sử không hợp lệ.';
  if (!Array.isArray(config.service_types) || !config.service_types.length
    || new Set(config.service_types).size !== config.service_types.length
    || config.service_types.some(service => !['locket', 'pro', 'netflix'].includes(service))) return 'Chọn ít nhất một nhóm dịch vụ hợp lệ, không trùng nhau.';
  return null;
}
