import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AuthProvider, useAuth} from '../context/AuthContext';
import {getReferral, setReferral, clearReferral} from '../features/referrals/capture';
import {registerApi, loginWithGoogleApi} from '../api/endpoints';
const user = {id: 7, username: 'customer', role: 'user'};
vi.mock('../api/endpoints', () => ({fetchCsrfToken: vi.fn().mockResolvedValue({csrf_token: 'fixture'}),
  loginApi: vi.fn(), logoutApi: vi.fn(),
  registerApi: vi.fn(async () => ({success: true, user, access_token: 'fixture'})),
  loginWithGoogleApi: vi.fn(async () => ({success: true, user, access_token: 'fixture'}))}));
vi.mock('../api/client', () => ({setAccessToken: vi.fn(), setCsrfToken: vi.fn(), setAuthFailureHandler: vi.fn(),
  setAuthSuccessHandler: vi.fn(), getCsrfToken: () => 'fixture', requestTokenRefresh: async () => null}));
function Probe() {
  const auth = useAuth();
  return <><output>{auth.isLoading ? 'Loading' : 'Ready'}</output>
    <button onClick={() => void auth.register({email: 'a@example.test', username: 'customer', password: 'long-password'})}>Register</button>
    <button onClick={() => void auth.loginWithGoogle('fixture-google')}>Google</button>
    <button onClick={() => void auth.loginWithGoogle('fixture-google', 'VISIBLE8')}>Google visible code</button>
    <button onClick={() => void auth.loginWithGoogle('fixture-google', '')}>Google opt out</button></>;
}
beforeEach(() => {localStorage.clear(); sessionStorage.clear(); clearReferral(); vi.clearAllMocks();});
afterEach(cleanup);
it('sends attribution for registration and clears it only on success', async () => {
  setReferral('ABCD2345'); render(<AuthProvider><Probe/></AuthProvider>);
  await screen.findByText('Ready'); fireEvent.click(screen.getByText('Register'));
  await waitFor(() => expect(registerApi).toHaveBeenCalledWith(expect.objectContaining({referral_code: 'ABCD2345'})));
  expect(getReferral()).toBe('');
});
it('sends attribution for Google-created accounts and clears on success', async () => {
  setReferral('ABCD2345'); render(<AuthProvider><Probe/></AuthProvider>);
  await screen.findByText('Ready'); fireEvent.click(screen.getByText('Google'));
  await waitFor(() => expect(loginWithGoogleApi).toHaveBeenCalledWith('fixture-google', 'ABCD2345'));
  expect(getReferral()).toBe('');
});
it('preserves attribution after a failed signup so users can retry', async () => {
  vi.mocked(registerApi).mockResolvedValueOnce({success: false, error: 'email_exists'} as never);
  setReferral('ABCD2345'); render(<AuthProvider><Probe/></AuthProvider>);
  await screen.findByText('Ready'); fireEvent.click(screen.getByText('Register'));
  await waitFor(() => expect(registerApi).toHaveBeenCalled());
  expect(getReferral()).toBe('ABCD2345');
});
it('sends the displayed signup code even if shared browser storage changed', async () => {
  setReferral('DIFFRENT'); render(<AuthProvider><Probe/></AuthProvider>);
  await screen.findByText('Ready'); fireEvent.click(screen.getByText('Google visible code'));
  await waitFor(() => expect(loginWithGoogleApi).toHaveBeenCalledWith('fixture-google', 'VISIBLE8'));
});
it('honors explicit Google opt out over an existing browser candidate', async () => {
  setReferral('DIFFRENT'); render(<AuthProvider><Probe/></AuthProvider>);
  await screen.findByText('Ready'); fireEvent.click(screen.getByText('Google opt out'));
  await waitFor(() => expect(loginWithGoogleApi).toHaveBeenCalledWith('fixture-google', undefined));
});
