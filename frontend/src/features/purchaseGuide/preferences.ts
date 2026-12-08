import type {GuidePreferences, GuideScope} from './model';

export const WELCOME_SNOOZE_MS = 2 * 60 * 60 * 1000;
export const defaultGuidePreferences = (): GuidePreferences => ({version: 1, snoozedUntil: 0, mode: 'minimized', completedJourneys: []});
const key = (scope: GuideScope) => `purchase-guide:v1:${scope}`;
function normalizeSnoozeDeadline(value: unknown): number {
  const now = Date.now();
  return typeof value === 'number' && Number.isSafeInteger(value) && value > now && value <= now + WELCOME_SNOOZE_MS ? value : 0;
}
export function loadGuidePreferences(scope: GuideScope): GuidePreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key(scope)) || 'null');
    if (!value || value.version !== 1 || !['guided', 'minimized'].includes(value.mode)
      || !Array.isArray(value.completedJourneys) || value.completedJourneys.some((item: unknown) => !['activation', 'keyshop'].includes(String(item)))) return defaultGuidePreferences();
    return {version: 1, snoozedUntil: normalizeSnoozeDeadline(value.snoozedUntil), mode: value.mode, completedJourneys: [...new Set(value.completedJourneys)]} as GuidePreferences;
  } catch {return defaultGuidePreferences();}
}
export function saveGuidePreferences(scope: GuideScope, value: GuidePreferences): void {
  try {localStorage.setItem(key(scope), JSON.stringify({version: 1, snoozedUntil: normalizeSnoozeDeadline(value.snoozedUntil), mode: value.mode,
    completedJourneys: value.completedJourneys.filter((item) => item === 'activation' || item === 'keyshop')}));} catch { /* Guidance remains available when storage is blocked. */ }
}
