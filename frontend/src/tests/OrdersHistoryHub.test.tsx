import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {OrdersView} from '../pages/dashboard/OrdersView';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {OverlayProvider} from '../context/OverlayContext';
import {fetchOrderHistory, fetchOrderDetail, fetchPlatformConfig} from '../api/endpoints';
import {fetchSpotifyOrders} from '../api/spotify';
import * as api from '../api/netflix';
import type {ActivationOrder} from '../types/api';
import {deferred, history, order, payment, setupNetflixMocks} from './netflixTestSupport';

vi.mock('../api/endpoints', () => ({fetchOrderHistory: vi.fn(), fetchOrderDetail: vi.fn(), fetchUserOrders: vi.fn().mockResolvedValue({success:true,items:[],pagination:{total:0}}),
  fetchPlatformConfig: vi.fn(), createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn()}));
vi.mock('../api/spotify', () => ({fetchSpotifyOrders: vi.fn()}));
vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
const manual: ActivationOrder = {id: 123, user_id: 1, plan_name_snapshot: 'Manual Pro history', product_id_snapshot: 'pro',
  duration_days_snapshot: 365, price_vnd_snapshot: 100000, price_coin_snapshot: 100, payment_method: 'coin', platform: 'ios',
  locket_username: 'manual-buyer', fulfillment_mode_snapshot: 'manual_contact', activation_provider_snapshot: 'manual_locket_pro',
  status: 'paid', created_at: 1, updated_at: 1};
const netflix = {...order, product_type: 'netflix' as const, status: 'completed' as const};
const gold = {...order, id: 124, product_type: 'locket' as const, order_code: 'LK-OWNED', plan_name_snapshot: 'Locket key history', status: 'completed' as const};
const entries = [{source:'key' as const,service:'netflix' as const,order:netflix},
  {source:'key' as const,service:'locket' as const,order:gold}, {source:'activation' as const,service:'locket' as const,order:manual}];
const list = (items = entries, total = items.length) => ({success: true, items, pagination: {total, limit:20,offset:0,has_more:total>20}});
beforeEach(() => {
  setupNetflixMocks();
  vi.mocked(fetchPlatformConfig).mockResolvedValue({success: true, dns: {}} as Awaited<ReturnType<typeof fetchPlatformConfig>>);
  vi.mocked(fetchOrderDetail).mockResolvedValue({success:true,order:manual,queue:null});
  vi.mocked(fetchOrderHistory).mockImplementation((_limit, _offset, service) => Promise.resolve(list(entries.filter(item=>!service||service==='all'||item.service===service))));
  vi.mocked(api.fetchNetflixOrder).mockImplementation(id => Promise.resolve({success: true,
    order: {...(id === gold.id ? gold : netflix), key: id === gold.id ? 'OWNED-LOCKET-KEY' : 'OWNED-NETFLIX-KEY'}}));
});
afterEach(() => {cleanup(); vi.useRealTimers();});
const renderHub = () => render(<OverlayProvider><OrdersView /></OverlayProvider>);

it('shows all Netflix and Locket orders in one table and one pager without Spotify', async () => {
  renderHub();
  await screen.findByText('Manual Pro history');
  expect(screen.getByText(netflix.plan_name_snapshot)).toBeInTheDocument();
  expect(screen.getByText(gold.plan_name_snapshot)).toBeInTheDocument();
  expect(screen.getAllByRole('table')).toHaveLength(1);
  expect(screen.getAllByRole('navigation', {name:'Phân trang đơn hàng'})).toHaveLength(1);
  expect(screen.queryByRole('button', {name:'Spotify Premium'})).not.toBeInTheDocument();
  expect(fetchSpotifyOrders).not.toHaveBeenCalled();
  expect(api.fetchNetflixOrders).not.toHaveBeenCalled();
  expect(api.fetchNetflixProducts).not.toHaveBeenCalled();
});

it('labels a free Locket referral key as a reward instead of a Coin purchase', async () => {
  vi.mocked(fetchOrderHistory).mockResolvedValue(list([{source:'key',service:'locket',order:{...gold,
    funding_source:'referral',referral_redemption_id:4,coin_amount:0,amount_vnd:0}}] as typeof entries));
  renderHub();
  expect(await screen.findByText('Thưởng giới thiệu · Miễn phí')).toBeInTheDocument();
  expect(screen.queryByText('0 Coin')).not.toBeInTheDocument();
});

it('filters the unified query and resets global pagination locally', async () => {
  renderHub();
  await screen.findByText('Manual Pro history');
  fireEvent.click(screen.getByRole('button', {name:'Netflix'}));
  await waitFor(()=>expect(fetchOrderHistory).toHaveBeenLastCalledWith(5,0,'netflix'));
  await waitFor(()=>expect(screen.queryByText('Manual Pro history')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', {name:'Locket Gold'}));
  await screen.findByText('Manual Pro history');
  expect(fetchOrderHistory).toHaveBeenLastCalledWith(5,0,'locket');
  expect(screen.queryByText(netflix.plan_name_snapshot)).not.toBeInTheDocument();
});

it('uses one global count and page offset for mixed orders', async () => {
  vi.mocked(fetchOrderHistory).mockResolvedValue(list(entries,45));
  renderHub();
  await screen.findByText('Trang 1/9 · 45 đơn');
  fireEvent.click(screen.getByRole('button',{name:'Trang sau'}));
  await waitFor(()=>expect(fetchOrderHistory).toHaveBeenLastCalledWith(5,5,'all'));
  fireEvent.click(screen.getByRole('button',{name:'Netflix'}));
  await waitFor(()=>expect(fetchOrderHistory).toHaveBeenLastCalledWith(5,0,'netflix'));
});

it('opens manual and key details through the correct source even when numeric IDs match', async () => {
  renderHub();
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn #123'}));
  const modal = await screen.findByRole('dialog');
  expect(modal).toHaveTextContent('manual-buyer');
  await waitFor(()=>expect(fetchOrderDetail).toHaveBeenCalledWith(123));
  fireEvent.click(screen.getByRole('button',{name:'Đóng'}));
  fireEvent.click(screen.getByRole('button',{name:'Xem đơn NF-TEST123'}));
  await screen.findByText('OWNED-NETFLIX-KEY');
  expect(api.fetchNetflixOrder).toHaveBeenCalledWith(123);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByRole('button',{name:'Sao chép và mở Netflix'})).toBeInTheDocument();
});

it('restores selected key QR without loading a second history or the catalog', async () => {
  const pending = {...gold,status:'awaiting_payment' as const,payment_method:'qr' as const,payment};
  vi.mocked(fetchOrderHistory).mockResolvedValue(list([{source:'key',service:'locket',order:pending}]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success:true,order:pending});
  renderHub();
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn LK-OWNED'}));
  await screen.findByRole('heading',{name:'Thanh toán VietQR'});
  expect(screen.getByText(payment.transfer_code)).toBeInTheDocument();
  expect(api.fetchNetflixOrders).not.toHaveBeenCalled();
  expect(api.fetchNetflixProducts).not.toHaveBeenCalled();
  expect(api.createNetflixPayment).not.toHaveBeenCalled();
});

it('ignores an old global page response after changing service', async () => {
  const slow = deferred<Awaited<ReturnType<typeof fetchOrderHistory>>>();
  vi.mocked(fetchOrderHistory).mockImplementation((_limit,offset,service)=>offset?slow.promise:Promise.resolve(list(service==='netflix'?[entries[0]]:entries, service==='netflix'?1:45)));
  renderHub();
  await screen.findByText('Trang 1/9 · 45 đơn');
  fireEvent.click(screen.getByRole('button',{name:'Trang sau'}));
  fireEvent.click(screen.getByRole('button',{name:'Netflix'}));
  await screen.findByText('Trang 1/1 · 1 đơn');
  await act(async()=>slow.resolve(list(entries,45)));
  expect(screen.getByText('Trang 1/1 · 1 đơn')).toBeInTheDocument();
  expect(screen.queryByText('Manual Pro history')).not.toBeInTheDocument();
});

it('refreshes selected completed-key detail after a temporary read failure', async () => {
  vi.mocked(api.fetchNetflixOrder).mockRejectedValueOnce(new Error('temporary detail failure'))
    .mockResolvedValue({success:true,order:{...netflix,key:'RECOVERED-NETFLIX-KEY'}});
  renderHub();
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn NF-TEST123'}));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'Làm mới chi tiết'}));
  await screen.findByText('RECOVERED-NETFLIX-KEY');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('links storefront history to Orders while retaining the active checkout panel', async () => {
  const go=vi.fn();
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([{...gold,status:'awaiting_payment',payment_method:'qr',payment}]));
  render(<NetflixStore productType="locket" onBalanceChanged={vi.fn()} onGoToOrders={go}/>);
  await screen.findByRole('heading',{name:'Thanh toán VietQR'});
  expect(screen.queryByRole('heading',{name:'Lịch sử đơn Locket Gold'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Xem tất cả đơn hàng'}));
  expect(go).toHaveBeenCalledOnce();
});

it('restores pending QR when retrying a failed initial detail load', async () => {
  const pending = {...gold,status:'awaiting_payment' as const,payment_method:'qr' as const,payment};
  vi.mocked(fetchOrderHistory).mockResolvedValue(list([{source:'key',service:'locket',order:pending}]));
  vi.mocked(api.fetchNetflixOrder).mockRejectedValueOnce(new Error('temporary failure')).mockResolvedValue({success:true,order:pending});
  renderHub();
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn LK-OWNED'}));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'Làm mới chi tiết'}));
  await screen.findByRole('heading',{name:'Thanh toán VietQR'});
  expect(screen.getByText(payment.transfer_code)).toBeInTheDocument();
});

it('keeps newer completed manual history when an older detail response arrives late', async () => {
  vi.useFakeTimers();
  const slow = deferred<Awaited<ReturnType<typeof fetchOrderDetail>>>();
  vi.mocked(fetchOrderDetail).mockReturnValue(slow.promise);
  vi.mocked(fetchOrderHistory).mockResolvedValue(list([entries[2]]));
  await act(async()=>{renderHub();});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xem đơn #123'}));});
  vi.mocked(fetchOrderHistory).mockResolvedValue(list([{source:'activation',service:'locket',order:{...manual,status:'completed',updated_at:2}}]));
  await act(async()=>{await vi.advanceTimersByTimeAsync(8000);});
  expect(screen.getByRole('dialog')).toHaveTextContent('Admin đã xác nhận gửi link DNS');
  await act(async()=>slow.resolve({success:true,order:manual,queue:null}));
  expect(screen.getByRole('dialog')).toHaveTextContent('Admin đã xác nhận gửi link DNS');
});


it('resets to page one at the chosen size and ignores the previous size response', async () => {
  const slow = deferred<Awaited<ReturnType<typeof fetchOrderHistory>>>();
  vi.mocked(fetchOrderHistory).mockImplementation((limit, offset) => offset ? slow.promise : Promise.resolve(list(limit === 10 ? [entries[0]] : entries, 45)));
  renderHub();
  await screen.findByText('Trang 1/9 · 45 đơn');
  expect(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'})).toHaveValue('5');
  fireEvent.click(screen.getByRole('button', {name: 'Trang sau'}));
  fireEvent.change(screen.getByRole('combobox', {name: 'Số dòng mỗi trang'}), {target: {value: '10'}});
  await waitFor(() => expect(fetchOrderHistory).toHaveBeenLastCalledWith(10, 0, 'all'));
  await screen.findByText('Trang 1/5 · 45 đơn');
  await act(async () => slow.resolve(list(entries, 99)));
  expect(screen.getByText('Trang 1/5 · 45 đơn')).toBeInTheDocument();
  expect(screen.queryByText('Manual Pro history')).not.toBeInTheDocument();
});
