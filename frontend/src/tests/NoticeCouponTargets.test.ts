import {beforeEach,expect,it} from 'vitest';
import {readPendingOffer,savePendingOffer,offerDestinations} from '../features/loginNotice/offer';
const coupon={id:3,code:'GOLD20',name:'Gold offer',discount_type:'percent' as const,discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[],eligible_products:[{plan_code:'gold-1m',product_type:'locket' as const,name:'Gold tháng'}]};
beforeEach(()=>sessionStorage.clear());
it('stores a product-only offer owned by the account and preserves the chosen group',()=>{
  savePendingOffer(7,coupon,'locket');
  expect(readPendingOffer(7)?.products).toEqual(coupon.eligible_products);
  expect(readPendingOffer(8)).toBeNull();
  expect(offerDestinations(coupon)).toEqual([{kind:'locket',label:'Locket Gold',url:'/dashboard?tab=locket'}]);
});
it('supports old stored Pro offers and rejects malformed or expired product metadata',()=>{
  sessionStorage.setItem('login-notice:pending-offer',JSON.stringify({userId:7,code:'OLD20',planIds:[91],expiresAt:null}));
  expect(readPendingOffer(7)?.planIds).toEqual([91]);
  savePendingOffer(7,{...coupon,ends_at:Date.now()/1000-1},'locket');
  expect(readPendingOffer(7)).toBeNull();
  sessionStorage.setItem('login-notice:pending-offer',JSON.stringify({userId:7,code:'OLD20',planIds:[],products:[{plan_code:'x',product_type:'invalid'}],expiresAt:null}));
  expect(readPendingOffer(7)).toBeNull();
});
it('offers explicit destinations for a coupon spanning all three groups',()=>{
  expect(offerDestinations({...coupon,eligible_plan_ids:[91],eligible_products:[...coupon.eligible_products,{plan_code:'1m',product_type:'netflix',name:'Netflix tháng'}]}).map(item=>item.kind)).toEqual(['pro','locket','netflix']);
});
