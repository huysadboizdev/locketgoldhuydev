import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AdminLoginNotice} from '../features/loginNotice/AdminLoginNotice';
import * as api from '../features/loginNotice/api';
import {fetchAdminCoupons, fetchAdminCouponDetail} from '../api/adminEndpoints';
import {SEASON_IDS} from '../features/seasonal/types';

vi.mock('../features/loginNotice/api',()=>({getAdminLoginNotice:vi.fn(),updateAdminLoginNotice:vi.fn(),previewAdminLoginNotice:vi.fn()}));
vi.mock('../api/adminEndpoints',()=>({fetchAdminCoupons:vi.fn(),fetchAdminCouponDetail:vi.fn()}));
const template={enabled:true,title:'Chào {tên}',message:'Chúc bạn ngày vui',icon:'gift',button_text:'Khám phá dịch vụ',button_url:'/dashboard?tab=wizard',coupon_id:null,coupon_required:false,coupon_year:null};
const config={enabled:false,revision:1,ordinary:{...template},events:Object.fromEntries(SEASON_IDS.map(id=>[id,{...template}])),manual:{...template,enabled:false,start_at:null,end_at:null}};
const coupon={id:19,code:'REAL10',name:'Coupon fixture',discount_type:'percent',discount_value:10,min_order_vnd:1000,is_active:true,usage_limit_total:20,usage_limit_per_user:1};
beforeEach(()=>{
  vi.clearAllMocks();
  vi.mocked(api.getAdminLoginNotice).mockResolvedValue({success:true,config} as any);
  vi.mocked(api.updateAdminLoginNotice).mockResolvedValue({success:true,config:{...config,revision:2}} as any);
  vi.mocked(fetchAdminCoupons).mockResolvedValue({success:true,items:[coupon],pagination:{total:1,pages:1}} as any);
  vi.mocked(fetchAdminCouponDetail).mockResolvedValue({success:true,coupon} as any);
});
afterEach(cleanup);
it('previews automatically discovered daily codes without a manually attached coupon',async()=>{
  const base={name:'Ưu đãi công khai',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[91]};
  vi.mocked(api.previewAdminLoginNotice).mockResolvedValue({success:true,notice:{id:'preview',revision:1,theme:null,...template,coupon:null,coupons:[{...base,id:31,code:'TODAY20'},{...base,id:32,code:'TODAY30'}],valid_until:null}} as any);
  render(<AdminLoginNotice/>);fireEvent.click(await screen.findByRole('button',{name:'Xem thử lời chào'}));
  await screen.findByText('Hôm nay có mã giảm giá');
  expect(screen.getByText('TODAY20')).toBeInTheDocument();expect(screen.getByText('TODAY30')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Dùng mã TODAY20'})).toBeDisabled();
  expect(api.updateAdminLoginNotice).not.toHaveBeenCalled();
});

it('loads without enabling or saving and keeps the agreed login frequency visible',async()=>{
  render(<AdminLoginNotice/>);
  expect(await screen.findByLabelText('Bật lời chào sau đăng nhập')).not.toBeChecked();
  expect(screen.getByText(/Mỗi lần đăng nhập hiện một lần/)).toBeInTheDocument();
  expect(api.updateAdminLoginNotice).not.toHaveBeenCalled();
});
it('saves the selected event coupon and year without enabling the master switch',async()=>{
  render(<AdminLoginNotice/>);
  fireEvent.change(await screen.findByLabelText('Mẫu lời chào'),{target:{value:'christmas'}});
  await screen.findByRole('option',{name:'REAL10 · Coupon fixture'});
  fireEvent.change(screen.getByLabelText('Mã giảm giá đi kèm'),{target:{value:'19'}});
  fireEvent.change(screen.getByLabelText('Năm áp dụng mã cho sự kiện'),{target:{value:'2027'}});
  fireEvent.change(screen.getByLabelText('Tiêu đề lời chào'),{target:{value:'Noel ưu đãi'}});
  fireEvent.click(screen.getByRole('button',{name:'Lưu lời chào và sự kiện'}));
  await waitFor(()=>expect(api.updateAdminLoginNotice).toHaveBeenCalledWith(expect.objectContaining({enabled:false,events:expect.objectContaining({christmas:expect.objectContaining({coupon_id:19,coupon_year:2027,title:'Noel ưu đãi'})})})));
});
it('previews the unsaved draft without saving or navigating and can simulate an unavailable coupon',async()=>{
  vi.mocked(api.previewAdminLoginNotice).mockResolvedValue({success:true,notice:{id:'preview',revision:1,theme:null,...template,coupon:null,valid_until:null}} as any);
  render(<AdminLoginNotice/>);
  fireEvent.change(await screen.findByLabelText('Tiêu đề lời chào'),{target:{value:'Draft title'}});
  fireEvent.change(screen.getByLabelText('Tình huống mã khi xem thử'),{target:{value:'unavailable'}});
  fireEvent.click(screen.getByRole('button',{name:'Xem thử lời chào'}));
  await screen.findByText('Bản xem thử — không gửi thông báo thật');
  expect(api.previewAdminLoginNotice).toHaveBeenCalledWith(expect.objectContaining({config:expect.objectContaining({ordinary:expect.objectContaining({title:'Draft title'})}),scene:'ordinary',coupon_scenario:'unavailable'}));
  expect(api.updateAdminLoginNotice).not.toHaveBeenCalled();
  expect(screen.getByRole('button',{name:'Khám phá dịch vụ'})).toBeDisabled();
});
it('shows a load error and retries without exposing an editable empty config',async()=>{
  vi.mocked(api.getAdminLoginNotice).mockRejectedValueOnce(new Error('Service unavailable'));
  render(<AdminLoginNotice/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable');
  expect(screen.queryByLabelText('Tiêu đề lời chào')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Thử tải lại lời chào'}));
  await screen.findByLabelText('Tiêu đề lời chào');
});
it('preserves unsaved edits when refreshing and can restore the latest saved config',async()=>{
  render(<AdminLoginNotice/>);
  fireEvent.change(await screen.findByLabelText('Tiêu đề lời chào'),{target:{value:'Unsaved title'}});
  vi.mocked(api.getAdminLoginNotice).mockResolvedValue({success:true,config:{...config,revision:3,ordinary:{...template,title:'Updated on server'}}} as any);
  fireEvent.click(screen.getByRole('button',{name:'Làm mới cấu hình lời chào'}));
  await screen.findByText(/Phiên bản đã lưu: 3/);
  expect(screen.getByLabelText('Tiêu đề lời chào')).toHaveValue('Unsaved title');
  fireEvent.click(screen.getByRole('button',{name:'Khôi phục lời chào đã lưu'}));
  expect(screen.getByLabelText('Tiêu đề lời chào')).toHaveValue('Updated on server');
});
it('ignores a late preview result after changing the draft',async()=>{
  let resolve!:(value:any)=>void;
  vi.mocked(api.previewAdminLoginNotice).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  render(<AdminLoginNotice/>);
  fireEvent.click(await screen.findByRole('button',{name:'Xem thử lời chào'}));
  fireEvent.change(screen.getByLabelText('Tiêu đề lời chào'),{target:{value:'New draft'}});
  await act(async()=>resolve({success:true,notice:{id:'old',revision:1,theme:null,...template,title:'Old preview',coupon:null,valid_until:null}}));
  expect(screen.queryByText('Old preview')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Xem thử lời chào'})).toBeEnabled();
});
it('saves manual schedule using device time and clears a removed boundary',async()=>{
  render(<AdminLoginNotice/>);
  fireEvent.change(await screen.findByLabelText('Mẫu lời chào'),{target:{value:'manual'}});
  fireEvent.change(screen.getByLabelText('Bắt đầu ưu tiên (giờ trên thiết bị)'),{target:{value:'2027-01-02T09:30'}});
  fireEvent.change(screen.getByLabelText('Kết thúc ưu tiên (giờ trên thiết bị)'),{target:{value:'2027-01-04T09:30'}});
  fireEvent.change(screen.getByLabelText('Kết thúc ưu tiên (giờ trên thiết bị)'),{target:{value:''}});
  fireEvent.click(screen.getByRole('button',{name:'Lưu lời chào và sự kiện'}));
  await waitFor(()=>expect(api.updateAdminLoginNotice).toHaveBeenCalledWith(expect.objectContaining({manual:expect.objectContaining({start_at:new Date('2027-01-02T09:30').toISOString(),end_at:null})})));
});
