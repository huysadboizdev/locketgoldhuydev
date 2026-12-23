import {refreshPackageCouponOffers} from '../../features/packageCoupons/usePackageCouponOffers';
import {notifyCouponApplied} from '../../features/packageCoupons/notifyApplied';
import React, { useState, useEffect, useRef } from 'react';
import { isManualLocketProvider, manualLocketWaitMessage, isPlanAvailableForNewSale } from '../../utils/manualLocket';
import {ProInstallationGuide} from '../../features/proRecipient/ProInstallationGuide';
import {readPendingOffer,clearPendingOffer} from '../../features/loginNotice/offer';
import { normalizeSpotifyAccount, SPOTIFY_WAIT_MESSAGE, SPOTIFY_CONTACT_MESSAGE, SPOTIFY_NO_CONTACT_MESSAGE } from '../../utils/spotify';
import {
  PlanItem,
  DevicePlatform,
  UserInfoData,
  PublicDnsConfig,
  FulfillmentMode,
  CouponQuote,
  GoldCheckResponse,
  LunakeyProfile,
} from '../../types/api';
import {
  fetchUserInfo,
  fetchGoldCheck,
  clearGoldCheckCache,
  purchasePlanWithCoin,
  createPlanPayment,
  validateCoupon,
  renewPayment,
  cancelPayment,
  fetchPlatformConfig,
  createMobileconfigDownloadTicket,
  createApkDownloadTicket,
  fetchQueueStatus,
  lunakeyLookup,
  fetchOrderDetail,
} from '../../api/endpoints';
import { PlanCatalog } from './PlanCatalog';
import { NetflixStore } from './NetflixStore';
import type {KeyCatalogState} from './KeyProductCard';
import { SpotifyCheckout } from './SpotifyCheckout';
import { DnsInstructionsCard, LUNAKEY_DNS_MOBILECONFIG_URL } from '../../components/dns/DnsInstructionsCard';
import { PaymentQrPanel, PaymentQrData } from '../../components/payment/PaymentQrPanel';
import { ModalPortal } from '../../components/common/ModalPortal';
import {ApiError} from '../../api/client';
import {useCheckoutReview} from '../../features/checkoutReview/useCheckoutReview';
import {useSeasonalCheckoutLock} from '../../features/seasonal/SeasonalProvider';
import {ProRecipientForm} from '../../features/proRecipient/ProRecipientForm';
import {PurchaseReviewDialog} from '../../features/checkoutReview/PurchaseReviewDialog';
import {isProTrial, useProTrial} from '../../features/proTrial/useProTrial';
import {ProTrialNotice} from '../../features/proTrial/ProTrialNotice';
import type {PurchaseDraft, PurchaseExecution} from '../../features/checkoutReview/types';
import {useGuideAnchor, useGuideProgress} from '../../features/purchaseGuide/PurchaseGuideProvider';
import { usePaymentPolling } from '../../hooks/usePaymentPolling';
import { useToast } from '../../hooks/useToast';
import {
  Apple,
  Smartphone,
  Search,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ExternalLink,
  Download,
  Loader2,
  ArrowRight,
  ArrowLeft,
  Coins,
  QrCode,
  ShieldAlert,
  Ticket,
  Tag,
  User,
  Crown,
} from 'lucide-react';

interface ActivationWizardProps {
  plans: PlanItem[];
  isLoadingPlans: boolean;
  userCoinBalance: number;
  onRefreshWallet: () => void;
  onGoToTopup: (neededCoins?: number) => void;
  onOrderCreated?: (orderId: number) => void;
  includeLocketKeys?: boolean;
  serviceScope?: 'pro';
  onGoToOrders?: () => void;
  currentUserId?: number;
}

type WizardStep = 'plan' | 'platform' | 'username' | 'contact' | 'payment' | 'completed';
type ActivationDraft = Extract<PurchaseDraft, {source: 'activation'}>;
type ActivationAttempt = {key: string; signature: string; draft: ActivationDraft; reviewToken: string};

export const GOLD_BLOCK_POPUP_TITLE = 'Tài khoản đã dùng Gold';

/**
 * Return Vietnamese message when purchase must be blocked, or null to allow.
 * Block cases:
 * - already_gold_live: user currently has active Gold → BLOCK
 * - duplicate_in_progress: user has an in-flight order → BLOCK
 * Allow cases:
 * - is_renewal=true (completed/failed history) → null (allow, show renewal hint via is_renewal flag)
 * - timeout/fail-open → null
 */
export const getGoldBlockMessage = (gold: GoldCheckResponse): string | null => {
  if (gold.block_reason === 'already_gold_live') {
    return `Tài khoản này đang có Gold đến ngày ${gold.expires_date || 'gần đây'}. Gói này chỉ dành cho người chưa từng đăng ký. Vui lòng đổi gói khác.`;
  }
  if (gold.block_reason === 'duplicate_in_progress') {
    return 'Đơn của tài khoản này đang được xử lý. Vui lòng chờ hoàn tất hoặc liên hệ admin.';
  }
  // is_renewal=true or timeout → ALLOW purchase
  return null;
};

/**
 * Remaining Gold days for a provider profile. Prefers the provider's
 * `gold_days_left`; falls back to computing from `gold_expiry`; returns null
 * when neither is usable (never NaN/undefined).
 */
export const goldDaysLeft = (
  profile?: { gold_days_left?: number | null; gold_expiry?: string | null } | null
): number | null => {
  if (!profile) return null;
  if (typeof profile.gold_days_left === 'number' && Number.isFinite(profile.gold_days_left)) {
    return Math.max(0, profile.gold_days_left);
  }
  if (profile.gold_expiry) {
    const ms = new Date(profile.gold_expiry).getTime();
    if (Number.isFinite(ms)) return Math.max(0, Math.ceil((ms - Date.now()) / 86_400_000));
  }
  return null;
};

const getFulfillmentMode = (plan: PlanItem, platform: DevicePlatform): Exclude<FulfillmentMode, 'disabled'> => {
  if (isManualLocketProvider(plan.activation_provider)) return 'manual_contact';
  const configured = platform === 'ios'
    ? plan.ios_fulfillment_mode
    : plan.android_fulfillment_mode;
  if (configured && configured !== 'disabled') return configured;
  return platform === 'android' ? 'apk_download' : 'auto_activation';
};

export const ActivationWizard: React.FC<ActivationWizardProps> = ({
  plans,
  isLoadingPlans,
  userCoinBalance,
  onRefreshWallet,
  onGoToTopup,
  onOrderCreated,
  includeLocketKeys = false,
  serviceScope,
  onGoToOrders,
  currentUserId,
}) => {
  const toast = useToast();
  const [currentStep, setCurrentStep] = useState<WizardStep>('plan');

  // Selected data
  const [selectedPlan, setSelectedPlan] = useState<PlanItem | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<DevicePlatform | null>(null);
  const [usernameInput, setUsernameInput] = useState('');
  const [userInfo, setUserInfo] = useState<UserInfoData | null>(null);
  const [isVerifyingUser, setIsVerifyingUser] = useState(false);
  const [userVerifyError, setUserVerifyError] = useState<string | null>(null);
  const [goldBlockMessage, setGoldBlockMessage] = useState<string | null>(null);
  const [contactZalo, setContactZalo] = useState('');
  const [contactFacebook, setContactFacebook] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponQuote | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
  const couponSeqRef = useRef(0);
  const offeredPlanRef=useRef('');
  const offeredCouponRef=useRef('');
  const catalogCouponRef=useRef<{planId:number;code:string}|null>(null);
  useEffect(() => () => {couponSeqRef.current += 1;}, []);
  const [couponError, setCouponError] = useState<string | null>(null);
  useEffect(()=>{
    couponSeqRef.current++;
    catalogCouponRef.current=null;
    offeredCouponRef.current='';
    setAppliedCoupon(null);setCouponInput('');setCouponError(null);setIsValidatingCoupon(false);
  },[currentUserId]);

  // Payment state
  const [paymentMethod, setPaymentMethod] = useState<'coin' | 'qr'>('coin');
  const [guidePaymentChosen, setGuidePaymentChosen] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // QR payment active order state
  const [qrOrder, setQrOrder] = useState<PaymentQrData | null>(null);
  const [isRenewingQr, setIsRenewingQr] = useState(false);
  const [renewQrError, setRenewQrError] = useState<string | null>(null);
  const qrAttemptRef = useRef<ActivationAttempt | null>(null);
  const coinAttemptRef = useRef<ActivationAttempt | null>(null);
  const paymentInFlight = useRef(false);
  const [pendingPurchase, setPendingPurchase] = useState<ActivationAttempt | null>(null);
  const notifiedPurchasesRef = useRef<Set<string>>(new Set());
  // Monotonic id for username lookups. Any plan/platform/username change bumps
  // it so a slow response from a previous request cannot overwrite the newer
  // selection or re-install an invalidated confirmation token.
  const lookupSeqRef = useRef(0);

  // Completed activation state
  const [activationOrderId, setActivationOrderId] = useState<number | null>(null);
  const [completedFreeTrial, setCompletedFreeTrial] = useState(false);
  const [queueClientId, setQueueClientId] = useState<string | null>(null);
  const [queueStatus, setQueueStatus] = useState<string>('waiting');
  const [queuePosition, setQueuePosition] = useState<number>(0);
  const [queueError, setQueueError] = useState<string | null>(null);

  // LunaKey provider state
  const [lunakeyToken, setLunakeyToken] = useState<string | null>(null);
  const [lunakeyProfile, setLunakeyProfile] = useState<LunakeyProfile | null>(null);
  const [legacyGold, setLegacyGold] = useState<GoldCheckResponse | null>(null);
  const [avatarError, setAvatarError] = useState(false);
  const [providerStatus, setProviderStatus] = useState<string | null>(null);
  const [providerStatusLabel, setProviderStatusLabel] = useState<string | null>(null);
  // True when the reconciliation poll loop hit its max duration and stopped.
  const [providerPollStopped, setProviderPollStopped] = useState(false);
  const [dnsAcknowledged, setDnsAcknowledged] = useState(false);

  const isLunakeyPlan = selectedPlan?.activation_provider === 'lunakey';
  const isManualLocketPlan = isManualLocketProvider(selectedPlan?.activation_provider);
  const isManualProPlan = selectedPlan?.activation_provider === 'manual_locket_pro';
  const isTrialPlan = isProTrial(selectedPlan);
  const trial = useProTrial(isTrialPlan, `${currentUserId}:${selectedPlan?.id}:${currentStep}`);
  const freeTrial = isTrialPlan && !!trial.status?.eligible && trial.status.free_remaining > 0;
  const showPaidPayment = !isTrialPlan || !!qrOrder || (!!trial.status?.eligible && trial.status.free_remaining === 0);
  const isSpotifyPlan = selectedPlan?.service_type === 'spotify';

  // Platform DNS config & download tickets
  const [platformConfig, setPlatformConfig] = useState<PublicDnsConfig | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [isCreatingTicket, setIsCreatingTicket] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const fulfillmentMode = selectedPlan && selectedPlatform
    ? getFulfillmentMode(selectedPlan, selectedPlatform)
    : null;
  const checkoutReview = useCheckoutReview(JSON.stringify([selectedPlan?.id, selectedPlatform, fulfillmentMode,
    usernameInput, contactZalo, contactFacebook, appliedCoupon?.code, lunakeyToken, paymentMethod]));
  useSeasonalCheckoutLock(!!qrOrder || checkoutReview.open || !!pendingPurchase || currentStep === 'payment' || currentStep === 'completed');
  const planAnchor = useGuideAnchor('activation.plan');
  const platformAnchor = useGuideAnchor('activation.platform');
  const usernameAnchor = useGuideAnchor('activation.username');
  const recipientAnchor = useGuideAnchor('activation.recipient');
  const contactAnchor = useGuideAnchor('activation.contact');
  const paymentMethodAnchor = useGuideAnchor('activation.payment-method');
  const paymentReviewAnchor = useGuideAnchor('activation.payment-review');
  const resultAnchor = useGuideAnchor('activation.result');
  useGuideProgress({source: 'activation', stage: checkoutReview.open ? 'review' : qrOrder ? 'waiting' : currentStep,
    target: currentStep === 'platform' ? 'activation.platform' : currentStep === 'username'
      ? userInfo && (!(isLunakeyPlan || isManualLocketPlan) || lunakeyToken) ? 'activation.recipient' : 'activation.username'
      : currentStep === 'contact' ? 'activation.contact' : currentStep === 'payment'
      ? guidePaymentChosen ? 'activation.payment-review' : 'activation.payment-method' : undefined,
    pendingPayment: !!qrOrder && ['pending', 'underpaid', 'review_needed'].includes(qrOrder.status), uncertain: !!pendingPurchase,
    orderStatus: currentStep === 'completed' ? providerStatus || queueStatus : null});
  useEffect(() => {if (currentStep !== 'payment') setGuidePaymentChosen(false);}, [currentStep]);

  const stepAfterPlatform = (plan: PlanItem, platform: DevicePlatform): WizardStep => {
    const mode = getFulfillmentMode(plan, platform);
    if (mode === 'auto_activation' || isManualLocketProvider(plan.activation_provider)) return 'username';
    if (mode === 'manual_contact') return 'contact';
    return 'payment';
  };

  // Load platform config once
  useEffect(() => {
    fetchPlatformConfig()
      .then((res) => {
        if (res && res.success) {
          setPlatformConfig(res.dns);
        }
      })
      .catch(() => {});
  }, []);

  // Copy helper with clean state feedback
  const handleCopy = (text: string, label: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedText(label);
        setTimeout(() => setCopiedText(null), 2500);
      },
      () => {}
    );
  };

  const maskZalo = (phone: string): string => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length <= 6) return phone;
    return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
  };

  interface StepDef {
    id: WizardStep;
    label: string;
  }

  const getActiveSteps = (): StepDef[] => {
    const list: StepDef[] = [{ id: 'plan', label: 'Gói dịch vụ' }];
    if (!selectedPlan || (selectedPlan.supported_platforms === 'all' && !isSpotifyPlan)) {
      list.push({ id: 'platform', label: 'Thiết bị' });
    }
    if (fulfillmentMode === 'auto_activation' || isManualLocketPlan || (!selectedPlan && !selectedPlatform)) {
      list.push({ id: 'username', label: 'Tài khoản' });
    }
    if (fulfillmentMode === 'manual_contact') {
      list.push({ id: 'contact', label: isSpotifyPlan ? 'Tài khoản Spotify' : 'Liên hệ' });
    }
    list.push({ id: 'payment', label: 'Thanh toán' });
    list.push({
      id: 'completed',
      label: fulfillmentMode === 'manual_contact' ? 'Gửi đơn' : fulfillmentMode === 'apk_download' ? 'Tải APK' : 'Kích hoạt',
    });
    return list;
  };

  const getPreviousStep = (): WizardStep => {
    const steps = getActiveSteps();
    const idx = steps.findIndex((s) => s.id === currentStep);
    if (idx > 0) return steps[idx - 1].id;
    return 'plan';
  };

  const currentStepNumber = getActiveSteps().findIndex((s) => s.id === currentStep) + 1;

  // Step 1: Select plan
  const handleSelectPlan = (plan: PlanItem, couponCode?: string) => {
    catalogCouponRef.current = couponCode ? {planId: plan.id, code: couponCode} : null;
    setCompletedFreeTrial(false);
    couponSeqRef.current += 1;
    setIsValidatingCoupon(false);
    lookupSeqRef.current += 1;
    setIsVerifyingUser(false);
    setSelectedPlan(plan);
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponError(null);
    setUsernameInput('');
    setUserInfo(null);
    setUserVerifyError(null);
    setContactZalo('');
    setContactFacebook('');
    setContactError(null);
    setQrOrder(null);
    qrAttemptRef.current = null;
    coinAttemptRef.current = null;
    setPaymentError(null);
    setLunakeyToken(null);
    setLunakeyProfile(null);
    setLegacyGold(null);
    setAvatarError(false);
    setProviderStatus(null);
    setProviderStatusLabel(null);

    // If plan only supports a specific platform, auto-select or validate
    if (plan.service_type === 'spotify') {
      setSelectedPlatform(plan.supported_platforms === 'android' ? 'android' : 'ios');
      setCurrentStep('contact');
    } else if (plan.supported_platforms === 'ios') {
      setSelectedPlatform('ios');
      setCurrentStep(stepAfterPlatform(plan, 'ios'));
    } else if (plan.supported_platforms === 'android') {
      setSelectedPlatform('android');
      setCurrentStep(stepAfterPlatform(plan, 'android'));
    } else {
      setSelectedPlatform(null);
      setCurrentStep('platform');
    }
  };

  // Step 2: Select platform
  const handleSelectPlatform = (platform: DevicePlatform) => {
    lookupSeqRef.current += 1;
    setIsVerifyingUser(false);
    if (selectedPlan) {
      if (selectedPlan.supported_platforms !== 'all' && selectedPlan.supported_platforms !== platform) {
        return;
      }
    }
    setSelectedPlatform(platform);
    setUsernameInput('');
    setUserInfo(null);
    setUserVerifyError(null);
    setContactZalo('');
    setContactFacebook('');
    setContactError(null);
    setQrOrder(null);
    qrAttemptRef.current = null;
    coinAttemptRef.current = null;
    setPaymentError(null);
    setLunakeyToken(null);
    setLunakeyProfile(null);
    setLegacyGold(null);
    setAvatarError(false);
    setProviderStatus(null);
    setProviderStatusLabel(null);
    if (selectedPlan) setCurrentStep(stepAfterPlatform(selectedPlan, platform));
  };

  useEffect(()=>{
    if(!currentUserId || isLoadingPlans || currentStep!=='plan' || selectedPlan) return;
    const offer=readPendingOffer(currentUserId);if(!offer) return;
    const token=`${currentUserId}:${offer.code}:${offer.planIds.join(',')}`;
    if(offeredPlanRef.current===token) return;
    const available=plans.filter(plan=>offer.planIds.includes(plan.id) && plan.activation_provider==='manual_locket_pro' && isPlanAvailableForNewSale(plan));
    if(available.length===1) {offeredPlanRef.current=token;handleSelectPlan(available[0]);}
  },[currentUserId,isLoadingPlans,plans,currentStep,selectedPlan]);

  // Step 3: Verify username
  const handleVerifyUsername = async () => {
    const raw = usernameInput.trim();
    if (!raw) {
      setUserVerifyError('Vui lòng nhập Username hoặc link lời mời Locket.');
      return;
    }
    // Claim a new lookup id. Any plan/platform/username change bumps the same
    // ref, so a slower response from a previous request is discarded instead of
    // overwriting the newer selection or re-installing a stale token.
    const seq = (lookupSeqRef.current += 1);
    const isCurrent = () => lookupSeqRef.current === seq;
    setIsVerifyingUser(true);
    setUserVerifyError(null);
    setAvatarError(false);

    // LunaKey plans resolve the profile through the provider and receive a
    // server-side lookup token. The client never supplies a UID.
    if ((isLunakeyPlan || isManualLocketPlan) && selectedPlan) {
      try {
        const res = await lunakeyLookup(selectedPlan.id, raw);
        if (!isCurrent()) return;
        if (res && res.success && res.lookup_token && res.profile) {
          setLunakeyProfile(res.profile);
          setUserInfo({
            uid: res.profile.uid || '',
            username: res.profile.username || raw,
            first_name: res.profile.name || 'Locket',
            last_name: '',
            profile_picture_url: res.profile.avatar || '',
          });
          // The backend blocks an account that already has Gold unless the plan
          // allows renewal. Mirror it here: show the profile + Gold status, but
          // do not keep a token that would let the purchase proceed.
          const blocked = res.profile.has_gold !== false && !selectedPlan.existing_gold_supported;
          setLunakeyToken(blocked ? null : res.lookup_token);
          if (blocked) {
            setUserVerifyError('Tài khoản đang có Gold. Gói này chưa hỗ trợ gia hạn — vui lòng chọn gói gia hạn.');
          }
        } else {
          setUserVerifyError(res.msg || 'Không tìm thấy tài khoản Locket. Vui lòng kiểm tra lại.');
          setUserInfo(null);
          setLunakeyToken(null);
          setLunakeyProfile(null);
        }
      } catch (err: any) {
        if (!isCurrent()) return;
        setUserVerifyError(err.message || 'Lỗi kết nối khi tra cứu tài khoản.');
        setUserInfo(null);
        setLunakeyToken(null);
        setLunakeyProfile(null);
      } finally {
        if (isCurrent()) setIsVerifyingUser(false);
      }
      return;
    }

    try {
      const res = await fetchUserInfo(raw);
      if (!isCurrent()) return;
      if (res && res.success && res.data) {
        let gold: GoldCheckResponse;
        try {
          gold = await fetchGoldCheck(raw);
        } catch {
          // Fail-open: API unreachable → allow purchase (treat as new user)
          gold = { success: true, is_gold: false, already_registered: false, blocked: false, error: null, is_renewal: false };
        }
        if (!isCurrent()) return;
        setLegacyGold(gold);
        const blockMessage = getGoldBlockMessage(gold);
        if (blockMessage) {
          setUserVerifyError(blockMessage);
          setUserInfo(null);
          setGoldBlockMessage(blockMessage);
          return;
        }
        setUserInfo(res.data);
      } else {
        setUserVerifyError(res.msg || 'Không tìm thấy tài khoản Locket. Vui lòng kiểm tra lại.');
        setUserInfo(null);
      }
    } catch (err: any) {
      if (!isCurrent()) return;
      setUserVerifyError(err.message || 'Lỗi kết nối khi xác thực tài khoản.');
      setUserInfo(null);
    } finally {
      if (isCurrent()) setIsVerifyingUser(false);
    }
  };

  const handleContinueContact = () => {
    if (isSpotifyPlan && !normalizeSpotifyAccount(usernameInput)) {
      setContactError('Vui lòng nhập link hồ sơ hoặc UID Spotify hợp lệ.');
      return;
    }
    const zaloDigits = contactZalo.replace(/[\s.()\-]/g, '');
    let facebookValid = false;
    try {
      const parsed = new URL(contactFacebook.trim());
      facebookValid = parsed.protocol === 'https:' && ['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(parsed.hostname.toLowerCase()) && parsed.pathname !== '/';
    } catch {}
    if (isManualLocketPlan && !contactZalo.trim() && !contactFacebook.trim()) {
      setContactError('Vui lòng nhập số điện thoại Zalo hoặc link Facebook để Admin liên hệ.');
      return;
    }
    if (((!isSpotifyPlan && !isManualLocketPlan) || contactZalo.trim()) && !/^\+?\d{9,15}$/.test(zaloDigits)) {
      setContactError('Số điện thoại Zalo phải có từ 9 đến 15 chữ số.');
      return;
    }
    if (((!isSpotifyPlan && !isManualLocketPlan) || contactFacebook.trim()) && !facebookValid) {
      setContactError('Vui lòng nhập link Facebook đầy đủ, bắt đầu bằng https://facebook.com/...');
      return;
    }
    setContactError(null);
    setCurrentStep('payment');
  };

  // Coupon handlers
  const closeActiveQrOrder = async (): Promise<boolean> => {
    if (!qrOrder) return true;
    try {
      await cancelPayment(qrOrder.payment_ref || qrOrder.payment_code);
      refreshPackageCouponOffers();
      setQrOrder(null);
      qrAttemptRef.current = null;
      return true;
    } catch (err: any) {
      setPaymentError(err.message || 'Không thể đóng mã QR hiện tại. Vui lòng kiểm tra trạng thái thanh toán.');
      return false;
    }
  };

  const handleApplyCoupon = async (offeredCode?:string) => {
    if (!selectedPlan || isValidatingCoupon) return;
    const cleanCode = (offeredCode || couponInput).trim().toUpperCase();
    if (!cleanCode) {
      setCouponError('Vui lòng nhập mã giảm giá.');
      return;
    }

    const sequence = ++couponSeqRef.current;
    try {
      setIsValidatingCoupon(true);
      setCouponError(null);
      const res = await validateCoupon(cleanCode, selectedPlan.id);
      if (sequence !== couponSeqRef.current) return;
      if (res.success && res.valid) {
        if (!(await closeActiveQrOrder())) {
          if (sequence !== couponSeqRef.current) return;
          setCouponError('Không thể đổi giá khi mã QR hiện tại chưa được đóng.');
          return;
        }
        if (sequence !== couponSeqRef.current) return;
        setAppliedCoupon({
          code: res.code || cleanCode,
          normalized_code: res.normalized_code || cleanCode,
          coupon_name: res.coupon_name,
          discount_type: res.discount_type || 'percent',
          discount_value: res.discount_value || 0,
          original_vnd: res.original_vnd ?? selectedPlan.price_vnd,
          original_coin: res.original_coin ?? selectedPlan.price_coin,
          discount_vnd: res.discount_vnd ?? 0,
          discount_coin: res.discount_coin ?? 0,
          final_vnd: res.final_vnd ?? selectedPlan.price_vnd,
          final_coin: res.final_coin ?? selectedPlan.price_coin,
          message: res.message,
        });
        notifyCouponApplied(toast,{code:res.code||cleanCode,discount_vnd:res.discount_vnd??0,final_vnd:res.final_vnd??selectedPlan.price_vnd},`pro:${currentUserId}`);
        // Clear existing QR order so a new one is created with discounted price
        if (qrOrder) {
          setQrOrder(null);
          qrAttemptRef.current = null;
        }
      } else {
        setAppliedCoupon(null);
        setCouponError(res.message || 'Mã giảm giá không hợp lệ hoặc không đủ điều kiện.');
      }
    } catch (err: any) {
      if (sequence !== couponSeqRef.current) return;
      setAppliedCoupon(null);
      setCouponError(err.message || 'Không thể xác thực mã giảm giá lúc này.');
    } finally {
      if (sequence === couponSeqRef.current) setIsValidatingCoupon(false);
    }
  };

  const handleRemoveCoupon = async () => {
    if (!(await closeActiveQrOrder())) {
      setCouponError('Không thể bỏ mã khi QR hiện tại chưa được đóng.');
      return;
    }
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
    if (qrOrder) {
      setQrOrder(null);
      qrAttemptRef.current = null;
    }
  };

  useEffect(()=>{
    if(!currentUserId || currentStep!=='payment' || !selectedPlan || isTrialPlan || selectedPlan.activation_provider!=='manual_locket_pro'
      || appliedCoupon || couponInput.trim() || isValidatingCoupon || qrOrder || pendingPurchase || checkoutReview.open || isProcessingPayment) return;
    const selectedOffer=catalogCouponRef.current;
    if(selectedOffer?.planId===selectedPlan.id) {
      catalogCouponRef.current=null;
      setCouponInput(selectedOffer.code);
      void handleApplyCoupon(selectedOffer.code);
      return;
    }
    const offer=readPendingOffer(currentUserId);
    if(!offer || !offer.planIds.includes(selectedPlan.id)) return;
    const token=`${currentUserId}:${offer.code}:${selectedPlan.id}`;
    if(offeredCouponRef.current===token) return;
    offeredCouponRef.current=token;
    setCouponInput(offer.code);
    clearPendingOffer(currentUserId);
    void handleApplyCoupon(offer.code);
  },[currentUserId,currentStep,selectedPlan,appliedCoupon,couponInput,isValidatingCoupon,qrOrder,pendingPurchase,checkoutReview.open,isProcessingPayment]);

  // Financial attempts are created only after the shared review is confirmed.
  const executePayment = async (draft: ActivationDraft, reviewToken: string): Promise<PurchaseExecution> => {
    if (paymentInFlight.current) return 'uncertain';
    paymentInFlight.current = true;
    setIsProcessingPayment(true);
    setPaymentError(null);
    const attemptRef = draft.method === 'coin' ? coinAttemptRef : qrAttemptRef;
    const signature = JSON.stringify(draft);
    const attempt = attemptRef.current ?? {key: crypto.randomUUID(), signature, draft, reviewToken};
    attemptRef.current = attempt;
    try {
      if (attempt.signature !== signature) throw new Error('Hãy kiểm tra giao dịch đang chờ trước khi đổi thông tin mua.');
      const data = {plan_id: attempt.draft.plan_id, platform: attempt.draft.platform, username: attempt.draft.username,
        contact_zalo: attempt.draft.contact_zalo, contact_facebook: attempt.draft.contact_facebook,
        coupon_code: attempt.draft.coupon_code, lookup_token: attempt.draft.lookup_token,
        idempotency_key: attempt.key, review_token: attempt.reviewToken};
      if (draft.method === 'coin') {
        const res = await purchasePlanWithCoin(data);
        if (!res?.success) throw new Error(res?.msg || 'Thanh toán bằng Coin thất bại.');
        setCompletedFreeTrial(!!res.order?.is_free_trial);
        const toastKey = `coin-order-${res.activation_order_id}`;
        if (!notifiedPurchasesRef.current.has(toastKey)) {
          notifiedPurchasesRef.current.add(toastKey);
          toast.success(
            res.order?.is_free_trial ? 'Đã nhận lượt dùng thử miễn phí' : 'Mua gói thành công',
            `Đơn hàng đã được tiếp nhận và đang chuyển sang bước xử lý.`,
            { duration: 6_000, dedupeKey: toastKey }
          );
        }
        setActivationOrderId(res.activation_order_id);
        setQueueClientId(res.client_id || null);
        setQueueStatus(res.status === 'queued' ? 'waiting' : res.status);
        setCurrentStep('completed');
        onRefreshWallet();
        // Clear gold check cache so backend re-checks on next access
        clearGoldCheckCache(draft.username);
        if (onOrderCreated) onOrderCreated(res.activation_order_id);
      } else {
        const res = await createPlanPayment(data);
        if (!res?.success) throw new Error(res?.msg || 'Không thể tạo mã thanh toán VietQR.');
        setActivationOrderId(res.activation_order_id);
        setQrOrder({
          payment_id: res.payment_id,
          payment_code: res.payment_code,
          payment_ref: res.payment_ref,
          transfer_code: res.transfer_code,
          amount_vnd: res.amount_vnd,
          coin_amount: res.coin_amount,
          qr_url: res.qr_url,
          expires_at: res.expires_at,
          server_time: res.server_time,
          status: res.status || 'pending',
          bank_config: res.bank_config,
          purpose: 'plan_purchase',
          plan_name: selectedPlan?.name,
          locket_username: draft.username,
          platform: draft.platform,
        });
        // Clear gold check cache so backend re-checks on next access
        clearGoldCheckCache(draft.username);
      }
      attemptRef.current = null;
      setPendingPurchase(null);
      refreshPackageCouponOffers();
      return 'created';
    } catch (reason) {
      const uncertain = !(reason instanceof ApiError) || reason.status === 0 || reason.status === 408 || reason.status >= 500;
      setPaymentError(reason instanceof Error ? reason.message : 'Chưa xác định được kết quả thanh toán.');
      if (uncertain) {setPendingPurchase(attempt); return 'uncertain';}
      attemptRef.current = null;
      setPendingPurchase(null);
      throw reason;
    } finally {
      paymentInFlight.current = false;
      setIsProcessingPayment(false);
    }
  };

  const requestPayment = (method: 'coin' | 'qr') => {
    if (!selectedPlan || !selectedPlatform || !fulfillmentMode || paymentInFlight.current || pendingPurchase) return;
    checkoutReview.request({source: 'activation', method, plan_id: selectedPlan.id, platform: selectedPlatform,
      username: usernameInput.trim(), contact_zalo: contactZalo.trim(), contact_facebook: contactFacebook.trim(),
      coupon_code: appliedCoupon?.code, lookup_token: lunakeyToken || undefined},
      (draft, review) => executePayment(draft, review.review_token));
  };

  const handleRenewQrOrder = async () => {
    if (!qrOrder) return;
    setIsRenewingQr(true);
    setRenewQrError(null);
    try {
      const res = await renewPayment(qrOrder.payment_ref || qrOrder.payment_code);
      if (res && res.success && res.payment) {
        setQrOrder({
          payment_id: res.payment.id,
          payment_code: res.payment.payment_code,
          payment_ref: res.payment.payment_ref,
          transfer_code: res.payment.transfer_code,
          amount_vnd: res.payment.amount_vnd,
          coin_amount: res.payment.coin_amount,
          qr_url: res.payment.qr_url || '',
          expires_at: res.payment.expires_at,
          server_time: res.payment.server_time,
          status: res.payment.status,
          bank_config: res.payment.bank_config,
          purpose: 'plan_purchase',
          plan_name: selectedPlan?.name,
          locket_username: usernameInput.trim(),
          platform: selectedPlatform || undefined,
        });
      } else {
        setRenewQrError(res.msg || 'Không thể gia hạn mã thanh toán.');
      }
    } catch (err: any) {
      setRenewQrError(err.message || 'Lỗi khi gia hạn mã thanh toán.');
    } finally {
      setIsRenewingQr(false);
    }
  };

  // Poll QR payment status
  usePaymentPolling({
    paymentCode: qrOrder?.payment_code || null,
    enabled: currentStep === 'payment' && !!qrOrder,
    onStatusChange: (newStatus, _payment, activationOrder) => {
      setQrOrder((prev) =>
        prev
          ? {
              ...prev,
              status: newStatus,
            }
          : null
      );
      if (newStatus === 'paid') {
        const paidOrderId = activationOrder?.id || activationOrderId;
        const toastKey = `qr-payment-${_payment.id}`;
        if (!notifiedPurchasesRef.current.has(toastKey)) {
          notifiedPurchasesRef.current.add(toastKey);
          toast.success(
            'Thanh toán thành công',
            `Cảm ơn bạn đã mua ${selectedPlan?.name || 'gói Locket Gold'}. Hệ thống đã nhận tiền và đang xử lý đơn hàng.`,
            { duration: 6_000, dedupeKey: toastKey }
          );
        }
        if (activationOrder) {
          setActivationOrderId(activationOrder.id);
          setQueueClientId(activationOrder.queue_client_id || null);
          setQueueStatus(activationOrder.status);
        }
        setCurrentStep('completed');
        onRefreshWallet();
        if (paidOrderId && onOrderCreated) onOrderCreated(paidOrderId);
      } else if (newStatus === 'expired' || newStatus === 'cancelled') {
        setPaymentError('Mã thanh toán đã hết hạn hoặc bị hủy. Vui lòng tạo mã mới để tiếp tục.');
      }
    },
  });

  // Polling Queue status when completed/processing for auto_activation
  useEffect(() => {
    if (currentStep !== 'completed' || fulfillmentMode !== 'auto_activation' || !queueClientId || queueStatus === 'completed') return;

    let timerId: any = null;
    const pollQueue = async () => {
      try {
        const res = await fetchQueueStatus(queueClientId);
        if (res && res.success) {
          setQueueStatus(res.status);
          setQueuePosition(res.position);
          if (res.error) setQueueError(res.error);
        }
      } catch {}

      if (queueStatus !== 'completed' && queueStatus !== 'error') {
        timerId = setTimeout(pollQueue, 3000);
      }
    };

    timerId = setTimeout(pollQueue, 2500);
    return () => clearTimeout(timerId);
  }, [currentStep, fulfillmentMode, queueClientId, queueStatus]);

  // Spotify deadlines are server-owned; keep this screen in sync with admin/sweeper updates.
  useEffect(() => {
    if (currentStep !== 'completed' || (!isSpotifyPlan && !isManualLocketPlan) || !activationOrderId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let terminal = false;
      try {
        const res = await fetchOrderDetail(activationOrderId);
        if (!cancelled && res?.success && res.order) {
          setQueueStatus(res.order.status);
          terminal = ['completed', 'cancelled', 'failed', 'refunded'].includes(res.order.status);
        }
      } catch {}
      if (!cancelled && !terminal) timer = setTimeout(poll, 15_000);
    };
    timer = setTimeout(poll, 15_000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [currentStep, isSpotifyPlan, isManualLocketPlan, activationOrderId]);

  // LunaKey provider status polling (no legacy queue involved).
  useEffect(() => {
    if (currentStep !== 'completed' || !isLunakeyPlan || !activationOrderId) return;
    let cancelled = false;
    let timerId: any = null;
    let attempt = 0;
    const startedAt = Date.now();
    // Reconciliation may take a while; poll with backoff and stop after a cap
    // instead of hammering the API forever. Never fake a terminal state.
    const MAX_POLL_MS = 10 * 60 * 1000;

    const pollProvider = async () => {
      let terminal = false;
      try {
        const res = await fetchOrderDetail(activationOrderId);
        if (!cancelled && res && res.success && res.order) {
          const ps = res.order.provider_status || null;
          setProviderStatus(ps);
          setProviderStatusLabel(res.order.provider_status_label || null);
          const isTerminal = ['completed', 'failed', 'refunded', 'cancelled'].includes(ps || '');
          setQueueStatus(
            ps === 'completed' ? 'completed' : isTerminal ? 'error' : 'processing'
          );
          if (ps === 'failed') {
            setQueueError('Kích hoạt không thành công. Vui lòng liên hệ hỗ trợ để được xử lý.');
          } else if (ps === 'refunded') {
            setQueueError('Đơn đã được hoàn Coin. Bạn không cần thanh toán lại.');
          } else if (ps === 'cancelled') {
            setQueueError('Đơn đã bị hủy.');
          }
          terminal = isTerminal;
        }
      } catch {
        // Keep polling on transient errors.
      }
      if (!cancelled && !terminal) {
        if (Date.now() - startedAt >= MAX_POLL_MS) {
          setProviderPollStopped(true);
          return;
        }
        attempt += 1;
        const delay = Math.min(3000 + attempt * 500, 15000);
        timerId = setTimeout(pollProvider, delay);
      }
    };

    setProviderPollStopped(false);
    void pollProvider();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [currentStep, isLunakeyPlan, activationOrderId]);

  // Request download ticket on completion
  const handleRequestDownloadTicket = async () => {
    if (!activationOrderId && !queueClientId) return;
    setIsCreatingTicket(true);
    setTicketError(null);

    try {
      const param = { activationOrderId: activationOrderId || undefined, clientId: queueClientId || undefined };
      let res;
      if (selectedPlatform === 'ios') {
        res = await createMobileconfigDownloadTicket(param);
      } else {
        res = await createApkDownloadTicket(param);
      }

      if (res && res.success && res.download_url) {
        window.location.href = res.download_url;
      } else {
        setTicketError(res.msg || 'Không thể tạo vé tải xuống.');
      }
    } catch (err: any) {
      setTicketError(err.message || 'Lỗi khi yêu cầu vé tải.');
    } finally {
      setIsCreatingTicket(false);
    }
  };

  const handleReset = () => {
    catalogCouponRef.current=null;
    setCompletedFreeTrial(false);
    couponSeqRef.current += 1;
    setIsValidatingCoupon(false);
    lookupSeqRef.current += 1;
    setIsVerifyingUser(false);
    setCurrentStep('plan');
    setSelectedPlan(null);
    setSelectedPlatform(null);
    setUsernameInput('');
    setUserInfo(null);
    setUserVerifyError(null);
    setGoldBlockMessage(null);
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponError(null);
    setContactZalo('');
    setContactFacebook('');
    setContactError(null);
    setQrOrder(null);
    qrAttemptRef.current = null;
    coinAttemptRef.current = null;
    setPaymentError(null);
    setActivationOrderId(null);
    setQueueClientId(null);
    setQueueStatus('waiting');
    setLunakeyToken(null);
    setLunakeyProfile(null);
    setLegacyGold(null);
    setAvatarError(false);
    setProviderStatus(null);
    setProviderStatusLabel(null);
    setDnsAcknowledged(false);
  };

  // ---- Lookup card model (LunaKey provider profile; legacy fallback) ----
  const cardName = (
    lunakeyProfile?.name
    || [userInfo?.first_name, userInfo?.last_name].filter(Boolean).join(' ')
    || userInfo?.username
    || ''
  ).trim();
  const cardUsername = (lunakeyProfile?.username || userInfo?.username || usernameInput.trim()).replace(/^@+/, '');
  const cardAvatar = lunakeyProfile?.avatar || userInfo?.profile_picture_url || null;
  const cardUid = lunakeyProfile?.uid || userInfo?.uid || null;
  const hasGold: boolean | null = lunakeyProfile
    ? (typeof lunakeyProfile.has_gold === 'boolean' ? lunakeyProfile.has_gold : null)
    : (legacyGold ? legacyGold.is_gold : null);
  const goldExpiry = lunakeyProfile?.gold_expiry || legacyGold?.expires_date || null;
  const expiryMs = goldExpiry ? new Date(goldExpiry).getTime() : NaN;
  const hasValidExpiry = Number.isFinite(expiryMs);
  const goldExpired = hasValidExpiry && expiryMs < Date.now();
  const daysLeft = goldDaysLeft({
    gold_days_left: lunakeyProfile?.gold_days_left ?? null,
    gold_expiry: hasValidExpiry ? goldExpiry : null,
  });
  const liveGold = hasGold === true && !goldExpired;
  const canProceedWithGold = !(isLunakeyPlan || isManualLocketPlan) || Boolean(lunakeyToken);

  if (selectedPlan?.service_type === 'spotify') return <SpotifyCheckout key={selectedPlan.id}
    plan={selectedPlan} balance={userCoinBalance}
    onBack={() => { setSelectedPlan(null); setCurrentStep('plan'); }}
    onRefreshWallet={onRefreshWallet} onGoToTopup={onGoToTopup} onOrderCreated={onOrderCreated} />;

  const renderPlanCatalog = (keyCatalog?: KeyCatalogState) => <PlanCatalog
    plans={plans.filter(isPlanAvailableForNewSale)} isLoading={isLoadingPlans}
    couponUserId={currentUserId} selectedPlanId={selectedPlan?.id} onSelectPlan={handleSelectPlan} keyCatalog={keyCatalog} serviceScope={serviceScope} />;

  return (
    <div className="space-y-5">
      <PurchaseReviewDialog controller={checkoutReview} />
      {pendingPurchase && <div role="alert" className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
        <p>Chưa xác định được kết quả lần mua trước. Hãy kiểm tra đơn đang chờ trước khi mua thêm.</p>
        <button type="button" disabled={isProcessingPayment} onClick={() => void executePayment(pendingPurchase.draft, pendingPurchase.reviewToken).catch(() => {})} className="min-h-11 rounded-xl bg-amber-500 px-4 font-bold text-zinc-950 disabled:opacity-50">Thử lại đơn đang chờ xác nhận</button>
        {onGoToOrders && <button type="button" onClick={onGoToOrders} className="ml-3 min-h-11 font-semibold underline">Xem đơn của tôi</button>}
      </div>}
      <fieldset disabled={!!pendingPurchase || isProcessingPayment} className="m-0 min-w-0 space-y-5 border-0 p-0">
      {/* Stepper Header */}
      <div aria-label="Tiến trình nâng cấp" className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-4 overflow-x-auto">
        <div className="flex items-center gap-2 sm:gap-4 min-w-max text-xs sm:text-sm font-semibold">
          {getActiveSteps().map((stepItem, index, arr) => {
            const isCurrent = currentStep === stepItem.id;
            const currentIdx = arr.findIndex((s) => s.id === currentStep);
            const isPassed = currentIdx > index;

            return (
              <React.Fragment key={stepItem.id}>
                <div
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center gap-1.5 ${
                    isCurrent
                      ? 'text-amber-600 dark:text-amber-400 font-bold'
                      : isPassed
                      ? 'text-zinc-800 dark:text-zinc-200'
                      : 'text-zinc-400'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] ${
                      isCurrent
                        ? 'border-amber-500 bg-amber-500 text-zinc-950 font-bold'
                        : isPassed
                        ? 'border-zinc-700 bg-zinc-800 text-zinc-200'
                        : 'border-current'
                    }`}
                  >
                    {isPassed ? <Check className="h-3 w-3" /> : index + 1}
                  </span>
                  <span className={isCurrent ? '' : 'sr-only sm:not-sr-only'}>{stepItem.label}</span>
                </div>
                {index < arr.length - 1 && (
                  <span className="text-zinc-300 dark:text-zinc-700">/</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {currentStep !== 'plan' && currentStep !== 'completed' && (
          <button
            type="button"
            onClick={handleReset}
            data-guide-back
            className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors shrink-0 ml-4"
          >
            Làm lại từ đầu
          </button>
        )}
      </div>

      {/* Step 1: Chọn gói */}
      {currentStep === 'plan' && (
        <div className="space-y-4">
          <div ref={planAnchor} className="empty:hidden" />
          <div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              {serviceScope === 'pro' ? 'Chọn gói Locket Gold Pro 6 in 1' : `Bước ${currentStepNumber}: Lựa chọn gói dịch vụ`}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Chọn thời hạn và quyền lợi phù hợp với nhu cầu của bạn.
            </p>
          </div>
          {includeLocketKeys && serviceScope !== 'pro'
            ? <NetflixStore userId={currentUserId} productType="locket" onCouponApplied={quote=>notifyCouponApplied(toast,quote,`key:${currentUserId}`)} embedded onBalanceChanged={onRefreshWallet} renderCatalog={renderPlanCatalog} onGoToOrders={onGoToOrders} />
            : renderPlanCatalog()}
        </div>
      )}

      {/* Step 2: Chọn thiết bị */}
      {currentStep === 'platform' && selectedPlan && (
        <div className="space-y-5 max-w-3xl">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              Bước {currentStepNumber}: Chọn thiết bị kích hoạt
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Gói đã chọn: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedPlan.name}</span>. Vui lòng chọn hệ điều hành bạn đang sử dụng.
            </p>
          </div>

          <div ref={platformAnchor} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* iOS Option */}
            <button
              type="button"
              disabled={selectedPlan.supported_platforms === 'android'}
              onClick={() => handleSelectPlatform('ios')}
              className={`flex min-h-40 flex-col items-center justify-center rounded-3xl border p-5 text-center transition-all ${
                selectedPlatform === 'ios'
                  ? 'border-amber-500 bg-amber-500/10 shadow-md ring-2 ring-amber-500/20'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-amber-500/40'
              } ${
                selectedPlan.supported_platforms === 'android'
                  ? 'opacity-40 cursor-not-allowed'
                  : ''
              }`}
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 mb-3">
                <Apple className="h-7 w-7" />
              </div>
              <span className="text-sm font-bold text-zinc-900 dark:text-white">iPhone / iPad</span>
              <span className="mt-1 text-[11px] text-zinc-500">Hệ điều hành iOS</span>
              {selectedPlan.supported_platforms === 'android' && (
                <span className="mt-2 text-[10px] text-rose-500">Gói này không hỗ trợ iOS</span>
              )}
            </button>

            {/* Android Option */}
            <button
              type="button"
              disabled={selectedPlan.supported_platforms === 'ios'}
              onClick={() => handleSelectPlatform('android')}
              className={`flex min-h-40 flex-col items-center justify-center rounded-3xl border p-5 text-center transition-all ${
                selectedPlatform === 'android'
                  ? 'border-amber-500 bg-amber-500/10 shadow-md ring-2 ring-amber-500/20'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-amber-500/40'
              } ${
                selectedPlan.supported_platforms === 'ios'
                  ? 'opacity-40 cursor-not-allowed'
                  : ''
              }`}
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 mb-3">
                <Smartphone className="h-7 w-7" />
              </div>
              <span className="text-sm font-bold text-zinc-900 dark:text-white">Điện thoại Android</span>
              <span className="mt-1 text-[11px] text-zinc-500">Samsung, Xiaomi, Oppo...</span>
              {selectedPlan.supported_platforms === 'ios' && (
                <span className="mt-2 text-[10px] text-rose-500">Gói này không hỗ trợ Android</span>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between pt-4">
            <button
              type="button"
              onClick={() => setCurrentStep(getPreviousStep())}
              data-guide-back
              className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Quay lại</span>
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Tra cứu tài khoản Locket (auto_activation) */}
      {currentStep === 'username' && isManualProPlan && selectedPlan && selectedPlatform && (
        <div className="max-w-3xl space-y-5">
          <div><h3 className="text-base font-bold text-zinc-900 sm:text-lg dark:text-white">Bước {currentStepNumber}: Tài khoản nhận Pro 6 in 1</h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Nhập username hoặc dán link Locket của tài khoản bạn muốn admin xử lý.</p></div>
          <div ref={usernameAnchor} data-guide-back>
            <ProRecipientForm value={usernameInput} onChange={setUsernameInput} onBack={() => setCurrentStep(getPreviousStep())}
              onContinue={recipient => { setUsernameInput(recipient); setLunakeyToken(null); setUserVerifyError(null); setCurrentStep('contact'); }} />
          </div>
        </div>
      )}
      {currentStep === 'username' && !isManualProPlan && selectedPlan && selectedPlatform && (
        <div className="space-y-5 max-w-3xl">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              Bước {currentStepNumber}: Tra cứu tài khoản Locket
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Nhập username hoặc liên kết Locket để kiểm tra thông tin và trạng thái Gold.
            </p>
          </div>

          <div ref={usernameAnchor} data-guide-back className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label htmlFor="lk-username-input" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                @ Nhập Username hoặc Liên kết Locket:
              </label>
              <span className="text-[11px] text-zinc-400">Hỗ trợ link: locket.camera/links/...</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  id="lk-username-input"
                  type="text"
                  value={usernameInput}
                  onChange={(e) => {
                    lookupSeqRef.current += 1;
                    setUsernameInput(e.target.value);
                    setUserInfo(null);
                    setUserVerifyError(null);
                    // Changing the input invalidates the server-side confirmation.
                    setLunakeyToken(null);
                    setLunakeyProfile(null);
                    setLegacyGold(null);
                    setAvatarError(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isVerifyingUser && usernameInput.trim()) {
                      e.preventDefault();
                      void handleVerifyUsername();
                    }
                  }}
                  placeholder="VD: huydev204 hoặc https://locket.camera/links/..."
                  disabled={isVerifyingUser}
                  className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-4 py-3 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>
              <button
                type="button"
                disabled={isVerifyingUser || !usernameInput.trim()}
                onClick={handleVerifyUsername}
                className="gold-primary shrink-0 rounded-2xl px-5 py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
              >
                {isVerifyingUser ? (
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                <span>Tra cứu</span>
              </button>
            </div>

            {userVerifyError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{userVerifyError}</span>
              </p>
            )}

            {/* Profile card — every field comes from the provider response */}
            {userInfo && (
              <div className="overflow-hidden rounded-3xl border border-amber-500/40 bg-white dark:bg-zinc-900/70">
                <div className="flex items-center gap-3.5 p-4">
                  {cardAvatar && !avatarError ? (
                    <img
                      src={cardAvatar}
                      alt={cardUsername || 'Locket avatar'}
                      onError={() => setAvatarError(true)}
                      className="h-14 w-14 shrink-0 rounded-full border-2 border-amber-500/40 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-lg font-bold text-amber-600 dark:text-amber-400">
                      {(cardUsername || 'L').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="truncate text-sm font-bold text-zinc-900 dark:text-white sm:text-base">
                        {cardName || cardUsername || 'Locket User'}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        @{cardUsername || 'unknown'}
                      </span>
                    </div>
                    <p className="mt-1 break-all text-[11px] text-zinc-500 dark:text-zinc-400">
                      UID: {cardUid || '—'}
                    </p>
                  </div>
                </div>

                {/* Gold status bar */}
                {hasGold !== null && (
                  <div className="flex flex-col gap-2 border-t border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      {liveGold ? (
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 sm:text-sm">
                          <Crown className="h-4 w-4 shrink-0" />
                          Đang có Locket Gold{daysLeft != null ? ` (${daysLeft} ngày còn lại)` : ''}
                        </span>
                      ) : hasGold === true ? (
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 sm:text-sm">
                          <AlertCircle className="h-4 w-4 shrink-0" />
                          Locket Gold đã hết hạn
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 sm:text-sm">
                          Chưa có Locket Gold
                        </span>
                      )}
                      {hasValidExpiry && (
                        <span className="mt-0.5 block text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                          Hết hạn: {new Date(expiryMs).toLocaleDateString('vi-VN')}
                        </span>
                      )}
                    </div>
                    {hasGold === true && (
                      <button
                        type="button"
                        disabled={!canProceedWithGold || isVerifyingUser}
                        onClick={() => {
                          if (canProceedWithGold) setCurrentStep(isManualLocketPlan ? 'contact' : 'payment');
                        }}
                        className="gold-secondary shrink-0 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-all disabled:opacity-50"
                      >
                        Gia hạn thêm
                      </button>
                    )}
                  </div>
                )}
                {hasGold === true && isLunakeyPlan && !lunakeyToken && (
                  <p className="px-4 pb-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Gói này chưa hỗ trợ gia hạn tài khoản đang có Gold. Vui lòng chọn gói gia hạn.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setCurrentStep(getPreviousStep())}
              data-guide-back
              className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Quay lại</span>
            </button>

            <button
              type="button"
              disabled={!userInfo || isVerifyingUser || !canProceedWithGold}
              ref={recipientAnchor}
              onClick={() => {
                if (!userInfo || !canProceedWithGold) return;
                setCurrentStep(isManualLocketPlan ? 'contact' : 'payment');
              }}
              className="gold-primary rounded-2xl px-6 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <span>{isManualLocketPlan ? 'Tiếp tục nhập liên hệ' : 'Tiếp tục thanh toán'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Thông tin liên hệ cho gói Admin xử lý (manual_contact) */}
      {currentStep === 'contact' && selectedPlan && selectedPlatform && (
        <div className="space-y-5 max-w-3xl">
          {isManualLocketPlan && <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{manualLocketWaitMessage(selectedPlan?.activation_provider)}</p>}
          <div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              Bước {currentStepNumber}: {isSpotifyPlan ? 'Nhập tài khoản Spotify cần nâng cấp' : 'Thông tin để Admin liên hệ'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isManualLocketPlan ? 'Vui lòng nhập ít nhất một thông tin: số điện thoại Zalo hoặc link Facebook để Admin liên hệ.' : isSpotifyPlan ? 'Không cần mật khẩu. Zalo và Facebook không bắt buộc; cung cấp để shop tiện liên hệ hỗ trợ.' : 'Gói dịch vụ này được Admin xử lý và bàn giao trực tiếp. Vui lòng cung cấp số điện thoại Zalo và liên kết Facebook của bạn.'}
            </p>
          </div>

          <div ref={contactAnchor} className="space-y-4">
          <div className="space-y-4 rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-5">
            {isSpotifyPlan && (
              <div>
                <label htmlFor="spotify-account" className="mb-1.5 block text-xs font-bold text-zinc-700 dark:text-zinc-300">Link hồ sơ hoặc UID Spotify *</label>
                <input id="spotify-account" required value={usernameInput}
                  onChange={(e) => { setUsernameInput(e.target.value); setContactError(null); }}
                  placeholder="Link hồ sơ hoặc UID Spotify" autoComplete="off" maxLength={512}
                  className="w-full rounded-2xl border border-emerald-500/50 bg-white dark:bg-zinc-950 px-4 py-3 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                <p className="mt-2 text-xs text-zinc-500">Spotify → Hồ sơ → Chia sẻ → Sao chép liên kết.</p>
              </div>
            )}
            <div>
              <label htmlFor="order-contact-zalo" className="mb-1.5 block text-xs font-bold text-zinc-700 dark:text-zinc-300">Số điện thoại Zalo {isManualLocketPlan ? '(hoặc Facebook)' : isSpotifyPlan ? '(không bắt buộc)' : '*'}</label>
              <input
                id="order-contact-zalo"
                type="tel"
                value={contactZalo}
                onChange={(e) => { setContactZalo(e.target.value); setContactError(null); }}
                placeholder="VD: 0912345678"
                autoComplete="tel"
                className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-4 py-3 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label htmlFor="order-contact-facebook" className="mb-1.5 block text-xs font-bold text-zinc-700 dark:text-zinc-300">Link Facebook liên hệ {isManualLocketPlan ? '(hoặc Zalo)' : isSpotifyPlan ? '(không bắt buộc)' : '*'}</label>
              <input
                id="order-contact-facebook"
                type="url"
                value={contactFacebook}
                onChange={(e) => { setContactFacebook(e.target.value); setContactError(null); }}
                placeholder="https://facebook.com/ten.tai.khoan"
                autoComplete="url"
                className="w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-4 py-3 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            {contactError && (
              <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {contactError}
              </p>
            )}
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Chúng tôi cam kết bảo mật thông tin liên hệ và chỉ sử dụng cho mục đích kích hoạt đơn hàng này.
            </p>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <button type="button" data-guide-back onClick={() => setCurrentStep(getPreviousStep())} className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
              <ArrowLeft className="h-4 w-4" /> Quay lại
            </button>
            <button type="button" onClick={handleContinueContact} disabled={isSpotifyPlan ? !usernameInput.trim() : isManualLocketPlan ? !contactZalo.trim() && !contactFacebook.trim() : !contactZalo.trim() || !contactFacebook.trim()} className={`${isSpotifyPlan ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'gold-primary'} rounded-2xl px-6 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 disabled:opacity-50`}>
              Tiếp tục thanh toán <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          </div>
        </div>
      )}

      {/* Step 4: Thanh toán */}
      {currentStep === 'payment' && selectedPlan && selectedPlatform && (() => {
        const effectivePriceVnd = appliedCoupon ? appliedCoupon.final_vnd : selectedPlan.price_vnd;
        const effectivePriceCoin = appliedCoupon ? appliedCoupon.final_coin : selectedPlan.price_coin;
        const discountAmountVnd = appliedCoupon ? appliedCoupon.discount_vnd : 0;
        const discountAmountCoin = appliedCoupon ? appliedCoupon.discount_coin : 0;

        return (
        <div className="space-y-5 max-w-3xl">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              Bước {currentStepNumber}: Chọn phương thức thanh toán
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Đơn hàng: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedPlan.name}</span>
            </p>
          </div>

          {isTrialPlan && <ProTrialNotice state={trial} />}
          {freeTrial && !qrOrder && <div ref={paymentMethodAnchor} className="space-y-3">
            <p className="text-sm font-semibold">Tổng thanh toán: 0đ. Không cần nạp Coin hoặc chuyển khoản.</p>
            <button type="button" ref={paymentReviewAnchor} disabled={isProcessingPayment || !!pendingPurchase}
              onClick={() => {setGuidePaymentChosen(true); requestPayment('coin');}}
              className="gold-primary min-h-11 w-full rounded-2xl px-4 py-3 text-sm font-bold disabled:opacity-50">Nhận dùng thử miễn phí</button>
          </div>}

          {/* Coupon Code Section */}
          {!isTrialPlan && <div data-guide-back className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                <Ticket className="h-4 w-4 text-amber-500" />
                <span>Mã giảm giá (Coupon)</span>
              </label>
              {appliedCoupon && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                  <Check className="h-3 w-3" />
                  Đã áp dụng mã
                </span>
              )}
            </div>

            {!appliedCoupon ? (
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => {
                      setCouponInput(e.target.value.toUpperCase());
                      setCouponError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyCoupon();
                      }
                    }}
                    placeholder="Nhập mã ưu đãi (VD: GOLDVIP)"
                    disabled={isValidatingCoupon}
                    className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-9 pr-3 py-2 text-xs font-mono font-bold uppercase text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={()=>void handleApplyCoupon()}
                  disabled={isValidatingCoupon || !couponInput.trim()}
                  className="gold-secondary rounded-xl px-4 py-2 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  {isValidatingCoupon ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" />
                  ) : (
                    <span>Áp dụng</span>
                  )}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-zinc-950 font-bold">
                    <Ticket className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-amber-500 text-xs">
                        {appliedCoupon.code}
                      </span>
                      {appliedCoupon.coupon_name && (
                        <span className="text-[11px] text-zinc-400 truncate">
                          ({appliedCoupon.coupon_name})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                      Giảm {new Intl.NumberFormat('vi-VN').format(appliedCoupon.discount_vnd)} đ (-{new Intl.NumberFormat('vi-VN').format(appliedCoupon.discount_coin)} Coin)
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10 transition"
                >
                  Hủy áp dụng
                </button>
              </div>
            )}

            {couponError && (
              <p className="flex items-center gap-1 text-[11px] text-rose-500">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{couponError}</span>
              </p>
            )}

            {appliedCoupon?.message && (
              <p className="text-[11px] text-zinc-400 italic">
                {appliedCoupon.message}
              </p>
            )}
          </div>}

          {/* Payment Method Selector */}
          {showPaidPayment && <div ref={paymentMethodAnchor} data-guide-back className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={async () => {
                if (paymentMethod === 'qr' && !(await closeActiveQrOrder())) return;
                setPaymentMethod('coin');
                setGuidePaymentChosen(true);
                setPaymentError(null);
              }}
              className={`flex items-center gap-3 rounded-2xl border p-4 transition-all ${
                paymentMethod === 'coin'
                  ? 'border-amber-500 bg-amber-500/10 shadow-sm ring-1 ring-amber-500/30'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-zinc-300'
              }`}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                <Coins className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">Ví xu Locket</div>
                <div className="text-[11px] text-zinc-500">
                  Số dư: <span className="font-semibold text-amber-600 dark:text-amber-400">{new Intl.NumberFormat('vi-VN').format(userCoinBalance)} Coin</span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentMethod('qr');
                setGuidePaymentChosen(true);
                setPaymentError(null);
              }}
              className={`flex items-center gap-3 rounded-2xl border p-4 transition-all ${
                paymentMethod === 'qr'
                  ? 'border-amber-500 bg-amber-500/10 shadow-sm ring-1 ring-amber-500/30'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-zinc-300'
              }`}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                <QrCode className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">VietQR Tự động</div>
                <div className="text-[11px] text-zinc-500">Ngân hàng, MoMo</div>
              </div>
            </button>
          </div>}

          {/* Error Notice */}
          {paymentError && (
            <div className="flex items-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{paymentError}</span>
            </div>
          )}

          {/* Coin Payment View */}
          {showPaidPayment && paymentMethod === 'coin' && (
            <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <span className="text-xs text-zinc-500">Giá gốc:</span>
                <span className={`text-sm font-semibold text-zinc-900 dark:text-white ${appliedCoupon ? 'line-through text-zinc-400' : ''}`}>
                  {new Intl.NumberFormat('vi-VN').format(selectedPlan.price_coin)} Coin
                </span>
              </div>
              {appliedCoupon && (
                <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Giảm giá ({appliedCoupon.code}):</span>
                  <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    -{new Intl.NumberFormat('vi-VN').format(discountAmountCoin)} Coin
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Cần thanh toán:</span>
                <span className="text-base font-black text-amber-500">
                  {new Intl.NumberFormat('vi-VN').format(effectivePriceCoin)} Coin
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <span className="text-xs text-zinc-500">Số dư hiện tại:</span>
                <span className="text-sm font-bold text-amber-600 dark:text-amber-400">
                  {new Intl.NumberFormat('vi-VN').format(userCoinBalance)} Coin
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-zinc-500">Số dư sau thanh toán:</span>
                <span
                  className={`text-sm font-bold ${
                    userCoinBalance >= effectivePriceCoin
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500'
                  }`}
                >
                  {userCoinBalance >= effectivePriceCoin
                    ? `${new Intl.NumberFormat('vi-VN').format(userCoinBalance - effectivePriceCoin)} Coin`
                    : `Thiếu ${new Intl.NumberFormat('vi-VN').format(effectivePriceCoin - userCoinBalance)} Coin`}
                </span>
              </div>

              {userCoinBalance < effectivePriceCoin ? (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onGoToTopup(effectivePriceCoin - userCoinBalance)}
                    ref={paymentReviewAnchor}
                    className="gold-primary w-full rounded-2xl py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <span>Nạp thêm {new Intl.NumberFormat('vi-VN').format(effectivePriceCoin - userCoinBalance)} Coin</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={isProcessingPayment}
                    onClick={() => requestPayment('coin')}
                    ref={paymentReviewAnchor}
                    className="gold-primary w-full rounded-2xl py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50"
                  >
                    {isProcessingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
                    ) : (
                      <Coins className="h-4 w-4" />
                    )}
                    <span>Xác nhận thanh toán ngay ({new Intl.NumberFormat('vi-VN').format(effectivePriceCoin)} Coin)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* QR Payment View */}
          {showPaidPayment && paymentMethod === 'qr' && (
            <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <span className="text-xs text-zinc-500">Giá gói:</span>
                <span className={`text-sm font-semibold text-zinc-900 dark:text-white ${appliedCoupon ? 'line-through text-zinc-400' : ''}`}>
                  {new Intl.NumberFormat('vi-VN').format(selectedPlan.price_vnd)} đ
                </span>
              </div>
              {appliedCoupon && (
                <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Giảm giá ({appliedCoupon.code}):</span>
                  <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    -{new Intl.NumberFormat('vi-VN').format(discountAmountVnd)} đ
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Cần thanh toán:</span>
                <span className="text-base font-black text-amber-500">
                  {new Intl.NumberFormat('vi-VN').format(effectivePriceVnd)} đ
                </span>
              </div>

              {isProcessingPayment && !qrOrder ? (
                <div className="flex flex-col items-center justify-center py-10 space-y-2">
                  <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
                  <span className="text-xs text-zinc-500">Đang tạo mã thanh toán VietQR...</span>
                </div>
              ) : qrOrder ? (
                <PaymentQrPanel
                  payment={qrOrder}
                  isRenewing={isRenewingQr}
                  renewError={renewQrError}
                  onRenew={handleRenewQrOrder}
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="text-xs text-zinc-500">Kiểm tra lại thông tin gói trước khi tạo mã thanh toán.</p>
                  <button
                    type="button"
                    onClick={() => requestPayment('qr')}
                    ref={paymentReviewAnchor}
                    className="gold-secondary rounded-xl px-4 py-2 text-xs font-bold"
                  >
                    Kiểm tra gói và tạo QR
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-4">
            <button
              type="button"
              onClick={async () => {
                if (!(await closeActiveQrOrder())) return;
                setCurrentStep(getPreviousStep());
              }}
              data-guide-back
              className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Quay lại</span>
            </button>
          </div>
        </div>
        );
      })()}

      {/* Step 5: Xác nhận & Hướng dẫn sau kích hoạt */}
      {currentStep === 'completed' && (
        <div ref={resultAnchor} className="space-y-5 max-w-3xl">
          {/* Status Header */}
          <div className="rounded-3xl border border-amber-500/30 bg-amber-500/[0.04] p-6 text-center space-y-3">
            {fulfillmentMode === 'manual_contact' || fulfillmentMode === 'apk_download' || queueStatus === 'completed' ? (
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-lg">
                <CheckCircle2 className="h-8 w-8" />
              </div>
            ) : queueStatus === 'error' ? (
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500 text-white shadow-lg">
                <AlertCircle className="h-8 w-8" />
              </div>
            ) : (
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shadow-md">
                <Loader2 className="h-8 w-8 animate-spin" />
              </div>
            )}

            <div>
              <h3 className="text-lg sm:text-xl font-extrabold text-zinc-900 dark:text-white">
                {isManualLocketPlan ? ({ completed: 'Admin đã hoàn thành đơn!', cancelled: 'Đơn đã bị hủy', refunded: 'Đơn đã được hoàn tiền', failed: 'Đơn xử lý không thành công', processing: 'Admin đang xử lý đơn của bạn' }[queueStatus] || 'Đã gửi đơn tới Admin!') : isSpotifyPlan ? ({ completed: 'Đơn Spotify đã hoàn thành', cancelled: 'Đơn Spotify đã bị hủy', refunded: 'Đơn Spotify đã được hoàn tiền', failed: 'Đơn Spotify xử lý không thành công' }[queueStatus] || 'Thanh toán thành công!') : fulfillmentMode === 'manual_contact'
                  ? queueStatus === 'completed'
                    ? 'Admin đã hoàn thành đơn!'
                    : queueStatus === 'processing'
                    ? 'Admin đang xử lý đơn của bạn'
                    : 'Đã gửi đơn tới Admin!'
                  : fulfillmentMode === 'apk_download'
                  ? 'Thanh toán thành công — APK đã sẵn sàng!'
                  : isLunakeyPlan
                  ? providerStatus === 'completed'
                    ? 'Kích hoạt Locket Gold thành công!'
                    : providerStatus === 'failed'
                    ? 'Kích hoạt không thành công'
                    : providerStatus === 'refunded'
                    ? 'Đơn đã được hoàn Coin'
                    : providerStatus === 'cancelled'
                    ? 'Đơn đã bị hủy'
                    : providerStatus === 'awaiting_reconciliation'
                    ? 'Đang kiểm tra kết quả kích hoạt'
                    : 'Đang xử lý kích hoạt qua LunaKey'
                  : queueStatus === 'completed'
                  ? 'Kích hoạt Locket Gold thành công!'
                  : queueStatus === 'error'
                  ? 'Kích hoạt không thành công'
                  : 'Đang xếp hàng kích hoạt tự động'}
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                {fulfillmentMode === 'auto_activation' && usernameInput.trim() && (
                  <>Tài khoản: <span className="font-bold text-zinc-800 dark:text-zinc-200">@{usernameInput.trim()}</span> · </>
                )}
                {fulfillmentMode === 'manual_contact' && contactZalo.trim() && (
                  <>Zalo: <span className="font-bold text-zinc-800 dark:text-zinc-200">{maskZalo(contactZalo)}</span> · </>
                )}
                Gói: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedPlan?.name}</span>
              </p>
            </div>

            {/* Queue position badge (legacy auto_activation only) */}
            {fulfillmentMode === 'auto_activation' && !isLunakeyPlan && queueStatus !== 'completed' && queueStatus !== 'error' && (
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-50 dark:bg-amber-950/40 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300">
                <span>Vị trí trong hàng đợi: <strong>#{queuePosition || 1}</strong></span>
              </div>
            )}

            {/* LunaKey provider status badge */}
            {isLunakeyPlan && (
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-50 dark:bg-amber-950/40 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300">
                <span>
                  {providerStatusLabel
                    || (providerStatus === 'completed'
                      ? 'Thành công'
                      : providerStatus === 'failed'
                      ? 'Thất bại'
                      : providerStatus === 'refunded'
                      ? 'Đã hoàn Coin'
                      : providerStatus === 'cancelled'
                      ? 'Đã hủy'
                      : providerStatus === 'awaiting_reconciliation'
                      ? 'Đang kiểm tra kết quả'
                      : 'Đang xử lý')}
                </span>
              </div>
            )}

            {fulfillmentMode === 'auto_activation' && queueStatus === 'error' && (
              <div className="text-xs text-rose-600 dark:text-rose-400 p-2">
                {queueError || 'Lỗi trong quá trình kích hoạt. Vui lòng liên hệ Admin để được hỗ trợ.'}
              </div>
            )}
          </div>

          {/* Fulfillment-specific Guide */}
          {completedFreeTrial && <p className="rounded-xl border border-emerald-500/30 p-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Bạn đã nhận dùng thử miễn phí · 0đ. Lượt dùng thử duy nhất của tài khoản đã được sử dụng. Admin sẽ gửi link DNS qua Zalo/Facebook bạn đã cung cấp.</p>}
          {fulfillmentMode === 'manual_contact' ? (
            /* MANUAL CONTACT VIEW */
            <div className="rounded-3xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-900/60 p-6 space-y-4">
              {isManualLocketPlan && <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">{queueStatus === 'completed' ? (selectedPlan?.activation_provider === 'manual_locket_pro' ? 'Admin đã xác nhận gửi link DNS qua Zalo/Facebook bạn đã cung cấp. Vui lòng kiểm tra tin nhắn và làm theo hướng dẫn bên dưới.' : 'Admin đã xác nhận bàn giao. Vui lòng kiểm tra Zalo/Facebook của bạn.') : ['paid', 'processing'].includes(queueStatus) ? manualLocketWaitMessage(selectedPlan?.activation_provider) : 'Vui lòng xem chi tiết đơn hàng hoặc liên hệ hỗ trợ kèm mã đơn.'}</p>}
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <h4 className="text-sm sm:text-base font-bold">{isSpotifyPlan ? 'Đã tiếp nhận đơn Spotify Premium' : 'Thông tin liên hệ đã được ghi nhận'}</h4>
              </div>
              {!isManualLocketPlan && <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {isSpotifyPlan ? (queueStatus === 'completed' ? 'Đơn hàng của bạn đã được đánh dấu hoàn thành.' : ['cancelled', 'failed', 'refunded'].includes(queueStatus) ? 'Vui lòng xem chi tiết đơn hàng hoặc liên hệ hỗ trợ kèm mã đơn.' : SPOTIFY_WAIT_MESSAGE) : <>Đơn hàng của bạn đã được chuyển vào hàng đợi xử lý của Quản trị viên. Admin sẽ chủ động liên hệ qua số Zalo <strong>{maskZalo(contactZalo)}</strong> hoặc liên kết Facebook bạn đã đăng ký để hướng dẫn và kích hoạt tài khoản.</>}
              </p>}
              {isSpotifyPlan && <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{contactZalo.trim() || contactFacebook.trim() ? SPOTIFY_CONTACT_MESSAGE : SPOTIFY_NO_CONTACT_MESSAGE}</p>}
              {contactFacebook && (
                <div>
                  <a
                    href={contactFacebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    <span>Kiểm tra liên kết Facebook đã gửi</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
              {selectedPlan?.activation_provider === 'manual_locket_pro' && <ProInstallationGuide status={queueStatus} platform={selectedPlatform || ''} />}
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 p-3.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Bạn có thể đóng trang này bất cứ lúc nào. Tiến độ xử lý và trạng thái mới nhất luôn được cập nhật theo thời gian thực trong mục <strong>Đơn kích hoạt</strong>.
              </div>
            </div>
          ) : fulfillmentMode === 'apk_download' ? (
            /* APK DOWNLOAD VIEW - Strictly NO DNS Instructions */
            <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-zinc-900/60 p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                    Tải ứng dụng Locket Gold APK
                  </h4>
                </div>
                <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  Android APK
                </span>
              </div>

              <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
                <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                  Hướng dẫn cài đặt ứng dụng Android:
                </p>
                <ol className="list-decimal pl-4 space-y-1.5 leading-relaxed">
                  <li>Nhấn nút <strong>"Tải ứng dụng Locket Gold APK"</strong> bên dưới để tải gói cài đặt an toàn.</li>
                  <li>Nếu thiết bị hiển thị cảnh báo tải file, chọn <strong>"Vẫn tải xuống"</strong>.</li>
                  <li>Mở tệp APK đã tải về và bật quyền <strong>"Cho phép cài đặt từ nguồn này" (Unknown Sources)</strong> nếu được yêu cầu.</li>
                  <li>Hoàn tất cài đặt, mở ứng dụng và đăng nhập tài khoản Locket của bạn để trải nghiệm ngay.</li>
                </ol>
              </div>

              {/* APK Download Button */}
              <div className="pt-2">
                <button
                  type="button"
                  disabled={isCreatingTicket}
                  onClick={handleRequestDownloadTicket}
                  className="gold-primary w-full rounded-2xl py-3.5 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isCreatingTicket ? (
                    <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>Tải ứng dụng Locket Gold APK</span>
                </button>
              </div>

              {ticketError && (
                <p className="text-xs text-rose-500">{ticketError}</p>
              )}

              {/* Android Security Notice */}
              <div className="rounded-2xl border border-amber-300/40 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>Lưu ý quan trọng khi cài đặt APK</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
                  Gói APK hoạt động độc lập và <strong>không yêu cầu cấu hình DNS</strong>. Nếu thiết bị đã có phiên bản Locket từ Google Play Store, vui lòng gỡ cài đặt trước để tránh xung đột chữ ký ứng dụng.
                </p>
              </div>
            </div>
          ) : isLunakeyPlan ? (
            /* LUNAKEY PROVIDER VIEW — no DNS / mobileconfig required */
            <div className="rounded-3xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-900/60 p-6 space-y-4">
              <div className="flex items-center gap-2">
                {providerStatus === 'completed' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
                ) : ['failed', 'refunded', 'cancelled'].includes(providerStatus || '') ? (
                  <AlertCircle className="h-5 w-5 text-rose-500 shrink-0" />
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin text-amber-500 shrink-0" />
                )}
                <h4 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                  {providerStatus === 'completed'
                    ? 'Kích hoạt hoàn tất'
                    : providerStatus === 'failed'
                    ? 'Kích hoạt chưa thành công'
                    : providerStatus === 'refunded'
                    ? 'Đơn đã được hoàn Coin'
                    : providerStatus === 'cancelled'
                    ? 'Đơn đã bị hủy'
                    : 'Hệ thống đang kích hoạt Gold cho tài khoản của bạn'}
                </h4>
              </div>

              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {providerStatus === 'completed'
                    ? 'Tài khoản Locket của bạn đã được ghi nhận kích hoạt thành công trên hệ thống. Để hiển thị huy hiệu Gold và các tính năng trên iPhone, bạn BẮT BUỘC phải cài đặt cấu hình DNS và bật tin cậy chứng chỉ LocketGold CA.'
                    : providerStatus === 'failed'
                    ? 'Đơn đã thanh toán nhưng chưa kích hoạt được. Đội ngũ hỗ trợ sẽ kiểm tra và xử lý; bạn không cần thanh toán lại.'
                    : providerStatus === 'refunded'
                    ? 'Đơn đã được hoàn Coin. Bạn không cần thanh toán lại; nếu cần hỗ trợ thêm vui lòng liên hệ shop.'
                    : providerStatus === 'cancelled'
                    ? 'Đơn đã bị hủy. Vui lòng liên hệ hỗ trợ nếu bạn muốn tạo đơn mới.'
                    : 'Đơn đã được thanh toán và đang gửi tới nguồn kích hoạt. Quá trình này có thể mất ít phút; bạn có thể đóng trang và xem lại trong mục Đơn kích hoạt.'}
                </p>

                {providerStatus === 'completed' && (
                  <div className="space-y-4">
                    {/* Mandatory Banner */}
                    <div className="rounded-2xl border-2 border-rose-500/50 bg-rose-50/70 dark:bg-rose-950/40 p-4 space-y-2 shadow-sm">
                      <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-rose-700 dark:text-rose-300">
                        <Apple className="h-4 w-4 sm:h-5 sm:w-5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>Cài Đặt Cấu Hình DNS Để Hiển Thị Gold (Bắt buộc)</span>
                      </div>
                      <p className="text-xs text-rose-900/90 dark:text-rose-200/90 leading-relaxed font-medium">
                        ⚠️ <strong>LƯU Ý BẮT BUỘC:</strong> Thiết bị iPhone của bạn phải cài đặt cấu hình DNS và bật tin cậy chứng chỉ <strong>LocketGold CA</strong> thì mới hiển thị huy hiệu Gold và mở khóa toàn bộ tính năng VIP!
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <a
                          href={LUNAKEY_DNS_MOBILECONFIG_URL}
                          download="dns.mobileconfig"
                          className="gold-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-md"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Tải Cấu Hình DNS (.mobileconfig)</span>
                        </a>
                        <a
                          href="/dns"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gold-secondary inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Xem hướng dẫn cài đặt 3 bước</span>
                        </a>
                      </div>
                    </div>

                    {/* Embedded Full Instructions Card */}
                    <DnsInstructionsCard
                      showAcknowledgeCheckbox={true}
                      acknowledged={dnsAcknowledged}
                      onAcknowledge={() => setDnsAcknowledged(!dnsAcknowledged)}
                    />

                    {/* Quick App Open */}
                    <div className="pt-2">
                      <a
                        href="https://locket.cam/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gold-primary w-full rounded-2xl py-3.5 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.98]"
                      >
                        <span>Mở ứng dụng Locket để trải nghiệm Gold</span>
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {providerPollStopped && providerStatus === 'awaiting_reconciliation' && (
                <div className="rounded-2xl border border-amber-300/50 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-[11px] text-amber-700 dark:text-amber-300">
                  Hệ thống đang chờ đối soát kết quả từ nhà cung cấp. Bạn không cần thanh toán lại —
                  vui lòng tải lại trang hoặc kiểm tra lại trong mục <strong>Đơn kích hoạt</strong> sau.
                </div>
              )}

              {lunakeyProfile?.gold_expiry && queueStatus === 'completed' && (
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
                  Hạn Gold ghi nhận: <strong>{new Date(lunakeyProfile.gold_expiry).toLocaleString('vi-VN')}</strong>
                </div>
              )}

              {selectedPlan?.warranty_months ? (
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 p-3.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Bảo hành hiển thị theo chính sách của shop: <strong>{selectedPlan.warranty_months} tháng</strong>. Hạn Gold do nhà cung cấp quyết định và hiển thị riêng khi có thông tin.
                </div>
              ) : null}

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 p-3.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Bạn có thể đóng trang này bất cứ lúc nào. Trạng thái mới nhất luôn được cập nhật trong mục <strong>Đơn kích hoạt</strong>.
              </div>
            </div>
          ) : selectedPlatform === 'ios' ? (
            /* iOS ONLY GUIDE (auto_activation) */
            <div className="rounded-3xl border border-sky-200 dark:border-sky-900/60 bg-white dark:bg-zinc-900/60 p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Apple className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                  <h4 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                    Cài đặt DNS NextDNS cho iPhone/iPad
                  </h4>
                </div>
                <span className="rounded-full bg-sky-100 dark:bg-sky-950 px-2.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                  Thiết bị: iOS
                </span>
              </div>

              {/* Hostname Copy */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Hostname DNS riêng tư:
                </label>
                <div className="flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2.5">
                  <code className="text-xs font-mono font-bold text-sky-700 dark:text-sky-300 flex-1">
                    {platformConfig?.hostname || 'Chưa cấu hình DNS'}
                  </code>
                  {platformConfig?.hostname && (
                    <button
                      type="button"
                      onClick={() => handleCopy(platformConfig.hostname!, 'ios_dns')}
                      className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 hover:opacity-80 transition-opacity"
                    >
                      {copiedText === 'ios_dns' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedText === 'ios_dns' ? 'Đã sao chép' : 'Sao chép'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Steps Guide */}
              <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300 pt-2">
                <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                  Hướng dẫn cài đặt qua Safari:
                </p>
                <ol className="list-decimal pl-4 space-y-1.5 leading-relaxed">
                  <li>Nhấn nút <strong>"Cài đặt Profile DNS"</strong> bên dưới bằng trình duyệt <strong>Safari</strong> và chọn Cho phép.</li>
                  <li>Mở <strong>Cài đặt</strong> trên iPhone → Chọn mục <strong>"Đã tải về hồ sơ"</strong>.</li>
                  <li>Nhấn <strong>Cài đặt</strong> ở góc trên bên phải và xác nhận mã khóa máy.</li>
                  <li>Tắt hoàn toàn ứng dụng Locket (vuốt tắt từ đa nhiệm) rồi mở lại để trải nghiệm.</li>
                </ol>
              </div>

              {/* Download Ticket Button */}
              <div className="pt-3 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={isCreatingTicket || queueStatus !== 'completed'}
                  onClick={handleRequestDownloadTicket}
                  className="gold-primary flex-1 rounded-2xl py-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isCreatingTicket ? (
                    <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>{queueStatus === 'completed' ? 'Cài đặt Profile DNS NextDNS' : 'Chờ kích hoạt hoàn tất'}</span>
                </button>

                {platformConfig?.apple_url && (
                  <a
                    href={platformConfig.apple_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gold-secondary rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 text-zinc-700 dark:text-zinc-300"
                  >
                    <span>Mở trang NextDNS Apple</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              {ticketError && (
                <p className="text-xs text-rose-500">{ticketError}</p>
              )}

              <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-300/40">
                ⚠️ Lưu ý: Giữ nguyên Profile DNS này trên thiết bị để duy trì tính năng chống thu hồi và trải nghiệm đầy đủ.
              </p>
            </div>
          ) : (
            /* ANDROID ONLY GUIDE (auto_activation) */
            <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-zinc-900/60 p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                    Thiết lập DNS riêng tư cho Android
                  </h4>
                </div>
                <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  Thiết bị: Android
                </span>
              </div>

              {/* Hostname Copy */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Tên máy chủ Private DNS:
                </label>
                <div className="flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2.5">
                  <code className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 flex-1">
                    {platformConfig?.hostname || 'Chưa cấu hình DNS'}
                  </code>
                  {platformConfig?.hostname && (
                    <button
                      type="button"
                      onClick={() => handleCopy(platformConfig.hostname!, 'android_dns')}
                      className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 hover:opacity-80 transition-opacity"
                    >
                      {copiedText === 'android_dns' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedText === 'android_dns' ? 'Đã sao chép' : 'Sao chép'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Steps Guide */}
              <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300 pt-2">
                <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                  Hướng dẫn cấu hình DNS riêng tư trên Android:
                </p>
                <ol className="list-decimal pl-4 space-y-1.5 leading-relaxed">
                  <li>Mở <strong>Cài đặt</strong> trên máy Android → Chọn <strong>Kết nối / Mạng & Internet</strong>.</li>
                  <li>Chọn mục <strong>DNS riêng tư (Private DNS)</strong>.</li>
                  <li>Chọn <strong>"Tên máy chủ nhà cung cấp DNS riêng tư"</strong> và dán Hostname phía trên vào.</li>
                  <li>Nhấn <strong>Lưu</strong>, sau đó khởi động lại ứng dụng Locket để hoàn tất.</li>
                </ol>
              </div>

              <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-300/40">
                ⚠️ Lưu ý: Luôn duy trì cài đặt Private DNS này để đảm bảo trạng thái Gold của tài khoản không bị gián đoạn.
              </p>
            </div>
          )}

          {/* Bottom actions */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={handleReset}
              className="gold-secondary rounded-2xl border px-6 py-3 text-xs font-bold transition-all"
            >
              Kích hoạt gói mới
            </button>
          </div>
        </div>
      )}

      {/* Popup doi goi khi tai khoan bi chan Gold precheck */}
      <ModalPortal
        isOpen={goldBlockMessage !== null}
        onClose={() => setGoldBlockMessage(null)}
        className="max-w-md"
        ariaLabel={GOLD_BLOCK_POPUP_TITLE}
      >
        <div className="p-6">
          <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mb-2">
            {GOLD_BLOCK_POPUP_TITLE}
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-6">
            {goldBlockMessage}
          </p>
          <button
            type="button"
            onClick={() => {
              setGoldBlockMessage(null);
              handleReset();
            }}
            className="gold-primary w-full rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold transition-all"
          >
            Về trang chủ chọn gói
          </button>
        </div>
      </ModalPortal>
      </fieldset>
    </div>
  );
};
