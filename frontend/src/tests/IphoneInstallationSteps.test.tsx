import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {DnsInstructionsCard} from '../components/dns/DnsInstructionsCard';

describe('DnsInstructionsCard', () => {
  it('offers four expandable steps and preserves the shop download link', () => {
    render(<DnsInstructionsCard />);
    expect(screen.getByText(/Hướng dẫn cài đặt trên iPhone/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Tải Cấu Hình/i).length).toBeGreaterThanOrEqual(1);
    const first = screen.getByRole('button', { name: 'Mở link cài đặt bằng Safari' });
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Safari → Tải Cấu Hình → Cho phép')).toBeVisible();
    const install = screen.getByRole('button', { name: 'Cài đặt hồ sơ cấu hình' });
    expect(install).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(install);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/Quản lý VPN & Thiết bị/i)).toBeVisible();
    expect(screen.getByText(/Mật mã mở khóa máy chỉ nhập trong ứng dụng Cài đặt/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Bật tin cậy chứng chỉ' }));
    expect(screen.getByText(/LocketGold CA/i)).toBeVisible();
    expect(screen.getByText('Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa app Locket rồi tải lại' }));
    expect(screen.getByText(/App Store.*Đăng nhập tài khoản cũ/)).toBeVisible();
    expect(screen.getByText(/chắc chắn bạn đăng nhập lại được tài khoản trước khi xóa/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa app Locket rồi tải lại' }));
    expect(screen.getByText(/chắc chắn bạn đăng nhập lại được tài khoản trước khi xóa/)).not.toBeVisible();
    const downloadLink = screen.getByRole('link', { name: /Tải Trực Tiếp/i });
    expect(downloadLink).toHaveAttribute('href', 'https://dns.lunakey.net/dns.mobileconfig');
    expect(screen.getAllByRole('link').every(link => !link.getAttribute('href')?.includes('heylocket'))).toBe(true);
  });
});
