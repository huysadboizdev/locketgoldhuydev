import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {usePackageCouponOffers} from '../features/packageCoupons/usePackageCouponOffers';
import {fetchPackageCouponOffers} from '../features/packageCoupons/api';
vi.mock('../features/packageCoupons/api');
const offer = {coupon_id: 1, code: 'ONCE', name: 'Ưu đãi', target_type: 'plan', plan_id: 7,
  original_vnd: 100000, original_coin: 100, discount_vnd: 10000, discount_coin: 10,
  final_vnd: 90000, final_coin: 90, discount_type: 'percent', discount_value: 10, ends_at: null} as const;
const reply = {success: true, offers: [offer]};
function Harness({userId}: {userId: number}) {const {offers}=usePackageCouponOffers(userId);return <p>{offers.map(item=>item.code).join(',')}</p>;}
beforeEach(()=>{vi.resetAllMocks();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('removes a used offer after a focus refresh', async () => {
  vi.mocked(fetchPackageCouponOffers).mockResolvedValueOnce(reply).mockResolvedValue({success:true,offers:[]});
  render(<Harness userId={1}/>);
  await screen.findByText('ONCE');
  fireEvent.focus(window);
  await waitFor(()=>expect(screen.queryByText('ONCE')).not.toBeInTheDocument());
});
it('ignores an old account response after the account changes', async () => {
  let finish!: (value: typeof reply) => void;
  vi.mocked(fetchPackageCouponOffers).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve as typeof finish;}))
    .mockResolvedValue({success:true,offers:[]});
  const view=render(<Harness userId={1}/>);
  view.rerender(<Harness userId={2}/>);
  finish(reply);
  await waitFor(()=>expect(fetchPackageCouponOffers).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('ONCE')).not.toBeInTheDocument();
});
