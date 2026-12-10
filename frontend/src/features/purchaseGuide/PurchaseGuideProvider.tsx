import React, {createContext, useCallback, useContext, useEffect, useId, useMemo, useReducer, useRef, useState} from 'react';
import {guideReducer, initialGuideState, type GuideJourney, type GuideProduct, type GuidePreferences, type GuideProgress, type GuideScope} from './model';
import {loadGuidePreferences, saveGuidePreferences, WELCOME_SNOOZE_MS} from './preferences';
import {progressStep} from './steps';

function useGuideController(scope: GuideScope) {
  const [launcherTarget, setLauncherTarget] = useState<HTMLDivElement | null>(null);
  const [preferences, setPreferences] = useState(() => loadGuidePreferences(scope));
  const [welcomeAcknowledged, setWelcomeAcknowledged] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [state, dispatch] = useReducer(guideReducer, initialGuideState);
  const [reports, setReports] = useState<Record<string, GuideProgress>>({});
  const anchors = useRef(new Map<string, HTMLElement>());
  const [anchorVersion, setAnchorVersion] = useState(0);
  const updatePreferences = useCallback((patch: Partial<GuidePreferences>) => {
    setPreferences((current) => {const next = {...current, ...patch};saveGuidePreferences(scope, next);return next;});
  }, [scope]);
  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const remaining = preferences.snoozedUntil - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(updateTime, remaining);
    window.addEventListener('focus', updateTime);
    document.addEventListener('visibilitychange', updateTime);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', updateTime);
      document.removeEventListener('visibilitychange', updateTime);
    };
  }, [preferences.snoozedUntil]);
  const acknowledge = useCallback(() => setWelcomeAcknowledged(true), []);
  const start = useCallback((journey: GuideJourney, product: GuideProduct = 'locket') => {
    acknowledge();updatePreferences({mode: 'guided'});dispatch({type: 'start', journey, product});
  }, [acknowledge, updatePreferences]);
  const dismiss = useCallback(() => {
    acknowledge();updatePreferences({mode: 'minimized'});dispatch({type: 'dismiss'});
  }, [acknowledge, updatePreferences]);
  const snoozeWelcome = useCallback(() => {
    setWelcomeAcknowledged(false);
    updatePreferences({snoozedUntil: Date.now() + WELCOME_SNOOZE_MS, mode: 'minimized'});
    dispatch({type: 'dismiss'});
  }, [updatePreferences]);
  const report = useCallback((id: string, value: GuideProgress | null) => {
    setReports((current) => {const next = {...current};if (value) next[id] = value;else delete next[id];return next;});
  }, []);
  const registerAnchor = useCallback((id: string, element: HTMLElement | null, previous: HTMLElement | null) => {
    if (element) anchors.current.set(id, element);
    else if (anchors.current.get(id) === previous) anchors.current.delete(id);
    setAnchorVersion((version) => version + 1);
  }, []);
  const progress = useMemo(() => {
    const values = Object.values(reports).filter((item) => !state.journey || item.source === state.journey
      && (state.journey !== 'keyshop' || !item.product || item.product === state.product));
    const score = (item: GuideProgress) => item.uncertain ? 100 : item.pendingPayment ? 90 : item.stage === 'review' ? 80 : item.stage !== 'plan' ? 40 : 0;
    return values.sort((a, b) => score(b) - score(a))[0] || null;
  }, [reports, state.journey, state.product]);
  const reached = state.journey ? progressStep(state.journey, progress) : 0;
  useEffect(() => {dispatch({type: 'sync', step: reached});}, [reached]);
  const finish = useCallback(() => {
    if (state.journey) updatePreferences({completedJourneys: [...new Set([...preferences.completedJourneys, state.journey])], mode: 'minimized'});
    dispatch({type: 'finish'});
  }, [state.journey, preferences.completedJourneys, updatePreferences]);
  const welcomeAllowed = !welcomeAcknowledged && preferences.snoozedUntil <= now;
  return {preferences, welcomeAllowed, state, progress, reached, start, acknowledge, dismiss, snoozeWelcome, finish, dispatch, report, registerAnchor, anchors, anchorVersion, launcherTarget, setLauncherTarget};
}
const GuideContext = createContext<ReturnType<typeof useGuideController> | null>(null);
export const PurchaseGuideProvider: React.FC<React.PropsWithChildren<{scope: GuideScope}>> = ({scope, children}) => {
  const value = useGuideController(scope);
  return <GuideContext.Provider value={value}>{children}</GuideContext.Provider>;
};
export const usePurchaseGuide = () => useContext(GuideContext);
export function useGuideProgress(progress: GuideProgress) {
  const report = usePurchaseGuide()?.report;
  const id = useId();
  const signature = JSON.stringify(progress);
  useEffect(() => {report?.(id, JSON.parse(signature) as GuideProgress);return () => report?.(id, null);}, [report, id, signature]);
}
export function useGuideAnchor(id: string) {
  const register = usePurchaseGuide()?.registerAnchor;
  const previous = useRef<HTMLElement | null>(null);
  return useCallback((element: HTMLElement | null) => {register?.(id, element, previous.current);previous.current = element;}, [register, id]);
}
