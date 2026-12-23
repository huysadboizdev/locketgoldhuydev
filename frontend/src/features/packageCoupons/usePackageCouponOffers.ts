import {useCallback, useEffect, useRef, useState} from 'react';
import {useLiveRefresh} from '../../hooks/useLiveRefresh';
import {fetchPackageCouponOffers} from './api';
import type {PackageCouponOffer} from './types';
const EVENT = 'package-coupon-offers-changed';
export const refreshPackageCouponOffers = () => window.dispatchEvent(new Event(EVENT));
export function usePackageCouponOffers(userId?: number | null, enabled = true) {
  const [result, setResult] = useState<{userId?: number | null; offers: PackageCouponOffer[]}>({offers: []});
  const sequence = useRef(0), mounted = useRef(false);
  const active = Boolean(userId && enabled);
  const refresh = useCallback(async () => {
    if (!active) return;
    const ticket = ++sequence.current;
    try {
      const response = await fetchPackageCouponOffers();
      if (mounted.current && ticket === sequence.current && response?.success && Array.isArray(response.offers)) setResult({userId, offers: response.offers});
    } catch {/* Optional offers do not block checkout. */}
  }, [userId, active]);
  useEffect(() => {
    mounted.current = true; setResult({userId, offers: []}); void refresh();
    const update = () => {void refresh();};
    window.addEventListener(EVENT, update);
    return () => {mounted.current = false; sequence.current++; window.removeEventListener(EVENT, update);};
  }, [refresh, userId]);
  useLiveRefresh(refresh, 15_000, active);
  return {offers: active && result.userId === userId ? result.offers : [], refresh};
}
