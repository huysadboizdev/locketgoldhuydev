import {createPortal} from 'react-dom';
import {useLocation, useNavigate} from 'react-router-dom';
import {useAuth} from '../../hooks/useAuth';
import {useToast} from '../../hooks/useToast';
import {useOverlay} from '../../context/OverlayContext';
import {usePurchaseGuide} from '../purchaseGuide/PurchaseGuideProvider';
import {useSeasonal} from '../seasonal/SeasonalProvider';
import {sanitizeReturnTo} from '../../utils/url';
import {ACTIVITY_DESTINATIONS, isActivityRoute} from './scheduler';
import {useOrderActivity} from './useOrderActivity';
import {ActivityNotificationCard} from './ActivityNotificationCard';
import './orderActivity.css';

export function OrderActivityNotifications({loading = false, unavailable = false}: {loading?: boolean; unavailable?: boolean}) {
  const {user, isLoading, isAuthenticated} = useAuth();
  const {toasts} = useToast();
  const {hasActiveOverlay} = useOverlay();
  const guide = usePurchaseGuide();
  const {checkoutActive} = useSeasonal();
  const {pathname} = useLocation();
  const navigate = useNavigate();
  const progress = guide?.progress;
  const paused = hasActiveOverlay || toasts.length > 0 || checkoutActive || guide?.state.status === 'guiding'
    || !!progress?.pendingPayment || !!progress?.uncertain || ['payment', 'review'].includes(progress?.stage || '');
  const activity = useOrderActivity({
    enabled: !loading && !isLoading && !unavailable && user?.role !== 'admin' && isActivityRoute(pathname, true),
    paused, pathname, authenticated: isAuthenticated,
  });
  if (!activity.item) return null;
  const item = activity.item;
  const openService = () => {
    const destination = sanitizeReturnTo(ACTIVITY_DESTINATIONS[item.service]);
    activity.dismiss();
    navigate(isAuthenticated ? destination : `/login?returnTo=${encodeURIComponent(destination)}`);
  };
  return createPortal(<div className={`oa-viewport${pathname === '/dashboard' || pathname.startsWith('/dashboard/') ? ' oa-dashboard' : ''}`}>
    <ActivityNotificationCard item={item} onClose={activity.dismiss} onSnooze={activity.snooze} onView={openService} onInteracting={activity.setInteracting}/>
  </div>, document.body);
}
