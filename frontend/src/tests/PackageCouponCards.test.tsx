import React from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ProPlanCard} from '../features/proCatalog/ProPlanCard';
import {KeyProductCard} from '../pages/dashboard/KeyProductCard';

afterEach(cleanup);
const offer = {coupon_id: 3, code: 'GOLD5', name: 'Ưu đãi gói', target_type: 'key', plan_code: 'gold-1m',
  discount_type: 'percent', discount_value: 5, original_vnd: 100000, original_coin: 100,
  discount_vnd: 5000, discount_coin: 5, final_vnd: 95000, final_coin: 95, ends_at: null};
const product = {plan: 'gold-1m', product: 'locket', name: 'Gold một tháng', months: 1, price: 100000, stock: 10, available: true};

it('shows a package coupon on a Pro card and choosing it does not trigger the ordinary card action', () => {
  const onOpen = vi.fn(), onChooseCoupon = vi.fn();
  const props = {plan: {id: 8, name: 'Pro một năm', activation_provider: 'manual_locket_pro', price_vnd: 100000,
    price_coin: 100, duration_days: 365, features: []}, selected: false, blocked: false, onOpen,
    couponOffers: [{...offer, target_type: 'plan', plan_id: 8}], onChooseCoupon} as any;
  render(<ProPlanCard {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Dùng mã GOLD5'}));
  expect(onChooseCoupon).toHaveBeenCalledWith(props.plan, props.couponOffers[0]);
  expect(onOpen).not.toHaveBeenCalled();
  expect(screen.getByText(/Mỗi tài khoản 1 lượt/)).toBeInTheDocument();
});

it('passes the chosen Gold coupon with the actual key product into either payment method', () => {
  const onBuy = vi.fn(), onSelectCoupon = vi.fn();
  render(<KeyProductCard {...{product, busy: false, disabled: false, onBuy, couponOffers: [offer],
    selectedCoupon: 'GOLD5', onSelectCoupon} as any}/>);
  expect(screen.getByText('95.000 ₫')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Mua bằng Coin'}));
  expect(onBuy).toHaveBeenCalledWith(product, 'coin', 'GOLD5');
  fireEvent.click(screen.getByRole('button', {name: 'VietQR'}));
  expect(onBuy).toHaveBeenLastCalledWith(product, 'qr', 'GOLD5');
});

it('requires clearing a selected coupon that is no longer available before starting another purchase', () => {
  const onSelectCoupon = vi.fn();
  render(<KeyProductCard {...{product, busy: false, disabled: false, onBuy: vi.fn(), couponOffers: [],
    selectedCoupon: 'EXPIRED', onSelectCoupon} as any}/>);
  expect(screen.getByRole('button', {name: 'Mua bằng Coin'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name: 'Bỏ mã giảm giá'}));
  expect(onSelectCoupon).toHaveBeenCalledWith(undefined);
});
