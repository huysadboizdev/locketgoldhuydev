import React from 'react';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {PlanCatalog} from '../pages/dashboard/PlanCatalog';
import {OverlayProvider} from '../context/OverlayContext';
import type {PlanItem} from '../types/api';
const features=['Quay video 30 giây có mic','Up ảnh, video từ bộ sưu tập','Khung widget tự chọn','Photobooth miễn phí','Filter AI 2 lượt/ngày',
  'Quà tặng kèm theo','Tặng Spotify Premium','Tặng YouTube Premium','Tặng SoundCloud Go+','Tặng Wink VIP','Tặng Meitu VIP','Ghi chú riêng của admin'];
const pro={id:9,name:'Pro do admin nhập',slug:'fixture',duration_days:47,price_vnd:123000,price_coin:123,supported_platforms:'ios',
  activation_provider:'manual_locket_pro',ios_fulfillment_mode:'manual_contact',features,inventory_status:'in_stock',is_popular:1} as PlanItem;
const show=(plan=pro,blocked=false)=>{const select=vi.fn();render(<OverlayProvider><PlanCatalog plans={[plan]} isLoading={false} onSelectPlan={select}
  keyCatalog={blocked?{products:[],busyPlan:null,disabled:true,enabled:true,onBuy:vi.fn()} as any:undefined}/></OverlayProvider>);return select;};
afterEach(cleanup);
it('keeps all real Pro benefits and local app icons available in the card',()=>{
  show();const card=screen.getByRole('button',{name:/Xem chi tiết gói Pro do admin nhập/}).closest('article')!;
  for(const feature of features.filter(line=>line!=='Quà tặng kèm theo'))expect(within(card).getByText(feature)).toBeInTheDocument();
  for(const name of ['Spotify','YouTube','SoundCloud','Wink','Meitu'])expect(within(card).getByRole('img',{name})).toBeInTheDocument();
  expect(within(card).getByText('+5 App')).toBeInTheDocument();
  expect(within(card).getByText('123.000 VNĐ')).toBeInTheDocument();expect(within(card).getByText('47 ngày')).toBeInTheDocument();
  expect(within(card).queryByText(/quyền lợi khác/)).not.toBeInTheDocument();
  expect(within(card).getByText('Nâng cấp ngay')).toBeInTheDocument();
});
it('expands and collapses all card benefits without opening purchase details',()=>{
  const select=show();
  const toggle=screen.getByRole('button',{name:/Xem quyền lợi và quà tặng/});
  expect(toggle).toHaveAttribute('aria-expanded','false');
  const content=document.getElementById(toggle.getAttribute('aria-controls')!);
  expect(content).not.toBeNull();
  fireEvent.keyDown(toggle,{key:'Enter'});
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded','true');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  for(const feature of features.filter(line=>line!=='Quà tặng kèm theo'))expect(within(content!).getByText(feature)).toBeInTheDocument();
  fireEvent.keyDown(toggle,{key:' '});
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded','false');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:/Xem chi tiết gói Pro do admin nhập/}));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
it('does not invent gifts, free pricing or popularity for an empty admin plan',()=>{
  show({...pro,features:[],is_popular:0});
  expect(screen.queryByRole('img',{name:'Spotify'})).not.toBeInTheDocument();
  expect(screen.queryByText(/Quà tặng kèm theo/)).not.toBeInTheDocument();
  expect(screen.queryByText('Miễn phí')).not.toBeInTheDocument();
  expect(screen.queryByText('Phổ biến nhất')).not.toBeInTheDocument();
});
it('only groups included apps and preserves custom or negative feature text',()=>{
  show({...pro,features:['Ghi chú riêng','Không tặng Spotify Premium','Tặng YouTube Premium','Tặng Wink VIP']});
  expect(screen.queryByRole('img',{name:'Spotify'})).not.toBeInTheDocument();
  expect(screen.queryByRole('img',{name:'SoundCloud'})).not.toBeInTheDocument();
  expect(screen.getByText('+2 App')).toBeInTheDocument();
  expect(screen.getByText('Không tặng Spotify Premium')).toBeInTheDocument();
  expect(screen.getByText('Ghi chú riêng')).toBeInTheDocument();
});
it('opens the original confirmation details and uses the same app list there',()=>{
  const select=show();fireEvent.click(screen.getByRole('button',{name:/Xem chi tiết gói Pro do admin nhập/}));
  const dialog=screen.getByRole('dialog');for(const name of ['Spotify','YouTube','SoundCloud','Wink','Meitu'])expect(within(dialog).getByRole('img',{name})).toBeInTheDocument();
  expect(within(dialog).getByText('Toàn bộ quyền lợi gói cước (11)')).toBeInTheDocument();
  expect(select).not.toHaveBeenCalled();fireEvent.click(within(dialog).getByRole('button',{name:/chọn gói này/i}));expect(select).toHaveBeenCalledWith(pro);
});
it('does not open a Pro purchase while a key purchase is blocked',()=>{
  show(pro,true);fireEvent.click(screen.getByRole('button',{name:/Xem chi tiết gói Pro do admin nhập/}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
