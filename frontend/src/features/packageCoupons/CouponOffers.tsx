import {Ticket} from 'lucide-react';
import type {PackageCouponOffer} from './types';
export function CouponOffers({offers, selectedCode, onSelect, disabled = false}: {
  offers: PackageCouponOffer[]; selectedCode?: string; onSelect: (code?: string) => void; disabled?: boolean;
}) {
  if (!offers.length && !selectedCode) return null;
  const unavailable = Boolean(selectedCode && !offers.some(offer => offer.code === selectedCode));
  return <section aria-label="Mã giảm giá của gói" className="my-3 space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/5 p-3" onClick={event => event.stopPropagation()}>
    <p className="flex items-center gap-1.5 text-xs font-bold"><Ticket size={15}/>Ưu đãi cho gói này</p>
    {offers.map(offer => <div key={`${offer.coupon_id}:${offer.target_type}:${offer.plan_id ?? offer.plan_code}`} className="space-y-1 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="font-mono">{offer.code}</strong>
        <button type="button" aria-label={`Dùng mã ${offer.code}`} aria-pressed={selectedCode === offer.code} disabled={disabled}
          className="min-h-9 rounded-lg border border-amber-500/50 px-3 py-1.5 font-bold disabled:opacity-50" onClick={() => onSelect(offer.code)}>{selectedCode === offer.code ? 'Đã chọn' : 'Dùng mã'}</button></div>
      <p>Giảm {offer.discount_vnd.toLocaleString('vi-VN')}đ · Còn {offer.final_vnd.toLocaleString('vi-VN')}đ</p>
      {offer.ends_at != null && <p className="opacity-75">Hết hạn: {new Date(offer.ends_at * 1000).toLocaleString('vi-VN')}</p>}
    </div>)}
    {unavailable && <p role="status" className="text-xs">Mã đã chọn không còn khả dụng. Hãy bỏ mã để tiếp tục.</p>}
    {selectedCode && <button type="button" disabled={disabled} className="min-h-9 text-xs font-semibold underline" onClick={() => onSelect(undefined)}>Bỏ mã giảm giá</button>}
    <p className="text-[11px] opacity-75">{offers.some(offer=>offer.show_on_catalog===false)?'Giới hạn sử dụng theo điều kiện của từng mã.':'Mỗi tài khoản 1 lượt cho mỗi mã.'}</p>
  </section>;
}
