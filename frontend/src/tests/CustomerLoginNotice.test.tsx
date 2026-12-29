import React from 'react';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {ToastProvider} from '../context/ToastContext';
import {CustomerLoginNotice} from '../features/loginNotice/CustomerLoginNotice';
import {beginNoticeSession} from '../features/loginNotice/session';
import {fetchLoginNotice} from '../features/loginNotice/api';
import {readPendingOffer} from '../features/loginNotice/offer';
import {trialPromotion} from './proTrialPromotionFixture';
const auth=vi.hoisted(()=>({user:{id:7,role:'user'},isAuthenticated:true,isLoading:false,loginSessionId:''}));
vi.mock('../hooks/useAuth',()=>({useAuth:()=>auth}));
vi.mock('../features/loginNotice/api',()=>({fetchLoginNotice:vi.fn()}));
const notice={id:'christmas:2026',revision:1,theme:'christmas' as const,title:'Chào bạn',message:'Giáng sinh vui vẻ',icon:'gift',
  button_text:'Khám phá dịch vụ',button_url:'/dashboard?tab=wizard',valid_until:null,coupon:null};
function Destination(){const location=useLocation();return <output data-testid="destination">{location.pathname}{location.search}</output>;}
it('shows today public codes without a manually attached coupon and acts on the chosen code',async()=>{
  const base={name:'Ưu đãi hôm nay',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[]};
  const coupons=[{...base,id:19,code:'GOLD20',eligible_products:[{plan_code:'gold-1m',product_type:'locket' as const,name:'Gold'}]},
    {...base,id:20,code:'NEXT20',eligible_products:[{plan_code:'1m',product_type:'netflix' as const,name:'Netflix'}]}];
  vi.mocked(fetchLoginNotice).mockResolvedValue({success:true,notice:{...notice,coupon:null,coupons}});
  render(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider><CustomerLoginNotice enabled trialPromotion={trialPromotion}/><Destination/></OverlayProvider></ToastProvider></MemoryRouter>);
  await screen.findByText('Hôm nay có mã giảm giá');
  expect(screen.getByText('GOLD20')).toBeInTheDocument();expect(screen.getByText('NEXT20')).toBeInTheDocument();
  expect(screen.getByText('Hôm nay còn 2/2 suất dùng thử Pro miễn phí')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Dùng mã NEXT20'}));
  await waitFor(()=>expect(readPendingOffer(7)?.code).toBe('NEXT20'));
  expect(screen.getByTestId('destination')).toHaveTextContent('/dashboard?tab=netflix');
});
it('refuses a chosen daily code removed during revalidation even if another daily code remains',async()=>{
  const first={id:19,code:'FIRST20',name:'Ưu đãi',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  const second={...first,id:20,code:'SECOND20'};
  vi.mocked(fetchLoginNotice).mockResolvedValueOnce({success:true,notice:{...notice,coupon:first,coupons:[first,second]}}).mockResolvedValue({success:true,notice:{...notice,coupon:first,coupons:[first]}});
  show();fireEvent.click(await screen.findByRole('button',{name:'Dùng mã SECOND20'}));
  await screen.findByRole('alert');expect(readPendingOffer(7)).toBeNull();
});
it.each(['locket','netflix'] as const)('opens the correct catalog for a product-only %s login offer without buying',async kind=>{
  const coupon={id:9,code:'GOLD20',name:'Ưu đãi key',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[],eligible_products:[{plan_code:'key-1m',product_type:kind,name:'Gói tháng'}]};
  vi.mocked(fetchLoginNotice).mockResolvedValue({success:true,notice:{...notice,coupon}});
  render(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider><CustomerLoginNotice enabled/><Destination/></OverlayProvider></ToastProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng ưu đãi'}));
  await waitFor(()=>expect(screen.getByTestId('destination')).toHaveTextContent(`/dashboard?tab=${kind}`));
  expect(readPendingOffer(7)?.products?.[0].product_type).toBe(kind);
});
it('requires an explicit group for mixed offers and refuses a group removed during revalidation',async()=>{
  const coupon={id:9,code:'ALL20',name:'Ưu đãi',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91],eligible_products:[{plan_code:'gold-1m',product_type:'locket' as const,name:'Gold'},{plan_code:'1m',product_type:'netflix' as const,name:'Netflix'}]};
  vi.mocked(fetchLoginNotice).mockResolvedValueOnce({success:true,notice:{...notice,coupon}}).mockResolvedValue({success:true,notice:{...notice,coupon:{...coupon,eligible_products:[coupon.eligible_products[0]]}}});
  render(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider><CustomerLoginNotice enabled/><Destination/></OverlayProvider></ToastProvider></MemoryRouter>);
  await screen.findByRole('button',{name:'Dùng ưu đãi Pro 6in1'});
  expect(screen.getByRole('button',{name:'Dùng ưu đãi Locket Gold'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Dùng ưu đãi Netflix'}));
  await screen.findByRole('alert');expect(readPendingOffer(7)).toBeNull();expect(screen.getByTestId('destination')).toHaveTextContent('/dashboard');expect(screen.getByTestId('destination')).not.toHaveTextContent('?tab=');
});
const show=(enabled=true,unavailable=false,trial?:typeof trialPromotion)=>render(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider>
  <CustomerLoginNotice enabled={enabled} unavailable={unavailable} trialPromotion={trial}/></OverlayProvider></ToastProvider></MemoryRouter>);
beforeEach(()=>{localStorage.clear();sessionStorage.clear();auth.loginSessionId=beginNoticeSession(7);vi.mocked(fetchLoginNotice).mockResolvedValue({success:true,notice});});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.useRealTimers();});
it('adds live free trial availability to the existing login popup and removes an exhausted offer',async()=>{
  const view=show(true,false,trialPromotion);
  await screen.findByRole('dialog',{name:'Chào bạn'});
  expect(screen.getByText('Hôm nay còn 2/2 suất dùng thử Pro miễn phí')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Xem gói dùng thử'})).toBeInTheDocument();
  view.rerender(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider>
    <CustomerLoginNotice enabled trialPromotion={{...trialPromotion,free_remaining:0}}/>
  </OverlayProvider></ToastProvider></MemoryRouter>);
  expect(screen.queryByRole('button',{name:'Xem gói dùng thử'})).not.toBeInTheDocument();
});
it('shows once per real login and not after a remount/reload',async()=>{
  let view=show();await screen.findByRole('dialog',{name:'Chào bạn'});
  fireEvent.click(screen.getByRole('button',{name:'Đóng lời chào'}));view.unmount();
  view=show();await act(async()=>{});expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  view.unmount();auth.loginSessionId=beginNoticeSession(7);show();await screen.findByRole('dialog',{name:'Chào bạn'});
});
it('does not fetch or show while disabled',async()=>{
  show(false);await act(async()=>{});expect(fetchLoginNotice).not.toHaveBeenCalled();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('announces a newly available coupon after dismissal, once per login',async()=>{
  show();
  fireEvent.click(await screen.findByRole('button',{name:'Đóng lời chào'}));
  const coupon={id:42,code:'NEW42',name:'Ưu đãi mới',discount_type:'percent' as const,discount_value:10,max_discount_vnd:null,min_order_vnd:0,ends_at:null,eligible_plan_ids:[1]};
  vi.mocked(fetchLoginNotice).mockResolvedValue({success:true,notice:{...notice,coupons:[coupon]}});
  fireEvent.focus(window);
  await screen.findByText('NEW42');
  fireEvent.click(screen.getByRole('button',{name:'Đóng lời chào'}));
  vi.useFakeTimers();
  fireEvent.focus(window);
  await act(async()=>{await vi.advanceTimersByTimeAsync(500);});
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('waits for transactional/maintenance conditions to end',async()=>{
  const view=show(true,true);await act(async()=>{});expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  view.rerender(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><OverlayProvider><CustomerLoginNotice enabled unavailable={false}/></OverlayProvider></ToastProvider></MemoryRouter>);
  await screen.findByRole('dialog',{name:'Chào bạn'});
});
it('revalidates and passes an owned offer to Pro without buying',async()=>{
  const coupon={id:9,code:'NOEL10',name:'Noel',discount_type:'percent' as const,discount_value:10,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  vi.mocked(fetchLoginNotice).mockResolvedValue({success:true,notice:{...notice,coupon}});
  show();await screen.findByText('NOEL10');fireEvent.click(screen.getByRole('button',{name:'Dùng ưu đãi'}));
  await waitFor(()=>expect(readPendingOffer(7)?.code).toBe('NOEL10'));
  expect(readPendingOffer(8)).toBeNull();expect(fetchLoginNotice).toHaveBeenCalledTimes(2);
});
it('does not pass an offer which became invalid while open',async()=>{
  const coupon={id:9,code:'NOEL10',name:'Noel',discount_type:'percent' as const,discount_value:10,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  vi.mocked(fetchLoginNotice).mockResolvedValueOnce({success:true,notice:{...notice,coupon}}).mockResolvedValue({success:true,notice:{...notice,coupon:null}});
  show();await screen.findByText('NOEL10');fireEvent.click(screen.getByRole('button',{name:'Dùng ưu đãi'}));
  await screen.findByRole('alert');expect(readPendingOffer(7)).toBeNull();
});
it('closing the popup cancels a slow promotion action',async()=>{
  const coupon={id:9,code:'NOEL10',name:'Noel',discount_type:'percent' as const,discount_value:10,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  let finish!:(value:any)=>void;
  vi.mocked(fetchLoginNotice).mockResolvedValueOnce({success:true,notice:{...notice,coupon}}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  show();await screen.findByText('NOEL10');fireEvent.click(screen.getByRole('button',{name:'Dùng ưu đãi'}));
  fireEvent.click(screen.getByRole('button',{name:'Đóng lời chào'}));
  await act(async()=>finish({success:true,notice:{...notice,coupon}}));
  expect(readPendingOffer(7)).toBeNull();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('uses server time to remove and refresh an expiring offer even while waiting to show',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
  const coupon={id:9,code:'NOEL10',name:'Noel',discount_type:'percent' as const,discount_value:10,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  vi.mocked(fetchLoginNotice).mockResolvedValueOnce({success:true,server_now:'2030-01-01T00:00:00Z',notice:{...notice,coupon,valid_until:'2030-01-01T00:00:01Z'}} as any)
    .mockResolvedValue({success:true,notice:{...notice,coupon:null}});
  show(true,true);await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1001);});
  expect(fetchLoginNotice).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('NOEL10')).not.toBeInTheDocument();
});
