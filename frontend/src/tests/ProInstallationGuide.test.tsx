import React from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ActivationOrderDetails} from '../pages/dashboard/ActivationOrderDetails';
import {OverlayProvider} from '../context/OverlayContext';
import type {ActivationOrder} from '../types/api';

vi.mock('../api/endpoints', () => ({fetchPlatformConfig: vi.fn().mockResolvedValue({success:true,dns:{}}),
  createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn()}));
const pro: ActivationOrder = {id:901,user_id:1,plan_name_snapshot:'Pro test',product_id_snapshot:'pro-test',
  duration_days_snapshot:365,price_vnd_snapshot:100000,price_coin_snapshot:100,payment_method:'coin',platform:'ios',
  locket_username:'buyer',fulfillment_mode_snapshot:'manual_contact',activation_provider_snapshot:'manual_locket_pro',
  status:'paid',created_at:1,updated_at:1};
const show = async (changes:Partial<ActivationOrder>={}) => {
  let view!: ReturnType<typeof render>;
  await act(async()=> {view=render(<OverlayProvider><ActivationOrderDetails selectedOrder={{...pro,...changes}} onClose={()=>{}} /></OverlayProvider>);});
  return view;
};
afterEach(cleanup);

it.each(['paid','processing','completed'] as const)('explains admin link delivery and four iPhone steps for %s Pro', async status => {
  await show({status});
  expect(screen.getByText(/Admin.*cấp link tải\/cài đặt.*Zalo\/Facebook/i)).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Hướng dẫn cài đặt Locket Gold Pro trên iPhone'})).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Mở link admin cấp bằng Safari'})).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Cài đặt hồ sơ cấu hình'})).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Bật tin cậy chứng chỉ'})).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Xóa app Locket rồi tải lại'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Mở link admin cấp bằng Safari'})).toHaveAttribute('aria-expanded','true');
  fireEvent.click(screen.getByRole('button',{name:'Bật tin cậy chứng chỉ'}));
  expect(screen.getByText('Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Mở link admin cấp bằng Safari'})).toHaveAttribute('aria-expanded','false');
  fireEvent.click(screen.getByRole('button',{name:'Xóa app Locket rồi tải lại'}));
  expect(screen.getByText(/chắc chắn bạn đăng nhập lại được tài khoản trước khi xóa/)).toBeVisible();
  expect(screen.queryByRole('link',{name:/Tải Cấu Hình DNS/i})).not.toBeInTheDocument();
});
it.each(['awaiting_payment','cancelled','refunded','failed'] as const)('does not offer installation for %s Pro', async status => {
  await show({status});
  expect(screen.queryByRole('heading',{name:'Hướng dẫn cài đặt Locket Gold Pro trên iPhone'})).not.toBeInTheDocument();
});
it('keeps these instructions specific to iOS Pro', async () => {
  const view=await show({platform:'android'});
  expect(screen.queryByRole('heading',{name:'Mở link admin cấp bằng Safari'})).not.toBeInTheDocument();
  view.unmount();
  await show({activation_provider_snapshot:'manual_locket'});
  expect(screen.queryByRole('heading',{name:'Hướng dẫn cài đặt Locket Gold Pro trên iPhone'})).not.toBeInTheDocument();
});
