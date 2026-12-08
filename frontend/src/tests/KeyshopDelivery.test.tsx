import React from 'react';
import {act, cleanup, fireEvent, render, screen, within, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {NetflixStore} from '../pages/dashboard/NetflixStore';
import {OverlayProvider} from '../context/OverlayContext';
import {KeyDeliveryActions} from '../components/KeyDeliveryActions';
import * as api from '../api/netflix';
import {deferred, history, order, product, setupNetflixMocks} from './netflixTestSupport';

vi.mock('../api/netflix', () => ({fetchNetflixProducts: vi.fn(), fetchNetflixOrders: vi.fn(), fetchNetflixOrder: vi.fn(),
  purchaseNetflixWithCoin: vi.fn(), createNetflixPayment: vi.fn(), fetchNetflixPaymentStatus: vi.fn(), cancelNetflixPayment: vi.fn()}));
beforeEach(setupNetflixMocks);
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();});

async function delivered(productType?: 'locket' | 'netflix', key = 'OWNED +&?#/KEY') {
  const owned = {...order, status: 'completed' as const, product_type: productType, key,
    activation_url: 'https://untrusted.invalid/steal'};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([{...owned, key: undefined}]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: owned});
  render(<OverlayProvider><NetflixStore onBalanceChanged={vi.fn()} /></OverlayProvider>);
  fireEvent.click(await screen.findByRole('button', {name: /NF-TEST123/}));
  await screen.findByText(key);
  return key;
}

it('opens the trusted Locket prefill only after clicking the owned delivered order action', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
  const key = await delivered('locket');
  expect(open).not.toHaveBeenCalled();
  const action = screen.getByRole('link', {name: 'Kích hoạt Locket Gold'});
  expect(action).toHaveAttribute('href', `https://dichvuchat.com/?tab=locket&code=${encodeURIComponent(key)}`);
  expect(action).toHaveAttribute('target', '_blank');
  expect(action).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('button', {name:'Xem hướng dẫn'})).toBeInTheDocument();
  expect(screen.getByText(/Mã đã sẵn sàng/)).toBeInTheDocument();
  expect(screen.getByText(/Nhận mã chưa có nghĩa/)).toBeInTheDocument();
});

it('opens the Locket picture guide without navigation or claiming activation', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await delivered('locket');
  fireEvent.click(screen.getByRole('button', {name:'Xem hướng dẫn'}));
  const dialog=await screen.findByRole('dialog',{name:'Hướng dẫn kích hoạt Locket Gold'});
  expect(dialog).toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
});

it.each(['awaiting_payment','queued','processing','failed','cancelled','refunded','refund_pending','awaiting_reconciliation'])('never exposes Gold activation or its code for %s', status => {
  render(<OverlayProvider><KeyDeliveryActions order={{...order,product_type:'locket',status:status as typeof order.status,key:'UNDELIVERED-SECRET'}} /></OverlayProvider>);
  expect(screen.queryByText('UNDELIVERED-SECRET')).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Kích hoạt Locket Gold'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Xem hướng dẫn'})).not.toBeInTheDocument();
});

it('keeps manual key recovery available for Gold when clipboard access fails', async () => {
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn().mockRejectedValue(new Error('denied'))}});
  const key=await delivered('locket');
  const summary=screen.getByText('Mã và cách mở thủ công');
  summary.closest('details')!.open=true;
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Sao chép mã kích hoạt'}));});
  expect(await screen.findByRole('alert')).toHaveTextContent(/sao chép mã thủ công/);
  expect(screen.getByText(key)).toHaveClass('select-all');
  expect(screen.getByRole('link',{name:'Mở trang kích hoạt thủ công'})).toHaveAttribute('href','https://dichvuchat.com/?tab=locket');
});

it('does not carry clipboard results or an open guide into another order', async () => {
  const pending=deferred<void>();
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn(()=>pending.promise)}});
  const first={...order,status:'completed' as const,product_type:'locket' as const,key:'FIRST-KEY'};
  const second={...first,id:first.id+1,order_code:'LK-SECOND',key:'SECOND-KEY'};
  const view=render(<OverlayProvider><KeyDeliveryActions order={first} /></OverlayProvider>);
  screen.getByText('Mã và cách mở thủ công').closest('details')!.open=true;
  fireEvent.click(screen.getByRole('button',{name:'Sao chép mã kích hoạt'}));
  fireEvent.click(screen.getByRole('button',{name:'Xem hướng dẫn'}));
  view.rerender(<OverlayProvider><KeyDeliveryActions order={second} /></OverlayProvider>);
  await act(async()=>{pending.resolve();});
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Đã sao chép'})).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Kích hoạt Locket Gold'})).toHaveAttribute('href','https://dichvuchat.com/?tab=locket&code=SECOND-KEY');
  expect(screen.queryByText('FIRST-KEY')).not.toBeInTheDocument();
});

it('keeps an open guide stable through a same-order refresh', () => {
  const first={...order,status:'completed' as const,product_type:'locket' as const,key:'CURRENT-KEY'};
  const view=render(<OverlayProvider><KeyDeliveryActions order={first} /></OverlayProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Xem hướng dẫn'}));
  fireEvent.click(screen.getByRole('tab',{name:/2.*Tài khoản/}));
  view.rerender(<OverlayProvider><KeyDeliveryActions order={{...first,updated_at:first.updated_at+1}} /></OverlayProvider>);
  expect(screen.getByRole('tab',{name:/2.*Tài khoản/})).toHaveAttribute('aria-selected','true');
});
it('returns focus to the guide trigger even when a pointer click did not focus it natively', async () => {
  const first={...order,status:'completed' as const,product_type:'locket' as const,key:'CURRENT-KEY'};
  render(<OverlayProvider><KeyDeliveryActions order={first} /></OverlayProvider>);
  const trigger=screen.getByRole('button',{name:'Xem hướng dẫn'});
  fireEvent.click(trigger);
  fireEvent.keyDown(window,{key:'Escape'});
  await waitFor(()=>expect(trigger).toHaveFocus());
});

it('copies and opens historical Netflix orders from one click, with a separate manual path', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText}});
  const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
  const key = await delivered();
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: 'Sao chép và mở Netflix'}));});
  expect(writeText).toHaveBeenCalledWith(key);
  expect(open).toHaveBeenCalledWith('https://dichvuchat.com/?tab=netflix', '_blank', 'noopener,noreferrer');
  expect(screen.getByRole('button', {name: 'Đã sao chép'})).toBeInTheDocument();
  expect(screen.getByRole('link', {name: 'Mở trang nhập key'})).toHaveAttribute('href', 'https://dichvuchat.com/?tab=netflix');
});

it('keeps a selectable key and direct link usable when clipboard and popup fail', async () => {
  Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: vi.fn().mockRejectedValue(new Error('denied'))}});
  vi.spyOn(window, 'open').mockReturnValue(null);
  const key = await delivered('netflix');
  await act(async () => {fireEvent.click(screen.getByRole('button', {name: 'Sao chép và mở Netflix'}));});
  expect(screen.getByText(/sao chép key thủ công/)).toBeInTheDocument();
  expect(screen.getByText(/Nếu trang chưa mở/)).toBeInTheDocument();
  expect(screen.getByText(key)).toHaveClass('select-all');
  expect(screen.getByRole('link', {name: 'Mở trang nhập key'})).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('button', {name: 'Sao chép key'})).toBeEnabled();
});

it('starts copying Netflix before opening a tab and opens without waiting for clipboard completion', async () => {
  const events: string[] = [];
  const clipboardResult = deferred<void>();
  const writeText = vi.fn(() => {events.push('copy'); return clipboardResult.promise;});
  Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText}});
  vi.spyOn(window, 'open').mockImplementation(() => {events.push('open'); return {} as Window;});
  await delivered('netflix');

  fireEvent.click(screen.getByRole('button', {name: 'Sao chép và mở Netflix'}));

  expect(events).toEqual(['copy', 'open']);
  expect(screen.queryByRole('button', {name: 'Đã sao chép'})).not.toBeInTheDocument();
  await act(async () => {clipboardResult.resolve();});
  expect(screen.getByRole('button', {name: 'Đã sao chép'})).toBeInTheDocument();
});

it('identifies mixed catalog products and displays Locket duration in days', async () => {
  vi.mocked(api.fetchNetflixProducts).mockResolvedValue({success: true, data: {enabled: true, currency: 'VND', products: [product,
    {...product, product: 'locket', plan: 'locket-days', name: 'Gold key test', months: 0, duration_days: 7}]}});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  const card = (await screen.findByRole('heading', {name: 'Gold key test'})).closest('article')!;
  expect(within(card).getByText('Nâng cấp Locket Gold')).toBeInTheDocument();
  expect(within(card).getByText('7 ngày')).toBeInTheDocument();
  expect(screen.getByRole('heading', {name: 'Netflix & Locket Gold'})).toBeInTheDocument();
});

it('does not offer activation for undelivered orders even if a key field is present', async () => {
  const pending = {...order, key: 'NOT-DELIVERED'};
  vi.mocked(api.fetchNetflixOrders).mockResolvedValue(history([pending]));
  vi.mocked(api.fetchNetflixOrder).mockResolvedValue({success: true, order: pending});
  render(<NetflixStore onBalanceChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', {name: /NF-TEST123/}));
  await act(async () => {});
  expect(screen.queryByText('NOT-DELIVERED')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'Sao chép và mở Netflix'})).not.toBeInTheDocument();
});
