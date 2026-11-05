import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SpotifyCheckout } from '../pages/dashboard/SpotifyCheckout';
import { createSpotifyPayment, fetchSpotifyPaymentStatus, fetchSpotifyOrder } from '../api/spotify';
import type { PlanItem } from '../types/api';

vi.mock('../api/spotify', () => ({ purchaseSpotifyWithCoin: vi.fn(), fetchSpotifyOrder: vi.fn(), createSpotifyPayment: vi.fn(), fetchSpotifyPaymentStatus: vi.fn(), cancelSpotifyPayment: vi.fn(), renewSpotifyPayment: vi.fn() }));

const plan = { id: 7, name: 'Spotify Premium', service_type: 'spotify', price_vnd: 20000, price_coin: 20,
  duration_days: 180, duration_value: 6, duration_unit: 'month' } as PlanItem;
const order = { id: 72, spotify_uid: 'listener', status: 'processing', service_type_snapshot: 'spotify' };
const qr = { success: true, payment_id: 18, payment_code: 'SPOTIFY_18', activation_order_id: 72, transfer_code: 'CODE018',
  amount_vnd: 20000, coin_amount: 20, qr_url: 'https://example.com/qr.png', expires_at: Date.now() / 1000 + 600, status: 'pending' };

describe('Dedicated Spotify QR checkout', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the three guide steps and blocks a playlist link before payment', () => {
    render(<SpotifyCheckout plan={plan} balance={100} onBack={vi.fn()} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Cách lấy liên kết hồ sơ Spotify' })).toBeInTheDocument();
    expect(screen.getByText('Xem hồ sơ')).toBeInTheDocument();
    expect(screen.getByText('Nhấn biểu tượng chia sẻ')).toBeInTheDocument();
    expect(screen.getByText('Sao chép đường liên kết')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Liên kết hồ sơ Spotify/), { target: { value: 'https://open.spotify.com/playlist/abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục thanh toán/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('open.spotify.com/user/');
    expect(screen.queryByRole('button', { name: 'VietQR' })).not.toBeInTheDocument();
  });

  async function submitQr(onCreated = vi.fn()) {
    render(<SpotifyCheckout plan={plan} balance={100} onBack={vi.fn()} onRefreshWallet={vi.fn()} onGoToTopup={vi.fn()} onOrderCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText(/Liên kết hồ sơ Spotify/), { target: { value: 'https://open.spotify.com/user/listener' } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục thanh toán/ }));
    fireEvent.click(screen.getByRole('button', { name: 'VietQR' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Hiển thị mã thanh toán QR/ })); });
  }

  it('waits for confirmed QR payment and submits only the Spotify identity contract', async () => {
    vi.mocked(createSpotifyPayment).mockResolvedValue(qr as any);
    vi.mocked(fetchSpotifyPaymentStatus).mockResolvedValue({ success: true, payment: { id: 18, status: 'paid' }, activation_order: order } as any);
    const created = vi.fn();
    await submitQr(created);
    expect(await screen.findByText('Thanh toán thành công!')).toBeInTheDocument();
    expect(createSpotifyPayment).toHaveBeenCalledWith(expect.objectContaining({ spotify_uid: 'listener', plan_id: 7 }));
    expect(createSpotifyPayment).not.toHaveBeenCalledWith(expect.objectContaining({ username: expect.anything() }));
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
  });

  it('recovers an already-paid QR replay without remaining on the payment screen', async () => {
    vi.mocked(createSpotifyPayment).mockResolvedValue({ ...qr, status: 'paid' } as any);
    vi.mocked(fetchSpotifyOrder).mockResolvedValue({ success: true, order } as any);
    await submitQr();
    expect(await screen.findByText('Thanh toán thành công!')).toBeInTheDocument();
    expect(fetchSpotifyOrder).toHaveBeenCalledWith(72);
    expect(fetchSpotifyPaymentStatus).not.toHaveBeenCalled();
  });
});
