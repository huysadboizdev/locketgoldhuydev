import React from 'react';
import {render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {OrdersView} from '../pages/dashboard/OrdersView';
import {fetchSpotifyOrders} from '../api/spotify';

vi.mock('../api/endpoints', () => ({fetchOrderHistory: vi.fn().mockResolvedValue({success: true, items: [],
  pagination: {total: 0, limit: 20, offset: 0, has_more: false}}), fetchOrderDetail: vi.fn(),
  fetchPlatformConfig: vi.fn(), createMobileconfigDownloadTicket: vi.fn(), createApkDownloadTicket: vi.fn()}));
vi.mock('../api/spotify', () => ({fetchSpotifyOrders: vi.fn()}));

it('removes Spotify history from the customer order form', async () => {
  render(<OrdersView />);
  await screen.findByText('Chưa có đơn hàng.');
  expect(screen.queryByRole('button', {name: 'Spotify Premium'})).not.toBeInTheDocument();
  expect(screen.queryByText('Đơn Spotify Premium')).not.toBeInTheDocument();
  expect(fetchSpotifyOrders).not.toHaveBeenCalled();
});
