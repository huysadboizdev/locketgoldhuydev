import type {PurchaseDraft, PurchaseReview} from '../features/checkoutReview/types';

export function makeReview(draft: PurchaseDraft, overrides: Partial<PurchaseReview> = {}): PurchaseReview {
  return {review_token: 'test-review-token', expires_at: Date.now() / 1000 + 180, server_time: Date.now() / 1000,
    source: draft.source, method: draft.method, product: 'locket', name: 'Gói kiểm thử', duration: {value: 30, unit: 'days'},
    fulfillment: draft.source === 'activation' ? 'manual_contact' : 'key_delivery',
    recipient: {label: draft.source === 'activation' ? 'Tài khoản Locket' : 'Nhận key', value: draft.source === 'activation' ? draft.username : 'buyer'},
    platform: draft.source === 'activation' ? draft.platform : null,
    contact: {zalo: draft.source === 'activation' ? draft.contact_zalo || null : null, facebook: draft.source === 'activation' ? draft.contact_facebook || null : null},
    features: ['Quyền lợi từ server'], original_vnd: 10000, discount_vnd: 0, total_vnd: 10000, total_coin: 10,
    coupon_code: null, balance_coin: 1000, balance_after_coin: draft.method === 'coin' ? 990 : null, notices: [], ...overrides};
}
