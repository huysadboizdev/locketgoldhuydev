import React from 'react';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {PlanCatalog} from '../pages/dashboard/PlanCatalog';
import {apiClient,ApiError} from '../api/client';
import * as keyApi from '../api/netflix';
import {fetchPackageCouponOffers,validateProductCoupon} from '../features/packageCoupons/api';
vi.mock('../api/client',async original=>({...await original<typeof import('../api/client')>(),apiClient:vi.fn()}));
vi.mock('../api/netflix');
vi.mock('../features/packageCoupons/api');
const offer={coupon_id:3,code:'ONLYONCE',name:'Ưu đãi',target_type:'key' as const,plan_code:'gold-1m',discount_type:'percent' as const,discount_value:5,
  original_vnd:100000,original_coin:100,discount_vnd:5000,discount_coin:5,final_vnd:95000,final_coin:95,ends_at:null};
const product={plan:'gold-1m',product:'locket' as const,name:'Gold tháng',months:1,price:100000,stock:5,available:true};
const order={id:21,order_code:'TEST21',plan_code:product.plan,plan_name_snapshot:product.name,product_type:'locket',months_snapshot:1,
  unit_price_vnd:100000,amount_vnd:95000,coin_amount:95,payment_method:'coin',status:'queued',created_at:1,updated_at:1} as any;
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(fetchPackageCouponOffers).mockResolvedValue({success:true,offers:[offer]});
  vi.mocked(validateProductCoupon).mockResolvedValue({success:true,valid:true,normalized_code:offer.code,...offer,show_on_catalog:true});
  vi.mocked(keyApi.fetchNetflixProducts).mockResolvedValue({success:true,data:{products:[product],currency:'VND',enabled:true}});
  vi.mocked(keyApi.fetchNetflixOrders).mockResolvedValue({success:true,items:[],total:0,limit:5,offset:0});
  vi.mocked(keyApi.fetchNetflixOrder).mockResolvedValue({success:true,order});
  vi.mocked(keyApi.purchaseNetflixWithCoin).mockResolvedValue({success:true,order,remaining_balance:5,idempotent:false});
  vi.mocked(apiClient).mockImplementation(async(_url,options)=>{
    const draft=JSON.parse(String(options?.body));
    return {success:true,review:{...draft,review_token:'coupon-review',expires_at:Date.now()/1000+180,server_time:Date.now()/1000,
      product:'locket',name:product.name,duration:{value:1,unit:'months'},fulfillment:'key_delivery',recipient:{label:'Nhận key',value:'buyer'},
      platform:null,contact:{zalo:null,facebook:null},features:[],notices:[],original_vnd:100000,discount_vnd:5000,total_vnd:95000,
      total_coin:95,balance_coin:100,balance_after_coin:5}} as any;
  });
});
afterEach(cleanup);
it('carries a selected Gold coupon through review and reuses it after a timeout',async()=>{
  vi.mocked(keyApi.purchaseNetflixWithCoin).mockRejectedValueOnce(new ApiError('Timeout',408));
  render(<OverlayProvider><NetflixStore {...{userId:1,productType:'locket',onBalanceChanged:vi.fn()} as any}/></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng mã ONLYONCE'}));
  await screen.findByRole('button',{name:'Dùng mã ONLYONCE',pressed:true});
  fireEvent.click(screen.getByRole('button',{name:'Mua bằng Coin'}));
  const dialog=await screen.findByRole('dialog',{name:/kiểm tra.*gói/i});
  expect(apiClient).toHaveBeenCalledWith('/api/checkout/review',expect.objectContaining({body:expect.stringContaining('"coupon_code":"ONLYONCE"')}));
  fireEvent.click(within(dialog).getByRole('button',{name:/Xác nhận mua.*95 Coin/i}));
  fireEvent.click(await screen.findByRole('button',{name:'Thử lại đơn đang chờ xác nhận'}));
  await waitFor(()=>expect(keyApi.purchaseNetflixWithCoin).toHaveBeenCalledTimes(2));
  expect(vi.mocked(keyApi.purchaseNetflixWithCoin).mock.calls[0]).toEqual(vi.mocked(keyApi.purchaseNetflixWithCoin).mock.calls[1]);
  expect(keyApi.purchaseNetflixWithCoin).toHaveBeenLastCalledWith('gold-1m',expect.any(String),'coupon-review','ONLYONCE');
});
it('carries a Pro coupon from its card through the package detail confirmation',async()=>{
  vi.mocked(fetchPackageCouponOffers).mockResolvedValue({success:true,offers:[{...offer,target_type:'plan',plan_id:7}]});
  const plan={id:7,name:'Pro năm',duration_days:365,price_vnd:100000,price_coin:100,activation_provider:'manual_locket_pro',features:[]} as any;
  const onSelectPlan=vi.fn();
  render(<OverlayProvider><PlanCatalog {...{plans:[plan],isLoading:false,onSelectPlan,couponUserId:1} as any}/></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng mã ONLYONCE'}));
  const dialog=screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('ONLYONCE');
  fireEvent.click(within(dialog).getByRole('button',{name:/Chọn gói này/i}));
  expect(onSelectPlan).toHaveBeenCalledWith(plan,'ONLYONCE');
});
it('carries a selected Gold coupon through QR review and reserves it on creation',async()=>{
  vi.mocked(keyApi.createNetflixPayment).mockResolvedValue({success:true,order:{...order,status:'awaiting_payment'},payment:{payment_id:2,payment_code:'QR2',transfer_code:'QR2',amount_vnd:95000,qr_url:'',status:'pending',expires_at:Date.now()/1000+600}});
  vi.mocked(fetchPackageCouponOffers).mockResolvedValueOnce({success:true,offers:[offer]}).mockResolvedValue({success:true,offers:[]});
  render(<OverlayProvider><NetflixStore userId={1} productType="locket" onBalanceChanged={vi.fn()}/></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng mã ONLYONCE'}));
  await screen.findByRole('button',{name:'Dùng mã ONLYONCE',pressed:true});
  fireEvent.click(screen.getByRole('button',{name:'VietQR'}));
  const dialog=await screen.findByRole('dialog',{name:/kiểm tra.*gói/i});
  expect(keyApi.createNetflixPayment).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button',{name:/Xác nhận tạo QR/i}));
  await waitFor(()=>expect(keyApi.createNetflixPayment).toHaveBeenCalledWith('gold-1m',expect.any(String),'coupon-review','ONLYONCE'));
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Dùng mã ONLYONCE'})).not.toBeInTheDocument());
});
it('notifies successful application only after a valid key coupon quote',async()=>{
  const applied=vi.fn();
  render(<OverlayProvider><NetflixStore {...{userId:1,productType:'locket',onBalanceChanged:vi.fn(),onCouponApplied:applied} as any}/></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Dùng mã ONLYONCE'}));
  await waitFor(()=>expect(applied).toHaveBeenCalledWith(expect.objectContaining({code:'ONLYONCE',discount_vnd:5000,final_vnd:95000})));
  expect(keyApi.purchaseNetflixWithCoin).not.toHaveBeenCalled();expect(keyApi.createNetflixPayment).not.toHaveBeenCalled();
});
