export const SEASON_IDS = ['national_day', 'mid_autumn', 'vietnam_women', 'women_day', 'christmas', 'halloween', 'tet'] as const;
export type SeasonId = typeof SEASON_IDS[number];
export interface SeasonalEvent {
  id: SeasonId;
  enabled: boolean;
  days_before: number;
  days_after: number;
  priority: number;
  greeting: string;
  anchor_at?: string;
  start_at?: string;
  end_at?: string;
  occurrences?: { anchor_at: string; start_at: string; end_at: string }[];
}
export interface SeasonalConfig {
  mode: 'auto' | 'manual' | 'off';
  manual_theme: SeasonId;
  override_until: string | null;
  effects: 'subtle' | 'off';
  events: SeasonalEvent[];
}
export interface SeasonalSettings extends SeasonalConfig {
  active_theme: SeasonId | null;
  active_until: string | null;
  next_transition_at: string | null;
  server_now: string;
  timezone: string;
  upcoming: { id: SeasonId; start_at: string; end_at: string } | null;
}
export interface SeasonDesign {
  name: string;
  eyebrow: string;
  headline: string;
  message: string;
  greeting: string;
  motif: string;
}
