import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AdminPayments} from '../pages/admin/AdminPayments';
import {OverlayProvider} from '../context/OverlayContext';
import * as api from '../api/adminEndpoints';
import * as keys from '../api/netflix';
import {deferred} from './netflixTestSupport';

vi.mock('../api/adminEndpoints', () => ({fetchAdminTransactions:vi.fn(),fetchAdminKeyTransaction:vi.fn(),fetchAdminPayments:vi.fn(),manuallyConfirmAdminPayment:vi.fn(),rejectAdminPayment:vi.fn()}));
vi.mock('../api/netflix');
const bank = {source:'payment',id:19,payment_code:'PAY-19',transfer_code:'BANK-19',customer_username:'buyer',user_id:1,
  purpose:'wallet_topup',amount_vnd:20000,coin_amount:20,status:'pending',created_at:1};
const attempt = {...bank,id:77,payment_code:'QR-77',transfer_code:'QR77',purpose:'plan_purchase'};
const keyOrder = {id:19,order_code:'NF-KEY-19',user_id:1,username:'buyer',email:'buyer@example.invalid',plan_code:'supplier-code',
  plan_name_snapshot:'Netflix fixture',amount_vnd:10000,coin_amount:10,payment_method:'qr' as const,status:'awaiting_reconciliation' as const,
  provider_request_id:'REQUEST-19',created_at:1,updated_at:1,payment_review:{reason:'multiple_paid_payments' as const,payments:[{id:77,
    payment_code:'QR-77',amount_vnd:10000,bank_transaction_id:'REVIEW-BANK-77',paid_at:1}]}};
const keyRow = {...bank,source:'key',payment_code:keyOrder.order_code,transfer_code:keyOrder.order_code,purpose:'plan_purchase',
  status:keyOrder.status,key_order:keyOrder,payments:[attempt]};
const history = (items=[bank,keyRow],total=items.length) => ({success:true,items,total,page:1,limit:10,pages:Math.ceil(total/10),
  pagination:{total,page:1,limit:10,pages:Math.ceil(total/10)}});
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(api.fetchAdminTransactions).mockResolvedValue(history());
  vi.mocked(api.fetchAdminPayments).mockResolvedValue(history([bank]));
  vi.mocked(api.manuallyConfirmAdminPayment).mockResolvedValue({success:true,manual:true});
  vi.mocked(keys.retryAdminNetflixOrder).mockResolvedValue({success:true});
});
afterEach(cleanup);
const mount = () => render(<OverlayProvider><AdminPayments /></OverlayProvider>);

it('shows bank payments and key orders in one table and one pager with no source tabs',async()=>{
  mount();
  await screen.findByText('NF-KEY-19');
  expect(screen.getByText('BANK-19')).toBeInTheDocument();
  expect(screen.getAllByRole('table')).toHaveLength(1);
  expect(screen.getAllByRole('button',{name:'Trang sau'})).toHaveLength(1);
  expect(screen.queryByRole('button',{name:'Thanh toán & nạp ví'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Đơn Netflix & Locket'})).not.toBeInTheDocument();
  expect(api.fetchAdminPayments).not.toHaveBeenCalled();
  expect(keys.fetchAdminNetflixOrders).not.toHaveBeenCalled();
});

it('groups transaction details into six readable columns with Vietnamese statuses',async()=>{
  mount();
  await screen.findByText('NF-KEY-19');
  expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  const bankRow = screen.getByText('BANK-19').closest('tr')!;
  expect(within(bankRow).getByText('Chờ thanh toán')).toHaveClass('admin-status-badge');
  expect(within(bankRow).getByText('buyer').closest('td')).toHaveTextContent('Nạp ví Coin');
  expect(within(bankRow).getByText('20 Coin').closest('td')).toHaveTextContent('20.000');
  const keyRow = screen.getByText('NF-KEY-19').closest('tr')!;
  expect(within(keyRow).getByText('Cần đối soát')).toHaveAttribute('data-tone','warning');
});

it('requires a meaningful manual confirmation reason before sending the transaction action',async()=>{
  mount();
  await screen.findByText('BANK-19');
  fireEvent.click(screen.getByTitle('Xác nhận thanh toán thủ công'));
  const dialog = await screen.findByRole('dialog');
  const reason = within(dialog).getByLabelText(/Lý do xác nhận thủ công/);
  fireEvent.change(reason,{target:{value:'  ok  '}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Xác nhận thủ công'}));
  expect(api.manuallyConfirmAdminPayment).not.toHaveBeenCalled();
  expect(dialog).toHaveTextContent('tối thiểu 5 ký tự');
  expect(reason).toHaveFocus();
  fireEvent.change(reason,{target:{value:'  Kiểm tra sao kê  '}});
  fireEvent.change(within(dialog).getByLabelText(/Mã giao dịch ngân hàng/),{target:{value:'  BANK-VERIFIED  '}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Xác nhận thủ công'}));
  await waitFor(()=>expect(api.manuallyConfirmAdminPayment).toHaveBeenCalledWith(19,'Kiểm tra sao kê','BANK-VERIFIED'));
});

it('keeps global pagination when retrying a key order',async()=>{
  vi.mocked(api.fetchAdminTransactions).mockResolvedValue(history([keyRow],21));
  mount();
  await screen.findByText('NF-KEY-19');
  fireEvent.click(screen.getByRole('button',{name:'Trang sau'}));
  await waitFor(()=>expect(api.fetchAdminTransactions).toHaveBeenLastCalledWith(expect.objectContaining({page:2,limit:10})));
  await waitFor(()=>expect(screen.queryByText('Đang tải danh sách thanh toán...')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button',{name:/Thử lại/}));
  await waitFor(()=>expect(keys.retryAdminNetflixOrder).toHaveBeenCalledWith(19));
  await waitFor(()=>expect(api.fetchAdminTransactions).toHaveBeenLastCalledWith(expect.objectContaining({page:2})));
  expect(keys.fetchAdminNetflixOrders).not.toHaveBeenCalled();
});

it('confirms a standalone bank row through its payment ID',async()=>{
  mount();
  await screen.findByText('BANK-19');
  fireEvent.click(screen.getByTitle('Xác nhận thanh toán thủ công'));
  const modal = await screen.findByRole('dialog');
  fireEvent.change(within(modal).getByLabelText(/Lý do xác nhận thủ công/),{target:{value:'Đã kiểm tra sao kê'}});
  fireEvent.click(within(modal).getByRole('button',{name:'Xác nhận thủ công'}));
  await waitFor(()=>expect(api.manuallyConfirmAdminPayment).toHaveBeenCalledWith(19,'Đã kiểm tra sao kê',undefined));
});

it('preserves QR attempts and acts on the payment ID rather than the same-numbered key ID',async()=>{
  mount();
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn NF-KEY-19'}));
  const detail = await screen.findByRole('dialog');
  expect(detail).toHaveTextContent('REVIEW-BANK-77');
  expect(detail).toHaveTextContent('QR-77');
  fireEvent.click(within(detail).getByRole('button',{name:'Xác nhận thanh toán QR-77'}));
  const dialogs = await screen.findAllByRole('dialog');
  const confirm = dialogs[dialogs.length-1];
  fireEvent.change(within(confirm).getByLabelText(/Lý do xác nhận thủ công/),{target:{value:'Đã kiểm tra QR cũ'}});
  fireEvent.click(within(confirm).getByRole('button',{name:'Xác nhận thủ công'}));
  await waitFor(()=>expect(api.manuallyConfirmAdminPayment).toHaveBeenCalledWith(77,'Đã kiểm tra QR cũ',undefined));
});

it('ignores a stale global response after a transaction filter changes',async()=>{
  const slow = deferred<Awaited<ReturnType<typeof api.fetchAdminTransactions>>>();
  vi.mocked(api.fetchAdminTransactions).mockResolvedValueOnce(history()).mockReturnValueOnce(slow.promise).mockResolvedValue(history([keyRow]));
  mount();
  await screen.findByText('BANK-19');
  fireEvent.click(screen.getByTitle('Tải lại'));
  fireEvent.change(screen.getByRole('combobox',{name:'Tất cả mục đích'}),{target:{value:'netflix'}});
  await waitFor(()=>expect(api.fetchAdminTransactions).toHaveBeenLastCalledWith(expect.objectContaining({purpose:'netflix',page:1})));
  await screen.findByText('NF-KEY-19');
  await act(async()=>slow.resolve(history([bank],999)));
  expect(screen.queryByText('BANK-19')).not.toBeInTheDocument();
  expect(screen.queryByText(/999/)).not.toBeInTheDocument();
});

it('preserves an in-row refund reference across foreground refresh',async()=>{
  const refundRow = {...keyRow,key_order:{...keyOrder,status:'refund_pending' as const},status:'refund_pending'};
  vi.mocked(api.fetchAdminTransactions).mockResolvedValue(history([refundRow]));
  mount();
  const input = await screen.findByRole('textbox',{name:'Mã giao dịch hoàn tiền'});
  fireEvent.change(input,{target:{value:'BANK-DRAFT-19'}});
  fireEvent.click(screen.getByTitle('Tải lại'));
  await waitFor(()=>expect(api.fetchAdminTransactions).toHaveBeenCalledTimes(2));
  await waitFor(()=>expect(screen.getByRole('textbox',{name:'Mã giao dịch hoàn tiền'})).toHaveValue('BANK-DRAFT-19'));
});

it('refreshes selected detail independently after retry moves it outside the status filter',async()=>{
  let retried = false;
  vi.mocked(api.fetchAdminTransactions).mockImplementation(()=>Promise.resolve(history(retried?[]:[keyRow])));
  vi.mocked(keys.retryAdminNetflixOrder).mockImplementation(async()=>{retried=true;return {success:true};});
  vi.mocked(api.fetchAdminKeyTransaction).mockResolvedValue({success:true,transaction:{...keyRow,key_order:{...keyOrder,status:'queued'},status:'queued'}});
  mount();
  await screen.findByText('NF-KEY-19');
  fireEvent.change(screen.getByRole('combobox',{name:'Tất cả trạng thái'}),{target:{value:'awaiting_reconciliation'}});
  await waitFor(()=>expect(api.fetchAdminTransactions).toHaveBeenLastCalledWith(expect.objectContaining({status:'awaiting_reconciliation'})));
  fireEvent.click(await screen.findByRole('button',{name:'Xem đơn NF-KEY-19'}));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button',{name:/Thử lại/}));
  await waitFor(()=>expect(api.fetchAdminKeyTransaction).toHaveBeenCalledWith(19));
  await waitFor(()=>expect(within(dialog).queryByRole('button',{name:/Thử lại/})).not.toBeInTheDocument());
  expect(dialog).toHaveTextContent('Đang xếp hàng');
});
