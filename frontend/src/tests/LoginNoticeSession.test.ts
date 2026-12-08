import {beforeEach,expect,it} from 'vitest';
import {beginNoticeSession,restoreNoticeSession,claimNotice,noticeSeen,clearNoticeSession} from '../features/loginNotice/session';
beforeEach(()=>localStorage.clear());
it('keeps the current login identity across refresh and allows only one welcome claim',()=>{
  const id=beginNoticeSession(7);
  expect(restoreNoticeSession(7)).toBe(id);
  expect(noticeSeen(7,id)).toBe(false);
  expect(claimNotice(7,id)).toBe(true);
  expect(claimNotice(7,id)).toBe(false);
  expect(noticeSeen(7,restoreNoticeSession(7))).toBe(true);
});
it('isolates accounts, rejects stale login claims and rotates after explicit login',()=>{
  const old=beginNoticeSession(7);claimNotice(7,old);
  expect(noticeSeen(8,restoreNoticeSession(8))).toBe(false);
  const next=beginNoticeSession(7);
  expect(next).not.toBe(old);
  expect(claimNotice(7,old)).toBe(false);
  expect(claimNotice(7,next)).toBe(true);
  clearNoticeSession(7);
  expect(restoreNoticeSession(7)).not.toBe(next);
});
it('recovers malformed local metadata without treating it as a trusted session',()=>{
  localStorage.setItem('login-notice:session:7','{"seen":"yes","id":5}');
  const id=restoreNoticeSession(7);expect(typeof id).toBe('string');expect(noticeSeen(7,id)).toBe(false);
});
