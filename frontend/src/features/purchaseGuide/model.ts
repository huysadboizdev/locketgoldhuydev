export type GuideScope = 'guest' | `user:${number}`;
export type GuideJourney = 'activation' | 'keyshop';
export type GuideProduct = 'locket' | 'netflix';
export type GuideTarget = 'activation.platform' | 'activation.username' | 'activation.recipient'
  | 'activation.contact' | 'activation.payment-method' | 'activation.payment-review' | 'keyshop.locket-activate';
export interface GuidePreferences {
  version: 1;
  snoozedUntil: number;
  mode: 'guided' | 'minimized';
  completedJourneys: GuideJourney[];
}
export interface GuideProgress {
  source: GuideJourney | 'wallet' | 'orders';
  stage: 'plan' | 'platform' | 'username' | 'contact' | 'payment' | 'review' | 'waiting' | 'completed';
  product?: 'locket' | 'netflix';
  target?: GuideTarget;
  orderStatus?: string | null;
  pendingPayment?: boolean;
  uncertain?: boolean;
}
export interface GuideState {status: 'idle' | 'guiding' | 'dismissed' | 'finished'; journey: GuideJourney | null; product?: GuideProduct; step: number}
export type GuideAction = {type: 'start'; journey: GuideJourney; product?: GuideProduct} | {type: 'dismiss'} | {type: 'finish'}
  | {type: 'previous'} | {type: 'next'; allowed: boolean; last: number} | {type: 'sync'; step: number};
export const initialGuideState: GuideState = {status: 'idle', journey: null, step: 0};
export function guideReducer(state: GuideState, action: GuideAction): GuideState {
  switch (action.type) {
    case 'start': return {status: 'guiding', journey: action.journey, product: action.product || 'locket', step: 0};
    case 'dismiss': return {...state, status: 'dismissed'};
    case 'finish': return {...state, status: 'finished'};
    case 'previous': return {...state, step: Math.max(0, state.step - 1)};
    case 'next': return action.allowed ? {...state, step: Math.min(action.last, state.step + 1)} : state;
    case 'sync': return state.status === 'guiding' ? {...state, step: action.step} : state;
  }
}
