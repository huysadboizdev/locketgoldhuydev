/* Read-only browser regression: intercept every API call with synthetic data. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const modulePath = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = require(modulePath);
const baseURL = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const quick = process.argv.includes('--quick');
const detailsOnly = process.argv.includes('--details');
const quickWidth = Number(process.env.ADMIN_VIEWPORT_WIDTH) || 320;
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-admin-responsive-'));
const now = 1795680000;
const longName = 'khach_hang_kiem_tra_responsive_0123456789';
const user = { id: 1, username: 'admin', display_name: 'Quản trị viên Huy Dev', email: 'admin@example.invalid', role: 'admin', is_active: true };
const plan = { id: 1, name: 'Locket Gold • Gói bảo hành toàn diện', slug: 'locket-gold-premium', short_description: 'Gói dịch vụ với thông tin dài để kiểm tra cách xuống dòng trên màn hình nhỏ.', duration_days: 365, price_vnd: 199000, price_coin: 199, supported_platforms: 'all', service_type: 'locket', ios_fulfillment_mode: 'auto_activation', android_fulfillment_mode: 'apk_download', activation_provider: 'legacy_locket', is_active: true, is_popular: true, features: ['Bảo hành và hỗ trợ', 'Hướng dẫn cài đặt'], created_at: now };
const order = { id: 101, user_id: 2, username: longName, user_username: longName, user_email: `${longName}@example.invalid`, email: `${longName}@example.invalid`, display_name: 'Khách hàng kiểm tra', plan_name_snapshot: plan.name, duration_days_snapshot: 365, price_vnd_snapshot: 199000, price_coin_snapshot: 199, payment_method: 'coin', status: 'paid', platform: 'ios', fulfillment_mode_snapshot: 'manual_contact', activation_provider_snapshot: 'manual_locket', contact_zalo: '0901234567', contact_facebook: 'https://facebook.com/example.customer.long.profile', locket_username: longName, queue_client_id: 'queue-0123456789-abcdefghijklmnopqrstuvwxyz', created_at: now, updated_at: now };
const payment = { id: 202, user_id: 2, username: longName, user_username: longName, user_email: `${longName}@example.invalid`, payment_code: 'PAY_0123456789ABCDEFGHIJKLMNOPQRST', transfer_code: 'LOCKETGOLDHUYDEV123', amount_vnd: 199000, coin_amount: 199, purpose: 'plan_purchase', status: 'pending', bank_transaction_id: 'BANK-0123456789-abcdefghijklmnopqrstuvwxyz', created_at: now, expires_at: now + 600 };
const coupon = { id: 1, code: 'HUYDEV2026', normalized_code: 'HUYDEV2026', name: 'Ưu đãi dành cho khách hàng mới', discount_type: 'percent', discount_value: 10, min_order_vnd: 10000, is_active: true, plan_ids: [1], usage_count: 3, usage_limit_total: 100, used_count: 3, created_at: now };
function envelope(items) { return { success: true, items, total: items.length, pagination: { page: 1, pages: 1, total: items.length, limit: 10 }, limit: 30, offset: 0 }; }
function responseFor(url) {
  const p = url.pathname;
  if (p === '/api/auth/csrf') return { success: true, csrf_token: 'fixture-csrf' };
  if (p === '/api/auth/refresh' || p === '/api/auth/me') return { success: true, access_token: 'offline-browser-fixture', csrf_token: 'fixture-csrf', user };
  if (p === '/api/site-settings' || p === '/api/site/settings') return { success: true, maintenance: { enabled: false }, maintenance_active: false, popup: { enabled: false } };
  if (p === '/api/admin/overview') return { success: true, cards: { paid_revenue_vnd: 123456789, topup_revenue_vnd: 34567000, plan_purchase_revenue_vnd: 88889789, total_orders: 1248, completed_orders: 1200, processing_orders: 12, total_users: 860, active_users: 824, total_wallet_balance_coin: 15200, users_with_coin: 235, queue_waiting: 8, queue_processing: 2, average_rating: 4.9, total_reviews: 128, pending_payments: 4 }, series: Array.from({ length: 14 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, revenue_vnd: (i % 5 + 1) * 199000, orders: i + 3 })), recent_orders: [order], recent_payments: [payment] };
  if (p === '/api/admin/users') return envelope([{ ...user, id: 2, username: longName, email: `${longName}@example.invalid`, role: 'user', balance_coin: 123456, wallet_balance_coin: 123456, orders_count: 24, payments_count: 12, created_at: now }]);
  if (p === '/api/admin/orders') return { ...envelope([order]), manual_pending_count: 1 };
  if (p === '/api/admin/payments') return envelope([payment]);
  if (p === '/api/admin/plans') return { success: true, plans: [plan] };
  if (p === '/api/admin/coupons') return { ...envelope([coupon]), coupons: [coupon] };
  if (p === '/api/admin/queue') return { ...envelope([{ ...order, client_id: order.queue_client_id, username: longName, status: 'waiting', position: 1, estimated_time: 15, added_at: now, retry_count: 2 }]), active_workers: 2, total_in_queue: 1 };
  if (p === '/api/admin/reviews') return envelope([{ id: 1, user_id: 2, display_name: 'Khách hàng kiểm tra giao diện', username: longName, rating: 5, content: 'Dịch vụ hỗ trợ nhanh, hướng dẫn rõ ràng và dễ thực hiện trên điện thoại.', status: 'approved', images: [], created_at: now }]);
  if (p === '/api/admin/creators') return envelope([{ id: 1, user_id: 2, display_name: 'Nhà sáng tạo Huy Dev', email: `${longName}@example.invalid`, tiktok_handle: 'huydev', tiktok_url: 'https://www.tiktok.com/@huydev', screenshot_url: '/logo-locket.png', follower_count: 123400, is_featured: true, is_active: true, require_review: false, sort_order: 1, created_at: now }]);
  if (p === '/api/admin/audit-logs') return envelope([{ id: 1, admin_username: longName, admin_email: `${longName}@example.invalid`, action: 'payment.manual_confirm', entity_type: 'payment', entity_id: 'PAY_0123456789ABCDEFGHIJKLMNOPQRST', ip_address: '192.0.2.100', user_agent: 'Responsive offline fixture', before_data: { status: 'pending' }, after_data: { status: 'paid' }, created_at: now }]);
  if (p === '/api/admin/provider/status') return { success: true, provider: { paused: false, allowed_categories: ['1month', 'yearly'] } };
  if (p === '/api/admin/netflix/status') return { success: true, status: { enabled: true, worker_enabled: true, configured: true, encryption_configured: true, paused: false }, products: [{ plan_code: '1m', display_name: 'Netflix 1 tháng', months: 1, retail_price_vnd: 59000, is_enabled: 1, provider_price_vnd: 39000, provider_stock: 12, provider_available: 1 }], jobs: { pending: 2 } };
  if (p === '/api/admin/netflix/orders') return envelope([{ id: 1, order_code: 'NF-0123456789ABCDEF', username: longName, email: `${longName}@example.invalid`, plan_code: '1m', plan_name_snapshot: 'Netflix 1 tháng', amount_vnd: 59000, coin_amount: 59, payment_method: 'qr', status: 'refund_pending', provider_request_id: 'LKH-NF-0123456789ABCDEFGHIJKLMNOPQRST', error_code: 'OUT_OF_STOCK', error_message: 'Nhà cung cấp đã hết key gói này.', created_at: now }]);
  if (p === '/api/admin/accounts') return { success: true, accounts: [{ slot_id: 'fixture-slot', email: `${longName}@example.invalid`, username: longName, status: 'ready' }] };
  if (p === '/api/admin/proxies') return { success: true, proxies: [{ id: 1, url: 'http://fixture-user:***@192.0.2.1:8080', enabled: true }], master_enabled: false };
  if (p === '/api/admin/tokens') return { success: true, tokens: [{ id: 1, index: 0, label: 'Payload kiểm tra responsive', added_at: now }] };
  if (p === '/api/admin/popup') return { success: true, popup: { enabled: false, title: 'Thông báo', message: 'Nội dung thông báo kiểm tra giao diện.', version: 1, icon: 'sparkles', routes: ['/*'] } };
  if (p === '/api/admin/site-settings') return { success: true, settings: { maintenance: { enabled: false, allow_admin: true }, theme: { name: 'gold' }, layout: { name: 'default' } } };
  if (p === '/api/admin/mobileconfig') return { success: true, exists: false };
  return envelope([]);
}

async function measure(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const outside = [...document.querySelectorAll('header button, header input, header select')].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1);
    }).map((el) => el.getAttribute('aria-label') || el.title || el.textContent.trim());
    const mainBox = main?.getBoundingClientRect();
    const overflowing = mainBox ? [...main.querySelectorAll('*')].filter((el) => {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.right <= mainBox.right + 1) return false;
      for (let parent = el.parentElement; parent && parent !== main; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (['auto', 'scroll', 'hidden'].includes(style.overflowX)) return false;
      }
      return true;
    }).slice(0, 6).map((el) => ({ tag: el.tagName, className: el.className, text: el.textContent.slice(0, 60) })) : [];
    return { viewport: innerWidth, document: document.documentElement.scrollWidth, main: main && { width: main.clientWidth, scroll: main.scrollWidth }, outside, overflowing };
  });
}

module.exports = { responseFor, measure };

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true });
  const failures = [], errors = [], results = [];
  const selectedTab = process.argv.find((arg) => arg.startsWith('--tab='))?.split('=')[1];
  const tabs = selectedTab ? [selectedTab] : ['overview', 'users', 'orders', 'payments', 'netflix', 'plans', 'coupons', 'queue', 'reviews', 'creators', 'system', 'audit-logs'];
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, hasTouch: true });
    await context.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== new URL(baseURL).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (request.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {
        errors.push(`Unexpected mutation blocked: ${request.method()} ${url.pathname}`);
        return route.fulfill({ status: 405, json: { success: false } });
      }
      return route.fulfill({ json: responseFor(url) });
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await context.addInitScript(() => localStorage.setItem('theme', new URL(location.href).searchParams.get('previewTheme') || 'light'));
    for (const theme of quick ? ['light'] : ['light', 'dark']) {
      if (detailsOnly) continue;
      for (const width of quick ? [quickWidth] : [320, 375, 768, 1024, 1280, 1536]) {
        await page.setViewportSize({ width, height: 900 });
        for (const tab of tabs) {
          await page.goto(`${baseURL}/admin?tab=${tab}&previewTheme=${theme}`);
          await page.getByRole('heading', { level: 1 }).waitFor();
          await page.waitForFunction(() => {
            const layout = document.querySelector('.admin-layout');
            return layout && getComputedStyle(layout).display === 'flex';
          });
          await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main .animate-spin'));
          const size = await measure(page);
          results.push({ theme, width, tab, ...size });
          if (size.document > width + 1 || size.main.scroll > size.main.width + 1 || size.outside.length) failures.push({ theme, width, tab, ...size });
          if (tab === 'overview') {
            const visibleBars = await page.locator('main [style*="height:"]').evaluateAll((bars) => bars.filter((bar) => bar.getBoundingClientRect().height > 1).length);
            if (visibleBars !== 14) failures.push({ theme, width, tab, reason: 'Revenue bars must have a visible height', visibleBars });
          }
          if ((!quick && width === 375 && ['overview', 'users'].includes(tab)) || (quick && selectedTab)) await page.screenshot({ path: path.join(output, `${theme}-${tab}-${width}.png`) });
        }
      }
    }
    if (!quick) {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`${baseURL}/admin?tab=overview`);
      const opener = page.getByRole('button', { name: 'Mở menu' });
      await opener.click();
      const drawer = page.getByRole('dialog', { name: 'Điều hướng quản trị' });
      await drawer.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await drawer.count(), 0, 'Escape must close navigation');
      assert.equal(await opener.evaluate((el) => el === document.activeElement), true, 'Focus must return to menu');
      await opener.click();
      await page.getByRole('dialog').getByRole('button', { name: 'Người dùng', exact: true }).click();
      await page.waitForURL('**tab=users');
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.equal(await page.locator('tbody td[data-label]').count() > 0, true, 'Mobile cards need field labels');
      await page.goto(`${baseURL}/admin?tab=plans`);
      await page.getByRole('button', { name: 'Thêm Gói Mới' }).click();
      const modal = page.getByRole('dialog');
      await modal.waitFor();
      for (const viewport of [{ width: 320, height: 568 }, { width: 812, height: 375 }]) {
        await page.setViewportSize(viewport);
        const box = await modal.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height + 1, 'Modal must fit viewport');
      }
      await page.screenshot({ path: path.join(output, 'plans-modal-landscape.png') });
      await modal.getByRole('button', { name: 'Đóng', exact: true }).click();
      for (const [tab, button] of [['creators', 'Nâng KOL'], ['coupons', 'Thêm mã mới']]) {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto(`${baseURL}/admin?tab=${tab}`);
        await page.getByRole('button', { name: button, exact: true }).click();
        const formDialog = page.getByRole('dialog');
        for (const viewport of [{ width: 320, height: 568 }, { width: 812, height: 375 }]) {
          await page.setViewportSize(viewport);
          const box = await formDialog.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height + 1, `${tab} form must fit viewport`);
          const contentFits = await formDialog.locator('.admin-modal-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
          assert.ok(contentFits, `${tab} form content must not overflow horizontally`);
        }
        await formDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
      }
      const systemSections = ['Account Pool & Rotator', 'Popup Thông Báo', 'Máy Chủ Proxy', 'Token Cache', 'Cấu Hình Mobileconfig', 'Bảo Trì & Hệ Thống'];
      for (const theme of ['light', 'dark']) {
        for (const width of [320, 768, 1024]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(`${baseURL}/admin?tab=system&previewTheme=${theme}`);
          for (const section of systemSections) {
            await page.getByRole('group', { name: 'Cấu hình hệ thống' }).getByRole('button', { name: section, exact: true }).click();
            const size = await measure(page);
            results.push({ theme, width, tab: `system/${section}`, ...size });
            if (size.main.scroll > size.main.width + 1 || size.outside.length) failures.push({ theme, width, tab: `system/${section}`, ...size });
          }
        }
      }
      for (const [tab, width] of [['overview', 1536], ['orders', 768], ['users', 375]]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto(`${baseURL}/admin?tab=${tab}&previewTheme=light`);
        await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main .animate-spin'));
        await page.screenshot({ path: path.join(output, `light-${tab}-${width}.png`) });
      }
    }
    console.log(JSON.stringify({ checks: results.length, failures, errors, screenshots: output }, null, 2));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, failures, errors }, null, 2));
    if (failures.length || errors.length) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
