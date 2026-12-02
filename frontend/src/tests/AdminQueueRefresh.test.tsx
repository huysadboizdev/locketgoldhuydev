import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminQueue } from '../pages/admin/AdminQueue';
import { fetchAdminQueue } from '../api/adminEndpoints';

vi.mock('../api/adminEndpoints', () => ({ fetchAdminQueue: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps queue rows visible while an automatic refresh is pending', async () => {
  vi.useFakeTimers();
  const data = { success: true, items: [{ client_id: 'QUEUE-STAYS-VISIBLE', username: 'buyer', status: 'waiting' }], active_workers: 1, total_in_queue: 1 };
  let finish!: (data: any) => void;
  vi.mocked(fetchAdminQueue).mockResolvedValueOnce(data as any).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { render(<AdminQueue />); });
  expect(screen.getByText('QUEUE-STAYS-VISIBLE')).toBeInTheDocument();
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(fetchAdminQueue).toHaveBeenCalledTimes(2);
  expect(screen.getByText('QUEUE-STAYS-VISIBLE')).toBeInTheDocument();
  await act(async () => { finish(data); });
});
