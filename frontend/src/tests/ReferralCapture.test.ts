import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {captureReferral, clearReferral, getReferral, setReferral} from '../features/referrals/capture';

beforeEach(() => {localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-14T05:00:00Z')); clearReferral();});
afterEach(() => vi.useRealTimers());

it('keeps the first link for thirty days, with explicit edit and opt out', () => {
  captureReferral('?ref=ABCD2345');
  expect(getReferral()).toBe('ABCD2345');
  captureReferral('?ref=EFGH6789');
  expect(getReferral()).toBe('ABCD2345');
  setReferral('efgh6789');
  expect(getReferral()).toBe('EFGH6789');
  setReferral('');
  captureReferral('?ref=ABCD2345');
  expect(getReferral()).toBe('');
});

it('expires attribution and can capture the next valid link', () => {
  captureReferral('?ref=ABCD2345');
  vi.advanceTimersByTime(30 * 86400 * 1000 + 1);
  expect(getReferral()).toBe('');
  captureReferral('?ref=EFGH6789');
  expect(getReferral()).toBe('EFGH6789');
});

it('ignores malformed URL input and clears attribution after signup', () => {
  captureReferral('?ref=%3Cscript%3E');
  expect(getReferral()).toBe('');
  captureReferral('?ref=ABCD2345');
  clearReferral();
  expect(getReferral()).toBe('');
});

it('falls back to memory if browser storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {throw new Error('blocked');});
  try {
    setReferral('ABCD2345');
    expect(getReferral()).toBe('ABCD2345');
  } finally {vi.restoreAllMocks(); clearReferral();}
});

it('keeps an explicit edit in memory when old storage is readable but writes fail', () => {
  setReferral('ABCD2345');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {throw new Error('quota');});
  try {
    setReferral('EFGH6789');
    expect(getReferral()).toBe('EFGH6789');
    setReferral('');
    expect(getReferral()).toBe('');
  } finally {vi.restoreAllMocks(); clearReferral();}
});
