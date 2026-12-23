import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import {fetchAdminCouponDetail, fetchAdminCoupons} from '../../api/adminEndpoints';
import type {AdminCoupon} from '../../types/admin';
import {fromLocalDateTime, toLocalDateTime} from '../../utils/localDateTime';
import {useAdminRefresh} from '../../hooks/useAdminRefresh';
import {SEASON_IDS} from '../seasonal/types';
import {SEASON_DESIGNS} from '../seasonal/designs';
import {getAdminLoginNotice, previewAdminLoginNotice, updateAdminLoginNotice} from './api';
import type {LoginNoticeConfig, LoginNoticeResponse, LoginNoticeScene, Template} from './types';
import {offerDestinations} from './offer';
import './adminNotice.css';

const field='mt-1 min-h-11 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30';
const button='min-h-11 rounded-xl border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50';
const money=(value:number)=>new Intl.NumberFormat('vi-VN').format(value)+' đ';
const sceneName=(scene:LoginNoticeScene)=>scene==='ordinary'?'Ngày thường':scene==='manual'?'Thông báo ưu tiên riêng':SEASON_DESIGNS[scene].name;
const icons=[['sparkles','Lấp lánh'],['gift','Quà tặng'],['party','Sự kiện'],['bell','Chuông'],['info','Thông tin'],['success','Thành công'],['warning','Cảnh báo'],['error','Báo lỗi'],['help','Trợ giúp'],['question','Câu hỏi'],['wrench','Bảo trì'],['shield','Bảo mật']];
const epoch=(iso:string|null)=>iso?Date.parse(iso)/1000:null;
function scheduleValue(value:string, original:string|null) {
  const seconds=fromLocalDateTime(value,epoch(original),toLocalDateTime(epoch(original)));
  return seconds===null?null:new Date(seconds*1000).toISOString();
}

export function AdminLoginNotice() {
  const id=useId();
  const [draft,setDraft]=useState<LoginNoticeConfig|null>(null);
  const [saved,setSaved]=useState<LoginNoticeConfig|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  const [scene,setScene]=useState<LoginNoticeScene>('ordinary');
  const [query,setQuery]=useState('');
  const [coupons,setCoupons]=useState<AdminCoupon[]>([]);
  const [selectedCoupon,setSelectedCoupon]=useState<AdminCoupon|null>(null);
  const [couponError,setCouponError]=useState('');
  const [couponLoading,setCouponLoading]=useState(false);
  const [scenario,setScenario]=useState<'eligible'|'unavailable'>('eligible');
  const [preview,setPreview]=useState<LoginNoticeResponse|null>(null);
  const [previewing,setPreviewing]=useState(false);
  const [previewMobile,setPreviewMobile]=useState(true);
  const [previewDark,setPreviewDark]=useState(false);
  const loadSeq=useRef(0), couponSeq=useRef(0), previewSeq=useRef(0), revision=useRef(0), dirty=useRef(false), savingRef=useRef(false);
  const mounted=useRef(false);
  const current=draft?(scene==='ordinary'?draft.ordinary:scene==='manual'?draft.manual:draft.events[scene]):null;

  const load=useCallback(async()=>{
    if(savingRef.current) return;
    const seq=++loadSeq.current;
    setLoading(true);setError('');
    try{
      const response=await getAdminLoginNotice();
      if(!mounted.current||seq!==loadSeq.current||savingRef.current) return;
      if(!response.success||!response.config) throw new Error('Không thể tải lời chào và sự kiện.');
      setSaved(response.config);
      if(!dirty.current){previewSeq.current++;setPreview(null);setPreviewing(false);setDraft(response.config);}
    }catch(err){if(mounted.current&&seq===loadSeq.current)setError(err instanceof Error?err.message:'Không thể tải lời chào.');}
    finally{if(mounted.current&&seq===loadSeq.current)setLoading(false);}
  },[]);
  useAdminRefresh(load);
  useEffect(()=>{
    mounted.current=true;void load();
    return()=>{mounted.current=false;loadSeq.current++;couponSeq.current++;previewSeq.current++;};
  },[load]);
  useEffect(()=>{
    let active=true;
    const seq=++couponSeq.current;
    const timer=setTimeout(async()=>{
      setCouponLoading(true);setCouponError('');
      try{
        const result=await fetchAdminCoupons({search:query.trim()||undefined,page:1,limit:50});
        if(active&&seq===couponSeq.current){if(!result.success)throw new Error('Không thể tải mã giảm giá.');setCoupons(result.items||result.coupons||[]);}
      }catch(err){if(active&&seq===couponSeq.current)setCouponError(err instanceof Error?err.message:'Không thể tải mã giảm giá.');}
      finally{if(active&&seq===couponSeq.current)setCouponLoading(false);}
    },query?250:0);
    return()=>{active=false;clearTimeout(timer);};
  },[query]);
  useEffect(()=>{
    let active=true;setSelectedCoupon(null);
    const couponId=current?.coupon_id;
    if(!couponId)return;
    const found=coupons.find(item=>item.id===couponId);
    if(found){setSelectedCoupon(found);return;}
    fetchAdminCouponDetail(couponId).then(response=>{
      if(active&&response.success)setSelectedCoupon(response.coupon);
    }).catch(()=>{if(active)setCouponError('Không tải được thông tin mã đã chọn. Hãy xem lại trong mục Mã giảm giá.');});
    return()=>{active=false;};
  },[current?.coupon_id,coupons]);

  const edit=(patch:Partial<LoginNoticeConfig>)=>{
    revision.current++;dirty.current=true;previewSeq.current++;setPreviewing(false);setPreview(null);setNotice('');
    setDraft(value=>value?{...value,...patch}:value);
  };
  const editTemplate=(patch:Partial<Template>)=>{
    if(!draft||!current)return;
    if(scene==='ordinary')edit({ordinary:{...current,...patch}});
    else if(scene==='manual')edit({manual:{...draft.manual,...patch}});
    else edit({events:{...draft.events,[scene]:{...current,...patch}}});
  };
  const save=async(event:React.FormEvent)=>{
    event.preventDefault();if(!draft||savingRef.current)return;
    const editedAt=revision.current;
    savingRef.current=true;loadSeq.current++;setLoading(false);setSaving(true);setError('');setNotice('');
    try{
      const response=await updateAdminLoginNotice(draft);
      if(!mounted.current)return;
      if(!response.success||!response.config)throw new Error('Không thể lưu lời chào.');
      setSaved(response.config);
      if(revision.current===editedAt){setDraft(response.config);dirty.current=false;}
      setNotice('Đã lưu lời chào và sự kiện. Chỉ thông báo khi công tắc chung được bật.');
    }catch(err){if(mounted.current)setError(err instanceof Error?err.message:'Không thể lưu lời chào.');}
    finally{savingRef.current=false;if(mounted.current)setSaving(false);}
  };
  const showPreview=async()=>{
    if(!draft)return;
    const seq=++previewSeq.current;setPreviewing(true);setPreview(null);setError('');
    try{
      const response=await previewAdminLoginNotice({config:draft,scene,coupon_scenario:scenario});
      if(!mounted.current||seq!==previewSeq.current)return;
      if(!response.success)throw new Error('Không thể xem thử lời chào.');
      setPreview(response);
    }catch(err){if(mounted.current&&seq===previewSeq.current)setError(err instanceof Error?err.message:'Không thể xem thử lời chào.');}
    finally{if(mounted.current&&seq===previewSeq.current)setPreviewing(false);}
  };
  const changeScene=(value:LoginNoticeScene)=>{setScene(value);previewSeq.current++;setPreviewing(false);setPreview(null);};

  return <section aria-label="Lời chào và sự kiện sau đăng nhập" className="min-w-0 space-y-4 rounded-2xl border border-amber-500/30 bg-zinc-900/80 p-4 text-zinc-100 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-base font-bold">Lời chào, sự kiện và ưu đãi sau đăng nhập</h3><p className="mt-1 text-xs text-zinc-400">Mỗi lần đăng nhập hiện một lần; F5, chuyển trang và gia hạn phiên không làm hiện lại.</p></div>
      <button type="button" onClick={()=>void load()} disabled={loading||saving} className={button}>{draft?'Làm mới cấu hình lời chào':'Thử tải lại lời chào'}</button>
    </div>
    {error&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p>}
    {notice&&<p role="status" className="text-sm text-emerald-400">{notice}</p>}
    {!draft||!current?loading?<p role="status" className="text-sm text-zinc-400">Đang tải lời chào…</p>:null:<form onSubmit={save} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-700 p-3">
        <label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.enabled} onChange={e=>edit({enabled:e.target.checked})}/>Bật lời chào sau đăng nhập</label>
        <span className="text-xs text-zinc-400">{draft.enabled?'Đang bật trong bản nháp':'Đang tắt'} · Phiên bản đã lưu: {saved?.revision??draft.revision}</span>
      </div>
      {draft.enabled&&<p className="text-xs text-amber-300">Lời chào này thay lời chào tự động của tinh linh và popup cũ trên dashboard. Hướng dẫn vẫn mở thủ công được.</p>}
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <label htmlFor={`${id}-scene`} className="text-xs font-semibold">Mẫu lời chào<select id={`${id}-scene`} className={field} value={scene} onChange={e=>changeScene(e.target.value as LoginNoticeScene)}><option value="ordinary">Ngày thường</option>{SEASON_IDS.map(key=><option key={key} value={key}>{SEASON_DESIGNS[key].name}</option>)}<option value="manual">Thông báo ưu tiên riêng</option></select></label>
        <label htmlFor={`${id}-icon`} className="text-xs font-semibold">Biểu tượng lời chào<select id={`${id}-icon`} className={field} value={current.icon} onChange={e=>editTemplate({icon:e.target.value})}>{icons.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={current.enabled} onChange={e=>editTemplate({enabled:e.target.checked})}/>Bật mẫu {sceneName(scene)}</label>
      <label htmlFor={`${id}-title`} className="block text-xs font-semibold">Tiêu đề lời chào<input id={`${id}-title`} className={field} value={current.title} maxLength={120} onChange={e=>editTemplate({title:e.target.value})}/></label>
      <label htmlFor={`${id}-message`} className="block text-xs font-semibold">Nội dung lời chào<textarea id={`${id}-message`} aria-label="Nội dung lời chào" className={`${field} min-h-28`} value={current.message} maxLength={2000} onChange={e=>editTemplate({message:e.target.value})}/><span className="mt-1 block font-normal text-zinc-400">Dùng {'{tên}'} để chào bằng tên tài khoản. Nội dung hiển thị dạng văn bản.</span></label>
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <label htmlFor={`${id}-button`} className="text-xs font-semibold">Chữ trên nút<input id={`${id}-button`} className={field} value={current.button_text} onChange={e=>editTemplate({button_text:e.target.value})}/></label>
        <label htmlFor={`${id}-url`} className="text-xs font-semibold">Đường dẫn nút<input id={`${id}-url`} className={field} value={current.button_url} placeholder="/dashboard?tab=wizard" onChange={e=>editTemplate({button_url:e.target.value})}/></label>
      </div>
      {scene==='manual'?<div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">{(['start_at','end_at'] as const).map(key=><label key={key} htmlFor={`${id}-${key}`} className="text-xs font-semibold">{key==='start_at'?'Bắt đầu ưu tiên':'Kết thúc ưu tiên'} (giờ trên thiết bị)<input id={`${id}-${key}`} type="datetime-local" className={field} value={toLocalDateTime(epoch(draft.manual[key]))} onChange={e=>{try{edit({manual:{...draft.manual,[key]:scheduleValue(e.target.value,draft.manual[key])}});setError('');}catch(err){setError(err instanceof Error?err.message:'Ngày không hợp lệ.');}}}/></label>)}</div>:scene!=='ordinary'?<p className="text-xs text-zinc-400">Khoảng thời gian và thứ tự ưu tiên kế thừa lịch {sceneName(scene)} trong mục Giao diện dịp lễ. Chế độ xem giao diện thủ công không tự công bố ưu đãi.</p>:null}
      <div className="space-y-3 rounded-2xl border border-zinc-700 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-bold">Ưu đãi đi kèm</h4><a href="/admin?tab=coupons" className="inline-flex min-h-11 items-center text-xs font-semibold text-amber-400">Mở quản lý mã giảm giá</a></div>
        <p className="text-xs text-zinc-400">Có thể gắn mã cho Pro 6in1, Locket Gold và Netflix theo đúng các gói đã chọn trong mã. Popup chỉ giới thiệu ưu đãi; không giữ lượt hay tạo đơn.</p>
        <label htmlFor={`${id}-search`} className="block text-xs font-semibold">Tìm mã giảm giá<input id={`${id}-search`} className={field} type="search" value={query} placeholder="Nhập code hoặc tên chương trình" onChange={e=>setQuery(e.target.value)}/></label>
        {couponLoading&&<p role="status" className="text-xs text-zinc-400">Đang tìm mã…</p>}
        {couponError&&<p role="alert" className="text-xs text-rose-300">{couponError}</p>}
        <label htmlFor={`${id}-coupon`} className="block text-xs font-semibold">Mã giảm giá đi kèm<select id={`${id}-coupon`} className={field} value={current.coupon_id??''} onChange={e=>{const selected=e.target.value?Number(e.target.value):null;editTemplate({coupon_id:selected,coupon_year:selected&&scene!=='ordinary'&&scene!=='manual'?new Date().getFullYear():null});}}><option value="">Không kèm mã giảm giá</option>{current.coupon_id&&!coupons.some(item=>item.id===current.coupon_id)&&<option value={current.coupon_id}>{selectedCoupon?.code||`Mã đã chọn #${current.coupon_id}`}</option>}{coupons.map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}{item.is_active?'':' · Đang tắt'}</option>)}</select></label>
        {selectedCoupon&&<div className="rounded-xl bg-zinc-950/60 p-3 text-xs leading-relaxed text-zinc-300"><p className="font-bold">{selectedCoupon.code}: {selectedCoupon.discount_type==='percent'?`${selectedCoupon.discount_value}%`:money(selectedCoupon.discount_value)}{selectedCoupon.max_discount_vnd?` · Tối đa ${money(selectedCoupon.max_discount_vnd)}`:''}</p><p>Đơn tối thiểu {money(selectedCoupon.min_order_vnd)} · Tổng lượt: {selectedCoupon.usage_limit_total??'Không giới hạn'} · Mỗi khách: {selectedCoupon.usage_limit_per_user??'Không giới hạn'}</p><p>Hạn: {selectedCoupon.ends_at?new Date(selectedCoupon.ends_at*1000).toLocaleString('vi-VN'):'Không đặt hạn'} · Gói áp dụng: {(selectedCoupon.applicable_plan_ids?.length||0)+(selectedCoupon.applicable_product_codes?.length||0)?`${(selectedCoupon.applicable_plan_ids?.length||0)+(selectedCoupon.applicable_product_codes?.length||0)} gói được chọn`:'Các gói kích hoạt đủ điều kiện'}</p>{(!selectedCoupon.is_active||selectedCoupon.is_exhausted)&&<p className="text-amber-300">Mã đang tắt hoặc hết lượt. Khách không nhận thẻ ưu đãi nếu mã không còn đủ điều kiện.</p>}</div>}
        {current.coupon_id&&scene!=='ordinary'&&scene!=='manual'?<label htmlFor={`${id}-year`} className="block text-xs font-semibold">Năm áp dụng mã cho sự kiện<input id={`${id}-year`} aria-label="Năm áp dụng mã cho sự kiện" type="number" min={2000} max={2100} className={field} value={current.coupon_year??''} onChange={e=>editTemplate({coupon_year:e.target.value?Number(e.target.value):null})}/><span className="mt-1 block font-normal text-zinc-400">Năm của dịp lễ, tránh dùng lại ưu đãi năm trước. Tết diễn ra đầu năm chọn năm của Tết.</span></label>:null}
        <label className="flex min-h-11 items-start gap-2 text-xs leading-relaxed"><input type="checkbox" className="mt-1" checked={current.coupon_required} onChange={e=>editTemplate({coupon_required:e.target.checked})}/>Chỉ hiện mẫu này khi mã giảm giá đủ điều kiện. Nếu bỏ chọn, vẫn hiện lời chúc và ẩn ưu đãi không hợp lệ.</label>
      </div>
      <div className="space-y-3 rounded-2xl border border-zinc-700 p-3 sm:p-4">
        <h4 className="text-sm font-bold">Xem thử bản nháp</h4>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2"><label htmlFor={`${id}-scenario`} className="text-xs font-semibold">Tình huống mã khi xem thử<select id={`${id}-scenario`} className={field} value={scenario} onChange={e=>{setScenario(e.target.value as typeof scenario);previewSeq.current++;setPreview(null);setPreviewing(false);}}><option value="eligible">Khách đủ điều kiện</option><option value="unavailable">Mã không khả dụng / khách hết lượt</option></select></label><div className="flex flex-wrap items-center gap-3 text-xs"><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={previewMobile} onChange={e=>setPreviewMobile(e.target.checked)}/>Khung điện thoại</label><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={previewDark} onChange={e=>setPreviewDark(e.target.checked)}/>Xem nền tối</label></div></div>
        <button type="button" onClick={()=>void showPreview()} disabled={previewing||saving} className={button}>{previewing?'Đang dựng bản xem thử…':'Xem thử lời chào'}</button>
        {preview&&<div className="space-y-3"><p role="status" className="text-xs text-zinc-400">{preview.notice?'Bản xem thử — không gửi thông báo thật':`Không có popup trong tình huống này: ${preview.reason||'Mẫu không đủ điều kiện'}`}</p>{preview.notice&&<div className="login-notice-admin-preview" data-preview-dark={previewDark?'true':'false'} data-preview-mobile={previewMobile?'true':'false'}><p className="login-notice-admin-preview-label">{sceneName(scene)} · Xem thử</p><h5>{preview.notice.title}</h5><p className="login-notice-admin-preview-message">{preview.notice.message}</p>{preview.notice.coupon&&<div className="login-notice-admin-preview-coupon"><strong>{preview.notice.coupon.code}</strong><p>{preview.notice.coupon.discount_type==='percent'?`Giảm ${preview.notice.coupon.discount_value}%`:`Giảm ${money(preview.notice.coupon.discount_value)}`}</p><p>Đơn từ {money(preview.notice.coupon.min_order_vnd)} · Chỉ gói đủ điều kiện</p>{offerDestinations(preview.notice.coupon).map(destination=><button key={destination.kind} type="button" disabled>{destination.label}</button>)}</div>}{preview.notice.button_text&&<button type="button" disabled>{preview.notice.button_text}</button>}<p className="login-notice-admin-preview-label">Nút trong bản xem thử không điều hướng và không tiêu lượt mã.</p></div>}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-700 pt-4">
        {saved&&<button type="button" className={button} disabled={saving} onClick={()=>{revision.current++;dirty.current=false;setDraft(saved);previewSeq.current++;setPreview(null);setPreviewing(false);setError('');setNotice('Đã khôi phục bản đã lưu.');}}>Khôi phục lời chào đã lưu</button>}
        <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-zinc-950 disabled:opacity-50">{saving?'Đang lưu…':'Lưu lời chào và sự kiện'}</button>
      </div>
    </form>}
  </section>;
}
