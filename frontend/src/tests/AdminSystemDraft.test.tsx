import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminSystem } from '../pages/admin/AdminSystem';
import { OverlayProvider } from '../context/OverlayContext';
import { refreshAdminScreen } from '../hooks/useAdminRefresh';
import * as api from '../api/adminEndpoints';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../api/adminEndpoints', () => ({
  fetchAdminAccounts: vi.fn(), fetchAdminPopup: vi.fn(), fetchAdminSettings: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(api.fetchAdminAccounts).mockResolvedValue({ success: true, accounts: [] });
  vi.mocked(api.fetchAdminPopup).mockResolvedValue({ success: true, popup: { title: 'Server title', message: 'Server message' } } as Awaited<ReturnType<typeof api.fetchAdminPopup>>);
  vi.mocked(api.fetchAdminSettings).mockResolvedValue({ success: true, settings: { maintenance: { enabled: false, message: 'Server maintenance' } } });
});
afterEach(cleanup);

it('preserves an unsaved popup title across header refresh', async () => {
  render(<MemoryRouter><OverlayProvider><AdminSystem /></OverlayProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Popup Thông Báo', exact: true }));
  const field = await screen.findByDisplayValue('Server title');
  fireEvent.change(field, { target: { value: 'Unsaved popup title' } });
  await act(() => refreshAdminScreen());
  expect(field).toHaveValue('Unsaved popup title');
});

it('preserves an unsaved maintenance message across header refresh', async () => {
  render(<MemoryRouter><OverlayProvider><AdminSystem /></OverlayProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bảo Trì & Hệ Thống', exact: true }));
  const field = await screen.findByDisplayValue('Server maintenance');
  fireEvent.change(field, { target: { value: 'Unsaved maintenance message' } });
  await act(() => refreshAdminScreen());
  expect(field).toHaveValue('Unsaved maintenance message');
});

it('waits for the first popup response before allowing edits to partial defaults', async () => {
  let finish!: (value: any) => void;
  vi.mocked(api.fetchAdminPopup).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<MemoryRouter><OverlayProvider><AdminSystem /></OverlayProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Popup Thông Báo', exact: true }));
  expect(screen.queryByLabelText(/Tiêu đề Popup/)).not.toBeInTheDocument();
  await act(async () => { finish({ success: true, popup: { title: 'Server title', message: 'Server message' } }); });
  expect(screen.getByDisplayValue('Server title')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Server message')).toBeInTheDocument();
});
