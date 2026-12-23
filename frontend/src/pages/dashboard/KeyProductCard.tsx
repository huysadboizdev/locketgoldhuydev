import React from 'react';
import {LoaderCircle} from 'lucide-react';
import type {NetflixProduct} from '../../types/netflix';
import {CouponOffers} from '../../features/packageCoupons/CouponOffers';
import type {PackageCouponOffer} from '../../features/packageCoupons/types';

export interface KeyCatalogState {
  products: NetflixProduct[];
  loading: boolean;
  enabled: boolean;
  busyPlan: string | null;
  disabled: boolean;
  onBuy: (product: NetflixProduct, method: 'coin' | 'qr', couponCode?: string) => void;
  onReload: () => void;
  couponOffers?: PackageCouponOffer[];
  selectedCoupons?: Record<string,string>;
  onSelectCoupon?: (planCode: string, couponCode?: string) => void;
}

export const KeyProductCard: React.FC<{
  product: NetflixProduct;
  busy: boolean;
  disabled: boolean;
  onBuy: KeyCatalogState['onBuy'];
  couponOffers?: PackageCouponOffer[];
  selectedCoupon?: string;
  onSelectCoupon?: (code?: string) => void;
}> = ({product, busy, disabled, onBuy, couponOffers=[], selectedCoupon, onSelectCoupon}) => {
  const selectedOffer = couponOffers.find(offer=>offer.code===selectedCoupon);
  const unavailable = Boolean(selectedCoupon && !selectedOffer);
  const purchase = (method:'coin'|'qr') => selectedCoupon ? onBuy(product,method,selectedCoupon) : onBuy(product,method);
  return (
  <article className="seasonal-service-card flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70 sm:rounded-3xl sm:p-5">
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">{product.product === 'locket' ? 'Nâng cấp Locket Gold' : 'Netflix'}</p>
          <h3 className="mt-1 text-base font-bold sm:text-lg">{product.name}</h3>
        </div>
        <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-[10px] text-zinc-500 dark:bg-zinc-800">Còn {product.stock}</span>
      </div>
      <p className="mt-2 text-xs text-zinc-500">{product.duration_days != null ? `${product.duration_days} ngày` : `${product.months} tháng`}</p>
      <p className="seasonal-price my-3 border-y border-zinc-100 py-3 text-2xl font-black text-amber-600 dark:border-zinc-800 dark:text-amber-400">{(selectedOffer?.final_vnd ?? product.price).toLocaleString('vi-VN')} ₫</p>
      {onSelectCoupon && <CouponOffers offers={couponOffers} selectedCode={selectedCoupon} onSelect={onSelectCoupon} disabled={disabled}/>}
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2">
      <button type="button" disabled={disabled || unavailable} onClick={() => purchase('coin')} className="seasonal-action inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-extrabold text-zinc-950 disabled:opacity-50">{busy && <LoaderCircle className="h-4 w-4 animate-spin" />}Mua bằng Coin</button>
      <button type="button" disabled={disabled || unavailable} onClick={() => purchase('qr')} className="seasonal-secondary min-h-11 rounded-xl border border-zinc-300 px-3 text-xs font-bold hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">VietQR</button>
    </div>
  </article>
  );
};
