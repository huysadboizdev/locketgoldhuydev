import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { normalizeProRecipient } from '../features/proRecipient/recipient';
import { ProRecipientForm } from '../features/proRecipient/ProRecipientForm';
import { OverlayProvider } from '../context/OverlayContext';

describe('Pro recipient input', () => {
  it.each([
    [' @huydev204 ', 'huydev204'], ['photo.user-1', 'photo.user-1'],
    ['locket.cam/huydev204', 'https://locket.cam/huydev204'],
    ['https://www.locket.cam/huydev204/', 'https://locket.cam/huydev204'],
    ['https://locket.camera/links/aBc_12-Z/', 'https://locket.camera/links/aBc_12-Z'],
  ])('normalizes %s without an account lookup', (raw, expected) => expect(normalizeProRecipient(raw)).toBe(expected));
  it.each(['', 'https://evil.invalid/alice', 'https://locket.cam.evil.invalid/alice', 'https://evil@locket.cam/alice',
    'https://locket.cam:443/alice', 'https://locket.cam/../alice', 'https://locket.cam/%61lice',
    'https://locket.cam/alice?q=1', 'https://locket.cam/alice#other', 'https://locket.camera/links/a/b',
    'javascript:alert(1)', 'a b', '..', 'a\nb', 'a'.repeat(65)])('rejects invalid recipient %s', raw => expect(normalizeProRecipient(raw)).toBeNull());
  it('explains malformed input and sends only the normalized recipient on submit', () => {
    const submit = vi.fn();
    const view = render(<ProRecipientForm value="https://evil.invalid/alice" onChange={vi.fn()} onContinue={submit} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục nhập liên hệ' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/username|link/i);
    expect(submit).not.toHaveBeenCalled();
    view.rerender(<ProRecipientForm value=" @alice " onChange={vi.fn()} onContinue={submit} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục nhập liên hệ' }));
    expect(submit).toHaveBeenCalledExactlyOnceWith('alice');
  });
  it('offers an opt-in screenshot guide highlighting the profile link and copy action', () => {
    render(<OverlayProvider><ProRecipientForm value="" onChange={vi.fn()} onContinue={vi.fn()} onBack={vi.fn()} /></OverlayProvider>);
    expect(screen.queryByRole('img', { name: /Hồ sơ Locket minh họa/i })).not.toBeInTheDocument();
    const help = screen.getByRole('button', { name: /Chưa biết lấy link hoặc username/i });
    fireEvent.click(help);
    expect(help).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('img', { name: /Hồ sơ Locket minh họa/i })).toBeInTheDocument();
    expect(screen.getByText(/Sao chép liên kết/)).toBeInTheDocument();
    expect(screen.getByText(/link của chính bạn/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name:'Đã hiểu, quay lại nhập'}));
    expect(screen.queryByRole('img', { name: /Hồ sơ Locket minh họa/i })).not.toBeInTheDocument();
  });
});
