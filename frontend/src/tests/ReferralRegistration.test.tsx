import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {RegisterPage} from '../pages/RegisterPage';
import {clearReferral, getReferral, setReferral} from '../features/referrals/capture';
const state = vi.hoisted(() => ({code: undefined as string | undefined, register: vi.fn().mockResolvedValue({success: false, msg: 'Fixture'})}));
vi.mock('../hooks/useAuth', () => ({useAuth: () => ({register: state.register, user: null, isAuthenticated: false})}));
vi.mock('../hooks/useToast', () => ({useToast: () => ({success: vi.fn()})}));
vi.mock('../components/layout/Navbar', () => ({Navbar: () => null}));
vi.mock('../components/layout/Footer', () => ({Footer: () => null}));
vi.mock('../components/auth/GoogleAuthButton', () => ({GoogleAuthButton: ({referralCode}: {referralCode?: string}) => {
  state.code = referralCode; return <button>Google fixture</button>;
}}));
beforeEach(() => {localStorage.clear(); clearReferral(); state.code = undefined; vi.clearAllMocks();});
afterEach(cleanup);
it('passes exactly the visible code to Google, including explicit removal', () => {
  render(<MemoryRouter initialEntries={['/register?ref=VISIBLE8']}><RegisterPage/></MemoryRouter>);
  expect(screen.getByLabelText('Mã giới thiệu (không bắt buộc)')).toHaveValue('VISIBLE8');
  expect(state.code).toBe('VISIBLE8');
  setReferral('OTHERTAB');
  expect(state.code).toBe('VISIBLE8');
  fireEvent.click(screen.getByRole('button', {name: 'Xóa mã'}));
  expect(state.code).toBe(''); expect(getReferral()).toBe('');
});
it('passes a deliberate edited code rather than the original URL code', () => {
  render(<MemoryRouter initialEntries={['/register?ref=VISIBLE8']}><RegisterPage/></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Mã giới thiệu (không bắt buộc)'), {target: {value: 'changed9'}});
  expect(state.code).toBe('CHANGED9');
  expect(getReferral()).toBe('CHANGED9');
});
it('keeps explicit email opt out when another tab sets a new candidate', async () => {
  const view = render(<MemoryRouter initialEntries={['/register?ref=VISIBLE8']}><RegisterPage/></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', {name: 'Xóa mã'}));
  setReferral('OTHERTAB');
  for (const [id, value] of [['register-display-name', 'Alice'], ['register-email', 'alice@example.test'],
    ['register-username', 'alice'], ['register-password', 'long-password'], ['register-confirm-password', 'long-password']]) {
    fireEvent.change(view.container.querySelector(`#${id}`)!, {target: {value}});
  }
  fireEvent.click(view.container.querySelector('#agree-terms')!);
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(state.register).toHaveBeenCalledWith(expect.objectContaining({referral_code: ''})));
});
