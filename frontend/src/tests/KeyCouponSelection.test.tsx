import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useKeyCouponSelection} from '../features/packageCoupons/useKeyCouponSelection';
import {validateProductCoupon} from '../features/packageCoupons/api';
import {savePendingOffer} from '../features/loginNotice/offer';
vi.mock('../features/packageCoupons/api');
const products=[{plan:'gold-1m',product:'locket' as const,name:'Gold',months:1,price:10000,stock:5,available:true}];
const quote={success:true,valid:true,coupon_id:3,code:'GOLD20',normalized_code:'GOLD20',discount_type:'percent' as const,discount_value:20,original_vnd:10000,original_coin:10,discount_vnd:2000,discount_coin:2,final_vnd:8000,final_coin:8,ends_at:null};
const applied=vi.fn();
function Harness({userId=7,items=products}:{userId?:number;items?:typeof products}) {const selection=useKeyCouponSelection(userId,'locket',items,true,applied);return <><button disabled={selection.checking} onClick={()=>void selection.select('gold-1m','GOLD20')}>Apply</button><p>{selection.selectedCoupons['gold-1m']}</p><output>{selection.error}</output><output data-testid="quotes">{selection.quotedOffers.length}</output></>;}
beforeEach(()=>{vi.resetAllMocks();sessionStorage.clear();vi.mocked(validateProductCoupon).mockResolvedValue(quote);});
afterEach(cleanup);
it('only notifies after a successful server quotation and blocks double selection',async()=>{
  let finish!:(value:typeof quote)=>void;
  vi.mocked(validateProductCoupon).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve as typeof finish;}));
  render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Apply'}));
  expect(screen.getByRole('button',{name:'Apply'})).toBeDisabled();expect(applied).not.toHaveBeenCalled();
  finish(quote);await screen.findByText('GOLD20');expect(applied).toHaveBeenCalledOnce();
});
it('does not notify success or select an unavailable code',async()=>{
  vi.mocked(validateProductCoupon).mockRejectedValue(new Error('Mã đã hết lượt'));
  render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Apply'}));
  await screen.findByText('Mã đã hết lượt');expect(applied).not.toHaveBeenCalled();expect(screen.queryByText('GOLD20')).not.toBeInTheDocument();
});
it('discards a slow validation from a previous account',async()=>{
  let finish!:(value:typeof quote)=>void;
  vi.mocked(validateProductCoupon).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve as typeof finish;}));
  const view=render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Apply'}));view.rerender(<Harness userId={8}/>);
  finish(quote);await waitFor(()=>expect(screen.getByRole('button',{name:'Apply'})).toBeEnabled());
  expect(applied).not.toHaveBeenCalled();expect(screen.queryByText('GOLD20')).not.toBeInTheDocument();
});
it('applies an account-owned private login offer without creating a purchase',async()=>{
  savePendingOffer(7,{id:3,code:'GOLD20',name:'Gold',discount_type:'percent',discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[],eligible_products:[{plan_code:'gold-1m',product_type:'locket',name:'Gold'}]},'locket');
  render(<Harness/>);await screen.findByText('GOLD20');expect(validateProductCoupon).toHaveBeenCalledWith('GOLD20','gold-1m');expect(applied).toHaveBeenCalledOnce();
});
it('shows multiple eligible private packages for selection without announcing the first price as applied',async()=>{
  savePendingOffer(7,{id:3,code:'GOLD20',name:'Gold',discount_type:'percent',discount_value:20,max_discount_vnd:null,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[],eligible_products:[{plan_code:'gold-1m',product_type:'locket',name:'Gold'},{plan_code:'gold-3m',product_type:'locket',name:'Gold quý'}]},'locket');
  render(<Harness items={[...products,{...products[0],plan:'gold-3m',months:3}]}/>);
  await waitFor(()=>expect(screen.getByTestId('quotes')).toHaveTextContent('2'));
  expect(screen.queryByText('GOLD20')).not.toBeInTheDocument();expect(applied).not.toHaveBeenCalled();
});
