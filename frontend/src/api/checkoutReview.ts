import {apiClient} from './client';
import type {PurchaseDraft, PurchaseReview} from '../features/checkoutReview/types';

export const fetchPurchaseReview = (draft: PurchaseDraft) =>
  apiClient<{success: true; review: PurchaseReview}>('/api/checkout/review', {
    method: 'POST', cache: 'no-store', body: JSON.stringify(draft),
  });
