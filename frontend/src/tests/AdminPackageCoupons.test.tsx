import React from 'react';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {AdminCoupons} from '../pages/admin/AdminCoupons';
import {OverlayProvider} from '../context/OverlayContext';
import * as admin from '../api/adminEndpoints';
import {fetchAdminCouponTargets} from '../features/packageCoupons/api';
vi.mock('../api/adminEndpoints');
vi.mock('../features/packageCoupons/api');
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(admin.fetchAdminCoupons).mockResolvedValue({success:true,items:[],pagination:{pages:1,total:0}} as any);
  vi.mocked(admin.fetchAdminPlans).mockResolvedValue({success:true,plans:[]} as any);
  vi.mocked(admin.createAdminCoupon).mockResolvedValue({success:true,coupon:{}} as any);
  vi.mocked(fetchAdminCouponTargets).mockResolvedValue({success:true,plans:[{id:7,name:'Pro năm',price_vnd:100000,price_coin:100}],
    products:[{plan_code:'gold-1m',name:'Gold tháng',product_type:'locket',price_vnd:15000,price_coin:15},
      {plan_code:'netflix-1m',name:'Netflix tháng',product_type:'netflix',price_vnd:30000,price_coin:30}]});
});
afterEach(cleanup);
it.each([
  [0, 0, 0, false],
  [1, 0, 0, true],
  [0, 1, 0, true],
  [0, 0, 1, true],
])('checks delete eligibility for history counts %i/%i/%i', async (reserved, redeemed, released, blocked) => {
  vi.mocked(admin.fetchAdminCoupons).mockResolvedValue({
    success: true,
    items: [{ id: 1, code: 'TEST', reserved_count: reserved, redeemed_count: redeemed, released_count: released }],
    pagination: { pages: 1, total: 1 },
  } as any);
  render(<OverlayProvider><AdminCoupons/></OverlayProvider>);
  const button = await screen.findByRole('button', { name: 'Xóa mã' });
  if (blocked) {
    expect(button).toBeDisabled();
    expect(screen.getByText(/Mã có lịch sử/)).toBeInTheDocument();
  } else {
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Xác nhận xóa' })).toBeEnabled();
  }
});
async function open(){render(<OverlayProvider><AdminCoupons/></OverlayProvider>);fireEvent.click(await screen.findByRole('button',{name:'Thêm mã mới'}));}
function fill(){fireEvent.change(screen.getByLabelText(/Mã giảm giá \(Code\)/),{target:{value:'TARGET10'}});fireEvent.change(screen.getByLabelText(/Tên chương trình/),{target:{value:'Ưu đãi riêng'}});}
it('lets admin select Pro, Gold and Netflix targets and publishes a once-per-account code',async()=>{
  await open();
  fireEvent.click(await screen.findByLabelText('Pro năm'));
  fireEvent.click(screen.getByLabelText('Gold tháng'));
  fireEvent.click(screen.getByLabelText('Netflix tháng'));
  expect(screen.getByLabelText('Hiện mã ngay tại gói được chọn')).toBeChecked();
  fill();fireEvent.click(screen.getByRole('button',{name:'Tạo mã ngay'}));
  await waitFor(()=>expect(admin.createAdminCoupon).toHaveBeenCalledWith(expect.objectContaining({
    plan_ids:[7],product_codes:['gold-1m','netflix-1m'],show_on_catalog:true,usage_limit_per_user:1})));
});
it('requires an explicit package when publishing a coupon',async()=>{
  await open();fill();fireEvent.click(screen.getByRole('button',{name:'Tạo mã ngay'}));
  expect(await screen.findByText('Chọn ít nhất một gói để hiển thị mã giảm giá.')).toBeInTheDocument();
  expect(admin.createAdminCoupon).not.toHaveBeenCalled();
});
