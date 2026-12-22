import React from 'react';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {OverlayProvider} from '../context/OverlayContext';
import {ThemeProvider} from '../context/ThemeContext';
import {DashboardMobileNavigation} from '../components/layout/DashboardMobileNavigation';

it('keeps five primary controls and exposes all secondary pages in More', () => {
  const change = vi.fn();
  render(<ThemeProvider><OverlayProvider><DashboardMobileNavigation activeTab="overview" activeOrdersCount={2} onChange={change}/></OverlayProvider></ThemeProvider>);
  const nav = screen.getByRole('navigation', {name: 'Thanh điều hướng di động'});
  expect(within(nav).getAllByRole('button')).toHaveLength(5);
  expect(within(nav).queryByRole('button', {name: 'Netflix'})).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole('button', {name: 'Thêm'}));
  const menu = screen.getByRole('dialog', {name: 'Thêm tiện ích'});
  fireEvent.click(within(menu).getByRole('switch'));
  expect(within(menu).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  for (const label of ['Khung Locket', 'Netflix', 'Ví Coin & Nạp', 'Giới thiệu bạn bè', 'Cài đặt DNS', 'Feedback & ảnh', 'Tài khoản']) {
    expect(within(menu).getByRole('button', {name: label})).toBeInTheDocument();
  }
  fireEvent.click(within(menu).getByRole('button', {name: 'Cài đặt DNS'}));
  expect(change).toHaveBeenCalledWith('dns');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('marks More active for secondary pages and dismisses without navigating', () => {
  const change = vi.fn();
  render(<ThemeProvider><OverlayProvider><DashboardMobileNavigation activeTab="frames" activeOrdersCount={0} onChange={change}/></OverlayProvider></ThemeProvider>);
  const more = screen.getByRole('button', {name: 'Thêm'});
  expect(more).toHaveAttribute('aria-current', 'page');
  fireEvent.click(more);
  fireEvent.keyDown(window, {key: 'Escape'});
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(change).not.toHaveBeenCalled();
});
