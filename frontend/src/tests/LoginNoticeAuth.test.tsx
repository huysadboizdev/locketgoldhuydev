import React from 'react';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {AuthProvider,useAuth} from '../context/AuthContext';
import {claimNotice,noticeSeen} from '../features/loginNotice/session';
const state=vi.hoisted(()=>({refreshUser:false,callback:null as null|((token:string,user:unknown)=>void)}));
const user={id:7,username:'fixture',email:'fixture@example.invalid',role:'user'};
vi.mock('../api/endpoints',()=>({fetchCsrfToken:vi.fn().mockResolvedValue({csrf_token:'fixture'}),
  loginApi:vi.fn(async()=>({success:true,user,access_token:'fixture-token'})),
  loginWithGoogleApi:vi.fn(async()=>({success:true,user,access_token:'fixture-google-token'})),
  registerApi:vi.fn(),logoutApi:vi.fn().mockResolvedValue({success:true})}));
vi.mock('../api/client',()=>({setAccessToken:vi.fn(),setCsrfToken:vi.fn(),setAuthFailureHandler:vi.fn(),
  setAuthSuccessHandler:(cb:typeof state.callback)=>{state.callback=cb;},getCsrfToken:()=> 'fixture',
  requestTokenRefresh:async()=>{if(state.refreshUser){state.callback?.('fixture-token',user);return 'fixture-token';}return null;}}));
function Probe(){const auth=useAuth();return <><output data-testid="session">{auth.loginSessionId||''}</output><output data-testid="loading">{String(auth.isLoading)}</output>
  <button onClick={()=>void auth.login('fixture','synthetic')}>Login</button><button onClick={()=>void auth.loginWithGoogle('synthetic')}>Google</button>
  <button onClick={()=>void auth.refreshSession()}>Refresh</button><button onClick={()=>void auth.logout()}>Logout</button></>;}
const mount=()=>render(<AuthProvider><Probe/></AuthProvider>);
beforeEach(()=>{localStorage.clear();sessionStorage.clear();state.refreshUser=false;});afterEach(cleanup);
it('rotates on real password/Google login, preserves reload/refresh and clears on logout',async()=>{
  let view=mount();await waitFor(()=>expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  fireEvent.click(screen.getByText('Login',{exact:true}));await waitFor(()=>expect(screen.getByTestId('session').textContent).not.toBe(''));
  const first=screen.getByTestId('session').textContent!;expect(claimNotice(7,first)).toBe(true);
  state.refreshUser=true;fireEvent.click(screen.getByText('Refresh',{exact:true}));
  await waitFor(()=>expect(screen.getByTestId('session')).toHaveTextContent(first));expect(noticeSeen(7,first)).toBe(true);
  view.unmount();view=mount();await waitFor(()=>expect(screen.getByTestId('loading')).toHaveTextContent('false'));
  expect(screen.getByTestId('session')).toHaveTextContent(first);
  fireEvent.click(screen.getByText('Google',{exact:true}));await waitFor(()=>expect(screen.getByTestId('session').textContent).not.toBe(first));
  const second=screen.getByTestId('session').textContent!;expect(noticeSeen(7,second)).toBe(false);
  fireEvent.click(screen.getByText('Logout',{exact:true}));await waitFor(()=>expect(screen.getByTestId('session').textContent).toBe(''));
  expect(noticeSeen(7,second)).toBe(true);view.unmount();
});
