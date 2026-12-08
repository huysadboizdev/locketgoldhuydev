import React from 'react';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useSiteSettings} from '../hooks/useSiteSettings';
import {fetchSiteSettings} from '../api/endpoints';
vi.mock('../api/endpoints',()=>({fetchSiteSettings:vi.fn()}));
const deferred=()=>{let resolve!:(value:any)=>void,reject!:(error:Error)=>void;const promise=new Promise<any>((ok,no)=>{resolve=ok;reject=no;});return{promise,resolve,reject};};
function Probe({enabled=true}:{enabled?:boolean}){const result=useSiteSettings(enabled);return <><output>{result.settings?.login_notice?.revision||'none'}</output><output data-testid="offline">{String(result.isBackendOffline)}</output><button onClick={()=>void result.retry()}>Retry</button></>;}
beforeEach(()=>vi.clearAllMocks());afterEach(()=>{cleanup();vi.useRealTimers();});
it.each(['success','failure'])('an older %s cannot overwrite a newer settings response',async(kind)=>{
  const first=deferred(),second=deferred();vi.mocked(fetchSiteSettings).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  render(<Probe/>);fireEvent.click(screen.getByText('Retry'));
  await act(async()=>second.resolve({success:true,login_notice:{enabled:false,revision:2}}));
  expect(screen.getByText('2')).toBeInTheDocument();
  await act(async()=>{if(kind==='success')first.resolve({success:true,login_notice:{enabled:true,revision:1}});else first.reject(new Error('Old network timeout'));});
  expect(screen.getByText('2')).toBeInTheDocument();expect(screen.getByTestId('offline')).toHaveTextContent('false');
});
it('ignores an outstanding settings response when polling is disabled',async()=>{
  const request=deferred();vi.mocked(fetchSiteSettings).mockReturnValueOnce(request.promise);
  const view=render(<Probe/>);view.rerender(<Probe enabled={false}/>);
  await act(async()=>request.resolve({success:true,login_notice:{enabled:true,revision:1}}));
  expect(screen.getByText('none')).toBeInTheDocument();
});
it('does not start overlapping background polls when the server takes longer than the poll interval',async()=>{
  vi.useFakeTimers();const request=deferred();vi.mocked(fetchSiteSettings).mockReturnValue(request.promise);
  render(<Probe/>);await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
  expect(fetchSiteSettings).toHaveBeenCalledTimes(1);
  await act(async()=>request.resolve({success:true,login_notice:{enabled:true,revision:3}}));
  expect(screen.getByText('3')).toBeInTheDocument();
});
