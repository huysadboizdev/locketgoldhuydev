import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OverlayProvider, useOverlay } from '../context/OverlayContext';
import { LocketActivationGuide } from '../features/locketActivationGuide/LocketActivationGuide';

const progressKey = (order: string) => `locket-activation-guide:v1:${order}`;
const props = () => ({ isOpen: true, orderRef: 'order-a', onClose: vi.fn(), onActivate: vi.fn() });
function OverlayStatus() {
  const { hasBlockingDialog } = useOverlay();
  return <output data-testid="blocking-overlay">{String(hasBlockingDialog)}</output>;
}
const guide = (value: ReturnType<typeof props>) => <OverlayProvider><OverlayStatus /><LocketActivationGuide {...value} /></OverlayProvider>;

describe('Locket Gold activation guide', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('only shows the optional dialog when opened and registers a blocking overlay', () => {
    const value = { ...props(), isOpen: false };
    const view = render(guide(value));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender(guide({ ...value, isOpen: true }));
    expect(screen.getByRole('dialog', { name: 'Hướng dẫn kích hoạt Locket Gold' })).toBeInTheDocument();
    expect(screen.getByTestId('blocking-overlay')).toHaveTextContent('true');
    expect(screen.getByText(/mã của đơn hàng được điền sẵn/i)).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByText(/Minh họa/)).toBeInTheDocument();
  });

  it('opens activation synchronously only after the explicit activation click', () => {
    const value = props();
    const view = render(guide(value));
    fireEvent.click(screen.getByRole('tab', { name: /2.*Tài khoản/i }));
    expect(screen.getByRole('img', { name: /Hồ sơ Locket minh họa/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /3.*Xác nhận/i }));
    expect(screen.getByText(/30–60 giây/)).toBeInTheDocument();
    expect(screen.getByText(/không cộng dồn/)).toBeInTheDocument();
    expect(screen.getByText(/DNS.*chứng nhận/)).toBeInTheDocument();
    view.rerender(guide({ ...value, isOpen: false }));
    view.rerender(guide(value));
    expect(value.onActivate).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Mở trang kích hoạt' }));
    expect(value.onActivate).toHaveBeenCalledTimes(1);
    expect(value.onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
  });

  it('saves reading progress only on acknowledgement and isolates it by order', () => {
    const value = props();
    const view = render(guide(value));
    fireEvent.click(screen.getByRole('tab', { name: /2.*Tài khoản/i }));
    expect(localStorage.length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Đã xem hướng dẫn' }));
    expect(JSON.parse(localStorage.getItem(progressKey('order-a'))!)).toEqual({ version: 1, step: 1, viewedVersion: 1 });
    expect(localStorage.length).toBe(1);
    expect(value.onClose).toHaveBeenCalledTimes(1);
    expect(value.onActivate).not.toHaveBeenCalled();
    view.rerender(guide({ ...value, orderRef: 'order-b' }));
    expect(screen.getByRole('tab', { name: /1.*Nhập key/i })).toHaveAttribute('aria-selected', 'true');
    view.rerender(guide(value));
    expect(screen.getByRole('tab', { name: /2.*Tài khoản/i })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: /3.*Xác nhận/i }));
    view.rerender(guide({ ...value, isOpen: false }));
    view.rerender(guide(value));
    expect(screen.getByRole('tab', { name: /2.*Tài khoản/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('tolerates unavailable or malformed storage without losing help or activation', () => {
    localStorage.setItem(progressKey('order-a'), JSON.stringify({ version: 1, step: 99, key: 'ignored-secret' }));
    const value = props();
    const view = render(guide(value));
    expect(screen.getByRole('tab', { name: /1.*Nhập key/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('ignored-secret')).not.toBeInTheDocument();
    view.unmount();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    render(guide(value));
    fireEvent.click(screen.getByRole('button', { name: 'Đã xem hướng dẫn' }));
    expect(value.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Mở trang kích hoạt' }));
    expect(value.onActivate).toHaveBeenCalledTimes(1);
  });

  it('supports tab keyboard navigation, step back, focus trapping and Escape close', () => {
    const value = props();
    render(guide(value));
    const dialog = screen.getByRole('dialog');
    const first = within(dialog).getByRole('tab', { name: /1.*Nhập key/i });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByRole('tab', { name: /2.*Tài khoản/i });
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Bước trước' }));
    expect(first).toHaveAttribute('aria-selected', 'true');
    const activate = screen.getByRole('button', { name: 'Mở trang kích hoạt' });
    activate.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Đóng hướng dẫn kích hoạt' })).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(value.onClose).toHaveBeenCalledTimes(1);
    expect(value.onActivate).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
