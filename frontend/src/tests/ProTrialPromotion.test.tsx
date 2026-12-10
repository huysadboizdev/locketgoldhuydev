import React from 'react';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {PurchaseGuideProvider} from '../features/purchaseGuide/PurchaseGuideProvider';
import {GuideCompanion} from '../features/purchaseGuide/GuideCompanion';
import {trialPromotion} from './proTrialPromotionFixture';

function Location() {const location=useLocation();return <output data-testid="destination">{location.pathname}{location.search}</output>;}
const show=(trial=trialPromotion)=>render(<MemoryRouter initialEntries={['/dashboard']}><OverlayProvider>
  <PurchaseGuideProvider scope="user:7"><GuideCompanion authenticated trialPromotion={trial}/><Location/></PurchaseGuideProvider>
</OverlayProvider></MemoryRouter>);
beforeEach(()=>localStorage.clear());
afterEach(cleanup);

it('announces the actual remaining free slots in the fairy greeting and opens Pro without purchasing',async()=>{
  show();
  const greeting=await screen.findByRole('dialog',{name:'Mình hướng dẫn bạn dùng trang nhé!'});
  expect(within(greeting).getByText('Hôm nay còn 2/2 suất dùng thử Pro miễn phí')).toBeInTheDocument();
  fireEvent.click(within(greeting).getByRole('button',{name:'Xem gói dùng thử'}));
  await waitFor(()=>expect(screen.getByTestId('destination')).toHaveTextContent('/dashboard?tab=wizard&service=pro'));
});

it('keeps the offer in the fairy menu with the live count after closing the greeting',async()=>{
  show({...trialPromotion,free_remaining:1});
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button',{name:'Đóng tinh linh'}));
  fireEvent.click(screen.getByRole('button',{name:'Mở tinh linh hướng dẫn'}));
  expect(within(screen.getByRole('dialog')).getByText('Hôm nay còn 1/2 suất dùng thử Pro miễn phí')).toBeInTheDocument();
});

it.each([
  {...trialPromotion,used:true,eligible:false},
  {...trialPromotion,pending:true,eligible:false},
  {...trialPromotion,free_remaining:0},
  {...trialPromotion,available_plan_ids:[]},
])('does not advertise an unavailable trial',async trial=>{
  show(trial);
  await screen.findByRole('dialog');
  expect(screen.queryByRole('button',{name:'Xem gói dùng thử'})).not.toBeInTheDocument();
});
