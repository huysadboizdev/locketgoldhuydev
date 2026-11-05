import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OrdersView } from '../pages/dashboard/OrdersView';
import { fetchUserOrders } from '../api/endpoints';
import { fetchSpotifyOrders } from '../api/spotify';

vi.mock('../api/endpoints', () => ({ fetchUserOrders: vi.fn(), fetchPlatformConfig: vi.fn().mockResolvedValue({ success: true, dns: {} }), createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn() }));
vi.mock('../api/spotify', () => ({ fetchSpotifyOrders: vi.fn() }));

describe('Service-separated order lists', () => {
  it('discards a slow Locket response after switching to Spotify', async () => {
    let finishLegacy!: (value: any) => void;
    vi.mocked(fetchUserOrders).mockReturnValue(new Promise((resolve) => { finishLegacy = resolve; }));
    const spotify = { id: 42, plan_name_snapshot: 'My Spotify plan', service_type_snapshot: 'spotify', spotify_uid: 'spotify-listener',
      status: 'processing', duration_days_snapshot: 180, price_coin_snapshot: 60, payment_method: 'coin', created_at: 1 };
    vi.mocked(fetchSpotifyOrders).mockResolvedValue({ success: true, items: [spotify], pagination: { total: 1 } } as any);
    render(<OrdersView />);
    fireEvent.click(screen.getByRole('button', { name: 'Spotify Premium' }));
    expect((await screen.findAllByText('Spotify: spotify-listener')).length).toBeGreaterThan(0);
    await act(async () => { finishLegacy({ success: true, items: [{ ...spotify, id: 3, plan_name_snapshot: 'Stale Locket order', service_type_snapshot: 'locket' }], pagination: { total: 1 } }); });
    expect(screen.queryByText('Stale Locket order')).not.toBeInTheDocument();
    expect(screen.queryByText('iPhone/iPad')).not.toBeInTheDocument();
  });
});
