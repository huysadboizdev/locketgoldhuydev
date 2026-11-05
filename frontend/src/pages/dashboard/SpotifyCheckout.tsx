import React, { useEffect, useRef, useState } from 'react';
import type { ActivationOrder, PlanItem, PlanPaymentResponse } from '../../types/api';
import { purchaseSpotifyWithCoin, createSpotifyPayment, fetchSpotifyOrder, fetchSpotifyPaymentStatus, cancelSpotifyPayment, renewSpotifyPayment } from '../../api/spotify';
import { PaymentQrPanel, type PaymentQrData } from '../../components/payment/PaymentQrPanel';
import { normalizeSpotifyAccount, normalizeSpotifyProfileLink, SPOTIFY_WAIT_MESSAGE, SPOTIFY_CONTACT_MESSAGE, SPOTIFY_NO_CONTACT_MESSAGE, formatSpotifyDuration } from '../../utils/spotify';
import { SpotifyProfileGuide } from '../../components/spotify/SpotifyProfileGuide';

interface Props {
  plan: PlanItem;
  balance: number;
  onBack: () => void;
  onRefreshWallet: () => void;
  onGoToTopup: (needed?: number) => void;
  onOrderCreated?: (id: number) => void;
}

const fieldClass = 'w-full rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-4 py-3 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500';
const statusLabels: Record<string, string> = { processing: 'Đang xử lý', paid: 'Đang xử lý', completed: 'Hoàn thành', failed: 'Thất bại', cancelled: 'Đã hủy', refunded: 'Đã hoàn tiền' };

export const SpotifyCheckout: React.FC<Props> = ({ plan, balance, onBack, onRefreshWallet, onGoToTopup, onOrderCreated }) => {
  const [step, setStep] = useState<'info' | 'payment' | 'paid'>('info');
  const [uid, setUid] = useState('');
  const [zalo, setZalo] = useState('');
  const [facebook, setFacebook] = useState('');
  const [coupon, setCoupon] = useState('');
  const [method, setMethod] = useState<'coin' | 'qr'>('coin');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<PaymentQrData | null>(null);
  const [order, setOrder] = useState<ActivationOrder | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const announced = useRef(new Set<number>());
  const callbacks = useRef({ onRefreshWallet, onOrderCreated });
  callbacks.current = { onRefreshWallet, onOrderCreated };

  const acceptOrder = (received: ActivationOrder) => {
    setOrder(received);
    setStep('paid');
    if (!announced.current.has(received.id)) {
      announced.current.add(received.id);
      callbacks.current.onRefreshWallet();
      callbacks.current.onOrderCreated?.(received.id);
    }
  };

  const setPayment = (result: PlanPaymentResponse) => {
    setQr({ payment_id: result.payment_id, payment_code: result.payment_code,
      payment_ref: result.payment_ref, transfer_code: result.transfer_code,
      amount_vnd: result.amount_vnd, coin_amount: result.coin_amount, qr_url: result.qr_url,
      expires_at: result.expires_at, server_time: result.server_time, status: result.status || 'pending',
      bank_config: result.bank_config, purpose: 'plan_purchase', plan_name: plan.name });
  };

  useEffect(() => {
    if (step !== 'payment' || !qr || qr.status !== 'pending') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let terminal = false;
      try {
        const res = await fetchSpotifyPaymentStatus(qr.payment_code);
        if (!cancelled && res.success) {
          if (res.payment.status === 'paid' && res.activation_order) {
            acceptOrder(res.activation_order);
            terminal = true;
          } else if (res.payment.status !== 'pending') {
            setQr((old) => old ? { ...old, status: res.payment.status } : old);
            terminal = true;
          }
        }
      } catch {}
      if (!cancelled && !terminal) timer = setTimeout(poll, 3000);
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [step, qr?.payment_code, qr?.status]);

  useEffect(() => {
    if (step !== 'paid' || !order || !['paid', 'processing'].includes(order.status)) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetchSpotifyOrder(order.id);
        if (!cancelled && res.success) setOrder(res.order);
      } catch {}
    }, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [step, order?.id, order?.status]);

  const continueToPayment = () => {
    if (!normalizeSpotifyProfileLink(uid)) { setError('Vui lòng dán liên kết hồ sơ Spotify dạng https://open.spotify.com/user/... theo hướng dẫn bên dưới.'); return; }
    if (zalo.trim() && !/^\+?\d{9,15}$/.test(zalo.replace(/[\s.()\-]/g, ''))) { setError('Số điện thoại Zalo không hợp lệ.'); return; }
    if (facebook.trim()) {
      try {
        const url = new URL(facebook.trim());
        if (url.protocol !== 'https:' || !['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(url.hostname) || url.username || url.password || url.pathname === '/') throw new Error();
      } catch { setError('Vui lòng nhập link Facebook HTTPS hợp lệ.'); return; }
    }
    setError('');
    setStep('payment');
  };

  const pay = async () => {
    if (busy) return;
    setBusy(true); setError('');
    const details = { plan_id: plan.id, spotify_uid: normalizeSpotifyAccount(uid) || '', contact_zalo: zalo.trim(), contact_facebook: facebook.trim(), coupon_code: coupon.trim().toUpperCase() };
    const signature = JSON.stringify({ ...details, method });
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    const payload = { ...details, idempotency_key: attempt.current.key };
    try {
      if (method === 'coin') {
        const result = await purchaseSpotifyWithCoin(payload);
        if (!result.success) throw new Error(result.msg || 'Không thể thanh toán Spotify.');
        if (result.order) acceptOrder(result.order);
        else {
          const res = await fetchSpotifyOrder(result.activation_order_id);
          if (!res.success) throw new Error('Chưa thể tải đơn đã thanh toán.');
          acceptOrder(res.order);
        }
      } else {
        const result = await createSpotifyPayment(payload);
        if (!result.success) throw new Error(result.msg || 'Không thể tạo QR.');
        if (result.status === 'paid') {
          const detail = await fetchSpotifyOrder(result.activation_order_id);
          if (!detail.success) throw new Error('Chưa thể tải đơn đã thanh toán.');
          acceptOrder(detail.order);
        } else setPayment(result);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể xử lý đơn Spotify.'); }
    finally { setBusy(false); }
  };

  const leavePayment = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (qr) {
        const status = await fetchSpotifyPaymentStatus(qr.payment_code);
        if (status.payment.status === 'paid' && status.activation_order) { acceptOrder(status.activation_order); return; }
        if (status.payment.status === 'pending') await cancelSpotifyPayment(qr.payment_code);
      }
      setQr(null); attempt.current = null; setStep('info'); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể đóng thanh toán.'); }
    finally { setBusy(false); }
  };

  return <section className="max-w-3xl space-y-5" aria-label="Đặt Spotify Premium">
    <div className="rounded-3xl border border-emerald-500/30 bg-emerald-500/5 p-5">
      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">Spotify Premium</span>
      <h3 className="mt-2 text-lg font-bold text-zinc-900 dark:text-white">{plan.name}</h3>
      <p className="mt-1 text-sm text-zinc-500">{formatSpotifyDuration(plan)} · {plan.price_vnd.toLocaleString('vi-VN')} VNĐ / {plan.price_coin} Coin</p>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-600">{error}</p>}
    {step === 'info' && <>
      <h3 className="font-bold text-zinc-900 dark:text-white">Nhập tài khoản Spotify cần nâng cấp</h3>
      <p className="text-xs text-zinc-500">Không cần mật khẩu. Zalo và Facebook không bắt buộc.</p>
      <div><label htmlFor="spotify-uid" className="mb-2 block text-sm font-semibold">Liên kết hồ sơ Spotify *</label>
        <input id="spotify-uid" className={fieldClass} type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={2048} value={uid} onChange={(e) => { setUid(e.target.value); setError(''); }} placeholder="https://open.spotify.com/user/..." aria-describedby="spotify-profile-help" />
        <p id="spotify-profile-help" className="mt-2 text-xs text-zinc-500">Dán liên kết hồ sơ lấy từ Spotify. Không cần mật khẩu và không cần tự tìm UID.</p></div>
      <SpotifyProfileGuide />
      <div><label htmlFor="spotify-zalo" className="mb-2 block text-sm font-semibold">Số điện thoại Zalo (không bắt buộc)</label>
        <input id="spotify-zalo" className={fieldClass} type="tel" value={zalo} onChange={(e) => setZalo(e.target.value)} placeholder="0912345678" /></div>
      <div><label htmlFor="spotify-facebook" className="mb-2 block text-sm font-semibold">Link Facebook (không bắt buộc)</label>
        <input id="spotify-facebook" className={fieldClass} type="url" value={facebook} onChange={(e) => setFacebook(e.target.value)} placeholder="https://facebook.com/ten.tai.khoan" /></div>
      <div className="flex justify-between gap-3"><button type="button" onClick={onBack}>Quay lại danh mục</button>
        <button type="button" disabled={!uid.trim()} onClick={continueToPayment} className="rounded-2xl bg-emerald-600 px-5 py-3 font-bold text-white disabled:opacity-50">Tiếp tục thanh toán</button></div>
    </>}
    {step === 'payment' && <>
      <h3 className="font-bold text-zinc-900 dark:text-white">Chọn phương thức thanh toán</h3>
      <p className="text-sm text-zinc-500">UID Spotify: {normalizeSpotifyAccount(uid)}</p>
      {!qr ? <>
        <div className="flex gap-3">{(['coin', 'qr'] as const).map((value) => <button key={value} type="button" disabled={busy} aria-pressed={method === value} onClick={() => setMethod(value)} className={`rounded-xl border px-5 py-3 ${method === value ? 'border-emerald-500 text-emerald-600' : 'border-zinc-300 dark:border-zinc-700'}`}>{value === 'coin' ? `Ví Coin (${balance})` : 'VietQR'}</button>)}</div>
        <label className="block text-sm">Mã giảm giá (nếu có)<input className={`${fieldClass} mt-2`} value={coupon} onChange={(e) => setCoupon(e.target.value)} /></label>
        {method === 'coin' && balance < plan.price_coin && <button type="button" onClick={() => onGoToTopup(Math.max(0, plan.price_coin - balance))} className="text-sm text-emerald-600">Nạp thêm Coin</button>}
        <button type="button" disabled={busy} onClick={pay} className="rounded-2xl bg-emerald-600 px-5 py-3 font-bold text-white disabled:opacity-50">{busy ? 'Đang xử lý…' : method === 'coin' ? 'Xác nhận thanh toán ngay' : 'Hiển thị mã thanh toán QR'}</button>
      </> : <PaymentQrPanel payment={qr} title="Thanh toán Spotify Premium" subtitle="Thanh toán cho tài khoản Spotify đã cung cấp. Shop xử lý trong 30 phút–1 giờ sau xác nhận thanh toán."
        onRenew={async () => { setBusy(true); try { const result = await renewSpotifyPayment(qr.payment_code); setPayment(result); } catch (e) { setError(e instanceof Error ? e.message : 'Không thể tạo lại QR.'); } finally { setBusy(false); } }} isRenewing={busy} />}
      <button type="button" disabled={busy} onClick={leavePayment} className="block text-sm text-zinc-500">Quay lại thông tin</button>
    </>}
    {step === 'paid' && order && <div className="space-y-4 rounded-3xl border border-emerald-500/30 p-6">
      <h3 className="text-lg font-bold">{order.status === 'processing' || order.status === 'paid' ? 'Thanh toán thành công!' : `Đơn Spotify: ${statusLabels[order.status] || order.status}`}</h3>
      <p className="text-sm">Mã đơn #{order.id} · UID Spotify: {order.spotify_uid || normalizeSpotifyAccount(uid)}</p>
      {['processing', 'paid'].includes(order.status) && <p className="text-sm">{SPOTIFY_WAIT_MESSAGE}</p>}
      <p className="text-sm">{zalo.trim() || facebook.trim() ? SPOTIFY_CONTACT_MESSAGE : SPOTIFY_NO_CONTACT_MESSAGE}</p>
    </div>}
  </section>;
};
