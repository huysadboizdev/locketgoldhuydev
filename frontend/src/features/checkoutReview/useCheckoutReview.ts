import {useCallback, useEffect, useRef, useState} from 'react';
import {fetchPurchaseReview} from '../../api/checkoutReview';
import type {PurchaseDraft, PurchaseExecution, PurchaseReview} from './types';

type ReviewState = {
  open: boolean;
  loading: boolean;
  submitting: boolean;
  review: PurchaseReview | null;
  validUntil: number;
  error: string;
};
const empty: ReviewState = {open: false, loading: false, submitting: false, review: null, validUntil: 0, error: ''};

function validReview(review: PurchaseReview, draft: PurchaseDraft) {
  return review && typeof review.review_token === 'string' && review.review_token.length > 0
    && review.source === draft.source && review.method === draft.method
    && Number.isSafeInteger(review.total_vnd) && (review.total_vnd >= 1000
      || (review.total_vnd === 0 && review.source === 'activation' && review.method === 'coin'
        && review.trial?.is_free === true && review.original_vnd === 5000 && review.discount_vnd === 5000))
    && Number.isSafeInteger(review.total_coin) && review.total_coin * 1000 === review.total_vnd
    && Number.isSafeInteger(review.original_vnd) && Number.isSafeInteger(review.discount_vnd)
    && review.discount_vnd >= 0 && review.original_vnd - review.discount_vnd === review.total_vnd
    && Number.isSafeInteger(review.balance_coin) && review.balance_coin >= 0
    && Number.isFinite(review.expires_at) && Number.isFinite(review.server_time)
    && review.expires_at > review.server_time;
}

export function useCheckoutReview(scope: string) {
  const [state, setState] = useState<ReviewState>(empty);
  const generation = useRef(0);
  const mounted = useRef(true);
  const submitting = useRef(false);
  const draftRef = useRef<PurchaseDraft | null>(null);
  const executeRef = useRef<((review: PurchaseReview) => Promise<PurchaseExecution>) | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    mounted.current = true;
    return () => {mounted.current = false; generation.current++;};
  }, []);

  useEffect(() => {
    generation.current++;
    draftRef.current = null;
    executeRef.current = null;
    setState(empty);
  }, [scope]);

  const close = useCallback(() => {
    if (submitting.current) return;
    generation.current++;
    draftRef.current = null;
    executeRef.current = null;
    setState(empty);
  }, []);

  const load = useCallback(async (draft: PurchaseDraft) => {
    const current = ++generation.current;
    setState({...empty, open: true, loading: true});
    try {
      const response = await fetchPurchaseReview(draft);
      if (!mounted.current || current !== generation.current) return;
      if (!response?.success || !validReview(response.review, draft)) throw new Error('Thông tin gói chưa hợp lệ. Vui lòng tải lại để kiểm tra.');
      const review = response.review;
      setState({...empty, open: true, review, validUntil: Date.now() + (review.expires_at - review.server_time) * 1000});
    } catch (reason) {
      if (mounted.current && current === generation.current) {
        setState({...empty, open: true, error: reason instanceof Error ? reason.message : 'Chưa tải được thông tin gói. Vui lòng thử lại.'});
      }
    }
  }, []);

  const request = useCallback(<D extends PurchaseDraft,>(draft: D, execute: (draft: D, review: PurchaseReview) => Promise<PurchaseExecution>) => {
    if (submitting.current) return;
    const snapshot = {...draft};
    draftRef.current = snapshot;
    executeRef.current = (review) => execute(snapshot, review);
    void load(snapshot);
  }, [load]);

  const reload = useCallback(() => {
    if (!submitting.current && draftRef.current) void load(draftRef.current);
  }, [load]);

  const confirm = useCallback(async () => {
    const currentState = stateRef.current;
    const execute = executeRef.current;
    if (submitting.current || !currentState.open || currentState.loading || !currentState.review || !execute) return;
    if (Date.now() >= currentState.validUntil) {
      setState((current) => ({...current, review: null, error: 'Thông tin xem trước đã hết hạn. Hãy kiểm tra lại gói trước khi mua.'}));
      return;
    }
    if (currentState.review.method === 'coin' && currentState.review.balance_coin < currentState.review.total_coin) return;
    submitting.current = true;
    const current = generation.current;
    setState((value) => ({...value, submitting: true, error: ''}));
    try {
      await execute(currentState.review);
      if (mounted.current && current === generation.current) {
        draftRef.current = null;
        executeRef.current = null;
        setState(empty);
      }
    } catch (reason) {
      if (mounted.current && current === generation.current) {
        setState((value) => ({...value, submitting: false, review: null,
          error: reason instanceof Error ? reason.message : 'Chưa thể xác nhận. Vui lòng kiểm tra lại gói.'}));
      }
    } finally {
      submitting.current = false;
    }
  }, []);

  return {...state, request, close, reload, confirm};
}

export type CheckoutReviewController = ReturnType<typeof useCheckoutReview>;
