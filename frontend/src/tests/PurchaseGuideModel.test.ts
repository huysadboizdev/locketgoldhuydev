import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {guideReducer, initialGuideState} from '../features/purchaseGuide/model';
import {defaultGuidePreferences, loadGuidePreferences, saveGuidePreferences} from '../features/purchaseGuide/preferences';
import {progressStep, currentGuideStep} from '../features/purchaseGuide/steps';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
it('cannot skip an unmet step and never advances outside the journey', () => {
  const started = guideReducer(initialGuideState, {type: 'start', journey: 'activation'});
  expect(guideReducer(started, {type: 'next', allowed: false, last: 5})).toEqual(started);
  expect(guideReducer({...started, step: 5}, {type: 'next', allowed: true, last: 5}).step).toBe(5);
  expect(guideReducer(started, {type: 'previous'}).step).toBe(0);
});
it('tracks a real return to an earlier checkout step', () => {
  const started = guideReducer(initialGuideState, {type: 'start', journey: 'activation'});
  const payment = guideReducer(started, {type: 'sync', step: 3});
  expect(guideReducer(payment, {type: 'sync', step: 1}).step).toBe(1);
});
it('distinguishes a payment or a submitted manual order from completed delivery', () => {
  expect(progressStep('activation', {source: 'activation', stage: 'completed', orderStatus: 'paid'})).toBe(4);
  expect(progressStep('activation', {source: 'activation', stage: 'completed', orderStatus: 'completed'})).toBe(5);
  expect(progressStep('keyshop', {source: 'keyshop', stage: 'waiting', orderStatus: 'queued'})).toBe(2);
  expect(progressStep('keyshop', {source: 'keyshop', stage: 'waiting', orderStatus: 'completed'})).toBe(3);
});
it('points delivered Locket customers to the activation handoff without claiming Gold is active', () => {
  const step = currentGuideStep('keyshop', {source:'keyshop',product:'locket',stage:'waiting',orderStatus:'completed',target:'keyshop.locket-activate'});
  expect(step.anchor).toBe('keyshop.locket-activate');
  expect(step.body).toContain('dichvuchat');
  expect(step.body).toContain('Xem hướng dẫn');
  expect(step.body).not.toContain('đã được nâng cấp');
});
it('separates guest and account preferences and keeps only guidance metadata', () => {
  const snoozedUntil = Date.now() + 2 * 60 * 60 * 1000;
  saveGuidePreferences('user:71', {...defaultGuidePreferences(), snoozedUntil, username: 'private', token: 'private'} as any);
  expect(loadGuidePreferences('user:71').snoozedUntil).toBe(snoozedUntil);
  expect(loadGuidePreferences('user:72').snoozedUntil).toBe(0);
  expect(loadGuidePreferences('guest').snoozedUntil).toBe(0);
  expect(localStorage.getItem('purchase-guide:v1:user:71')).not.toContain('private');
});
it('preserves completed journeys from old preferences without permanently hiding the welcome', () => {
  localStorage.setItem('purchase-guide:v1:guest', JSON.stringify({version: 1, introSeen: true, mode: 'minimized', completedJourneys: ['keyshop']}));
  const loaded = loadGuidePreferences('guest');
  expect(loaded.completedJourneys).toEqual(['keyshop']);
  expect(loaded.snoozedUntil).toBe(0);
});
it.each([-1, null, 'tomorrow', Number.MAX_SAFE_INTEGER])('ignores an invalid snooze deadline %s', snoozedUntil => {
  localStorage.setItem('purchase-guide:v1:guest', JSON.stringify({...defaultGuidePreferences(), snoozedUntil}));
  expect(loadGuidePreferences('guest').snoozedUntil).toBe(0);
});
it('expires a saved snooze at its original deadline', () => {
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  saveGuidePreferences('guest', {...defaultGuidePreferences(), snoozedUntil: start + 2 * 60 * 60 * 1000} as any);
  clock.mockReturnValue(start + 2 * 60 * 60 * 1000);
  expect(loadGuidePreferences('guest').snoozedUntil).toBe(0);
});
it.each(['invalid json', '{"version": 99}', '{"version":1,"introSeen":true,"mode":"guided","completedJourneys":["unknown"]}'])('survives invalid preferences %s', (value) => {
  localStorage.setItem('purchase-guide:v1:guest', value);
  expect(loadGuidePreferences('guest')).toEqual(defaultGuidePreferences());
});
it('keeps guidance usable when storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {throw new Error('Storage blocked');});
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {throw new Error('Storage full');});
  expect(loadGuidePreferences('guest')).toEqual(defaultGuidePreferences());
  expect(() => saveGuidePreferences('guest', defaultGuidePreferences())).not.toThrow();
});
