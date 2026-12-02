import { afterEach, expect, it, vi } from 'vitest';
import { beginWalletOperation, finishWalletOperation, readWalletOperation } from '../utils/adminWalletOperation';

afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });
const input = { userId: 2, amountCoin: 10, reason: 'One adjustment' };

it('blocks a payload change and preserves the original unresolved record', () => {
  const original = beginWalletOperation(sessionStorage, 1, input);
  for (const changed of [{ ...input, userId: 3 }, { ...input, amountCoin: 20 }, { ...input, reason: 'Different' }]) {
    expect(() => beginWalletOperation(sessionStorage, 1, changed)).toThrow('Cần xác nhận');
  }
  expect(readWalletOperation(sessionStorage, 1)).toEqual(original);
});

it('isolates operators and only clears a matching acknowledged operation', () => {
  const first = beginWalletOperation(sessionStorage, 1, input);
  const second = beginWalletOperation(sessionStorage, 4, input);
  expect(first.key).not.toBe(second.key);
  expect(() => finishWalletOperation(sessionStorage, 1, second.key)).toThrow();
  expect(readWalletOperation(sessionStorage, 1)).toEqual(first);
  finishWalletOperation(sessionStorage, 1, first.key);
  expect(readWalletOperation(sessionStorage, 1)).toBeNull();
  expect(readWalletOperation(sessionStorage, 4)).toEqual(second);
});

it('retains the key when an acknowledged result cannot be removed from storage', () => {
  const operation = beginWalletOperation(sessionStorage, 1, input);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(() => finishWalletOperation(sessionStorage, 1, operation.key)).toThrow();
  expect(beginWalletOperation(sessionStorage, 1, input).key).toBe(operation.key);
});

it.each([null, {}, { version: 2 }, { version: 1, key: 'x', ...input, amountCoin: 1.5 }])('blocks malformed persisted metadata %j without deleting it', value => {
  const raw = JSON.stringify(value);
  sessionStorage.setItem('admin-wallet-operation:1', raw);
  expect(() => beginWalletOperation(sessionStorage, 1, input)).toThrow();
  expect(sessionStorage.getItem('admin-wallet-operation:1')).toBe(raw);
});
