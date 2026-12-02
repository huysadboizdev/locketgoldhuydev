/* Isolated UI audit: fixtures only; no requests can mutate the local database. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { responseFor } = require('./admin_responsive_check.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-admin-ux-'));
const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const systemOnly = process.argv.includes('--system-only');
const tabs = ['overview', 'users', 'orders', 'payments', 'netflix', 'plans', 'coupons', 'queue', 'reviews', 'creators', 'system', 'audit-logs'];
const failures = [], reports = [], errors = [];
let calls = [];
let scenario = 'normal';

async function inspect(page, label) {
  const report = await page.evaluate(() => {
    const root = document.querySelector('[role="dialog"]') || document.querySelector('main');
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const controls = [...root.querySelectorAll('input,select,textarea,button')].filter(visible);
    const unnamed = controls.filter(el => !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.labels?.length && !el.title && !(el.tagName === 'BUTTON' && el.textContent.trim()))
      .map(el => ({ tag: el.tagName, type: el.type, placeholder: el.getAttribute('placeholder') }));
    const clipped = [...root.querySelectorAll('input,select,textarea,button')].filter(visible).filter(el => {
      const r = el.getBoundingClientRect();
      if (['checkbox', 'radio', 'range'].includes(el.type)) return false;
      if (r.width < 28) return true;
      if (r.left >= -1 && r.right <= innerWidth + 1) return false;
      for (let ancestor = el.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(ancestor).overflowX)) return false;
      }
      return true;
    }).map(el => ({ tag: el.tagName, text: el.textContent.slice(0, 40), width: el.getBoundingClientRect().width }));
    const dialog = root.matches('[role="dialog"]');
    const box = root.getBoundingClientRect();
    const scrollAreas = [...root.querySelectorAll('*')].filter(el => visible(el) && getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight + 1);
    return { unnamed, clipped, dialog, horizontalOverflow: root.scrollWidth > root.clientWidth + 1,
      fits: box.left >= 0 && box.right <= innerWidth + 1 && box.top >= 0 && box.bottom <= innerHeight + 1,
      scrollAreas: scrollAreas.map(el => ({ className: el.className, height: el.clientHeight, scroll: el.scrollHeight })),
      background: getComputedStyle(root).backgroundColor };
  });
  reports.push({ label, ...report });
  if (report.unnamed.length || report.clipped.length || report.horizontalOverflow || !report.fits) failures.push({ label, ...report });
  return report;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    await context.addInitScript(() => localStorage.setItem('theme', new URL(location.href).searchParams.get('previewTheme') || 'light'));
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      calls.push(url.pathname);
      if (req.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {
        errors.push(`Mutation blocked: ${req.method()} ${url.pathname}`);
        return route.fulfill({ status: 405, json: { success: false } });
      }
      let result = responseFor(url);
      if (url.pathname === '/api/admin/users/2') {
        result = { success: true, user: responseFor(new URL('/api/admin/users', base)).items[0],
          wallet_transactions: [{ id: 1, type: 'adjustment', amount_coin: 10, balance_after: 1200, description: 'Long reference '.repeat(20), created_at: 1795680000 }],
          activation_orders: responseFor(new URL('/api/admin/orders', base)).items, payments: [], reviews: [] };
      }
      if (url.pathname === '/api/admin/orders') {
        result.items.push({ ...result.items[0], id: 102, status: 'processing', payment_method: 'qr' });
      }
      if (url.pathname.endsWith('/stats')) result = { success: true, stats: { redeemed_count: 3, reserved_count: 1, total_discount_vnd: 20000, total_revenue_vnd: 190000, recent_redemptions: [] } };
      if (scenario === 'error' && url.pathname.startsWith('/api/admin/')) return route.fulfill({ status: 503, json: { success: false, error: 'service_unavailable', msg: 'Không thể tải dữ liệu. Vui lòng thử lại.' } });
      if (scenario === 'empty' && url.pathname.startsWith('/api/admin/')) {
        result = { ...result, items: [], plans: [], coupons: [], accounts: [], products: [], series: [], recent_orders: [], recent_payments: [], total: 0, pagination: { page: 1, pages: 1, total: 0, limit: 10 } };
      }
      return route.fulfill({ json: result });
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    async function visit(tab, width = 375, theme = 'light', height = 812) {
      await page.setViewportSize({ width, height });
      await page.goto(`${base}/admin?tab=${tab}&previewTheme=${theme}`);
      await page.getByRole('heading', { level: 1 }).waitFor();
      await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main .animate-spin'));
    }
    for (const theme of systemOnly ? [] : ['light', 'dark']) {
      for (const width of [320, 768, 1280]) {
        for (const tab of tabs) {
          await visit(tab, width, theme);
          await inspect(page, `${theme}/${width}/${tab}`);
          if (theme === 'light' && width === 320) await page.screenshot({ path: path.join(output, `${tab}.png`), fullPage: true });
        }
      }
      console.log(`Completed page audit: ${theme}`);
    }
    for (const tab of systemOnly ? [] : tabs) {
      await visit(tab);
      calls = [];
      await page.getByRole('button', { name: 'Làm mới dữ liệu', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('header button:disabled'));
      const endpoint = `/api/admin/${tab === 'audit-logs' ? 'audit-logs' : tab === 'netflix' ? 'netflix/status' : tab === 'system' ? 'accounts' : tab}`;
      if (!calls.includes(endpoint)) failures.push({ label: `refresh/${tab}`, reason: `Header refresh did not request ${endpoint}`, calls });
    }
    const sections = ['Account Pool & Rotator', 'Popup Thông Báo', 'Máy Chủ Proxy', 'Token Cache', 'Cấu Hình Mobileconfig', 'Bảo Trì & Hệ Thống'];
    for (const theme of ['light', 'dark']) {
      for (const width of [320, 768, 1280]) {
        await visit('system', width, theme);
        for (const section of sections) {
          await page.getByRole('group', { name: 'Cấu hình hệ thống' }).getByRole('button', { name: section, exact: true }).click();
          await page.waitForFunction(() => !document.querySelector('main .animate-spin'));
          await inspect(page, `system/${theme}/${width}/${section}`);
        }
      }
    }
    const dialogs = [
      ['orders', '[title="Xem chi tiết"]'],
      ['orders', '[title="Nhận xử lý đơn"]'],
      ['orders', '[title="Xác nhận hoàn tất"]'],
      ['orders', '[title="Hủy đơn hàng"]'],
      ['orders', '[title="Hoàn tiền đơn hàng"]'],
      ['users', '[title="Điều chỉnh số dư ví"]'],
      ['users', '[title="Xem chi tiết & lịch sử"]'],
      ['users', '[title="Bấm để đổi quyền"]'],
      ['payments', '[title="Xác nhận thanh toán thủ công"]'],
      ['payments', '[title="Từ chối / Hủy giao dịch"]'],
      ['audit-logs', '[title="Xem payload JSON"]'],
      ['plans', 'button:has-text("Thêm Gói Mới")'],
      ['creators', 'button:has-text("Nâng KOL")'],
      ['coupons', 'button:has-text("Thêm mã mới")'],
      ['coupons', '[title="Thống kê chi tiết"]'],
      ['coupons', '[title="Xóa mã"]'],
      ['plans', '[title="Xóa gói"]'],
      ['reviews', '[title="Xóa đánh giá"]'],
    ];
    for (const theme of systemOnly ? [] : ['light', 'dark']) for (const [tab, selector] of dialogs) {
      await visit(tab, 375, theme);
      const opener = page.locator(`main ${selector}`).first();
      if (!await opener.count()) { failures.push({ label: `dialog/${tab}`, reason: `Missing ${selector}` }); continue; }
      await opener.click();
      await page.getByRole('dialog').waitFor();
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] .animate-spin'));
      for (const viewport of [{ width: 320, height: 568 }, { width: 812, height: 375 }]) {
        await page.setViewportSize(viewport);
        await inspect(page, `dialog/${theme}/${tab}/${selector}/${viewport.width}`);
        if (theme === 'light') await page.screenshot({ path: path.join(output, `${tab}-dialog-${viewport.width}-${dialogs.findIndex(d => d[1] === selector)}.png`) });
      }
      await page.keyboard.press('Escape');
    }
    if (!systemOnly) {
    await visit('overview', 1280);
    await page.locator('main').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.locator('.admin-desktop-sidebar').getByRole('button', { name: 'Người dùng', exact: true }).click();
    await page.waitForURL('**tab=users');
    await page.locator('main .admin-search-form').waitFor();
    await page.waitForFunction(() => !document.querySelector('main .animate-spin'));
    if (await page.locator('main').evaluate(el => el.scrollTop) !== 0) failures.push({ label: 'navigation/scroll', reason: 'New section must start at the top' });
    }
    await visit('system');
    const group = page.getByRole('group', { name: 'Cấu hình hệ thống' });
    for (const [section, field] of [['Popup Thông Báo', 'input[id="admin-adminsystem-1"]'], ['Bảo Trì & Hệ Thống', 'textarea']]) {
      await group.getByRole('button', { name: section, exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('main .animate-spin'));
      const input = page.locator(`main ${field}`).first();
      await input.fill('UNSAVED DRAFT');
      await page.getByRole('button', { name: 'Làm mới dữ liệu', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('header button:disabled'));
      if (await input.inputValue() !== 'UNSAVED DRAFT') failures.push({ label: `draft/${section}`, reason: 'Refresh must preserve unsaved edits' });
    }
    for (const state of systemOnly ? [] : ['empty', 'error']) {
      scenario = state;
      for (const tab of tabs) {
        await visit(tab, 320);
        await inspect(page, `${state}/${tab}`);
      }
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ reports, failures, errors }, null, 2));
    console.log(JSON.stringify({ checks: reports.length, failures, errors, output }, null, 2));
    if (failures.length || errors.length) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
