/* Admin presentation checks. Every API call uses synthetic data; writes are blocked. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {responseFor, measure} = require('./admin_responsive_check.cjs');
const base = process.env.ADMIN_PREVIEW_URL || 'http://127.0.0.1:4173';
const baseline = process.argv.includes('--baseline');
const ordersOnly = process.argv.includes('--orders-only');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-polish-'));
const checks = [], failures = [], errors = [];
const now = Math.floor(Date.now() / 1000);
const names = ['tranhaidang051206', 'hpt12042006', 'khach_hang_ten_rat_dai_0123456789'];
const orders = ['completed', 'paid', 'processing'].map((status, i) => ({id: 78 - i, user_id: 11 + i, user_username: names[i], user_email: `fixture${i}@example.invalid`, username: names[i],
  plan_name_snapshot: 'Locket Gold Pro 4 in 1 Dùng Thử', duration_days_snapshot: 1, price_vnd_snapshot: i ? 5000 : 0, price_coin_snapshot: i ? 5 : 0, is_free_trial: !i, is_pro_trial: true,
  payment_method: i ? 'qr' : 'coin', status, platform: 'ios', fulfillment_mode_snapshot: 'manual_contact', activation_provider_snapshot: 'manual_locket_pro', service_type_snapshot: 'locket',
  contact_zalo: '0901234567', contact_facebook: 'https://facebook.com/example.fixture', locket_username: i ? '@tranhaidang' : 'https://locket.cam/pthaoo.1204', created_at: now - i * 86400, updated_at: now}));
function fixture(url) {
  const result = responseFor(url), p = url.pathname;
  if (p === '/api/admin/orders') return {...result, items: orders, pagination: {total: 3, page: 1, pages: 1, limit: 10}, manual_pending_count: 1, trial_today: {free_remaining: 1}};
  if (p === '/api/admin/transactions') return {...result, items: [{id: 301, source: 'payment', user_id: 2, customer_username: names[0], payment_code: 'PAY-UI-TEST', transfer_code: 'HUY-TEST-123', purpose: 'wallet_topup', amount_vnd: 25000, coin_amount: 25, status: 'pending', bank_transaction_id: 'BANK-REFERENCE-0123456789', created_at: now}], pagination: {total: 1, page: 1, pages: 1, limit: 10}, total: 1};
  if (p === '/api/admin/frame-requests') return {success: true, items: [], pagination: {total: 0, limit: 10, offset: 0, has_more: false}};
  return result;
}
async function inspect(page, engine, width, theme, tab) {
  const sizing = await measure(page);
  const extra = await page.evaluate(() => {
    const header = document.querySelector('header'), main = document.querySelector('main');
    const badges = [...document.querySelectorAll('main .admin-status-badge')].map(el => ({text: el.textContent.trim(), height: el.getBoundingClientRect().height, lines: el.getClientRects().length, whiteSpace: getComputedStyle(el).whiteSpace}));
    return {header: header.getBoundingClientRect().height, contentHeight: main.clientHeight, headings: [...main.querySelectorAll('table thead th')].length, badges};
  });
  const result = {engine, width, theme, tab, ...sizing, ...extra};
  checks.push(result);
  if (sizing.document > width + 1 || sizing.main.scroll > sizing.main.width + 1 || sizing.outside.length || sizing.overflowing.length) failures.push({...result, reason: 'overflow'});
  if (!baseline && width < 640 && extra.header > 86) failures.push({...result, reason: 'mobile header too tall'});
  if (!baseline && ['orders', 'payments'].includes(tab) && extra.headings > 6) failures.push({...result, reason: 'too many table columns'});
  if (!baseline && ['orders', 'payments'].includes(tab) && !extra.badges.length) failures.push({...result, reason: 'missing readable status'});
  if (extra.badges.some(b => b.lines > 1 || b.height > 34 || b.whiteSpace !== 'nowrap' || b.text === 'completed')) failures.push({...result, reason: 'broken status badge'});
  if ([390, 1536].includes(width) && ['orders', 'payments', 'overview'].includes(tab)) await page.screenshot({path: path.join(output, `${engine}-${width}-${theme}-${tab}.png`)});
}
(async () => {
  const matrix = baseline ? [['chromium', chromium, [390, 1536]]] : [['chromium', chromium, [320, 390, 768, 1280, 1536]], ['webkit', webkit, [390, 812, 1536]]];
  for (const [engine, launcher, widths] of matrix) {
    const browser = await launcher.launch({headless: true});
    try {
      const context = await browser.newContext({viewport: {width: 1536, height: 960}, hasTouch: true, reducedMotion: 'reduce'});
      await context.addInitScript(() => localStorage.setItem('theme', new URL(location.href).searchParams.get('previewTheme') || 'light'));
      await context.route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (req.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {errors.push(`Blocked write ${req.method()} ${url.pathname}`); return route.fulfill({status: 405, json: {success: false}});}
        return route.fulfill({json: fixture(url)});
      });
      const page = await context.newPage(); page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      for (const width of widths) for (const theme of baseline ? ['light'] : ['light', 'dark']) {
        await page.setViewportSize({width, height: width === 812 ? 375 : 960});
        for (const tab of ordersOnly ? ['orders'] : ['orders', 'payments', 'users', 'overview', 'queue', 'frame-requests']) {
          await page.goto(`${base}/admin?tab=${tab}&previewTheme=${theme}`);
          await page.getByRole('heading', {level: 1}).waitFor();
          await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main .animate-spin'));
          await inspect(page, engine, width, theme, tab);
          if (!baseline && tab === 'orders') {
            const table = page.getByRole('table');
            const detail = table.getByTitle('Xem chi tiết', {exact: true}).first();
            await detail.tap();
            const dialog = page.getByRole('dialog'); await dialog.waitFor();
            const box = await dialog.boundingBox(), viewport = page.viewportSize();
            if (!box || box.x < -1 || box.y < -1 || box.x + box.width > viewport.width + 1 || box.y + box.height > viewport.height + 1) failures.push({engine, width, theme, reason: 'detail modal outside viewport', box});
            await page.keyboard.press('Escape'); await dialog.waitFor({state: 'hidden'});
          }
        }
        if (!baseline && width < 1280) {
          await page.getByRole('button', {name: 'Mở menu', exact: true}).tap();
          const menu = page.getByRole('dialog', {name: 'Điều hướng quản trị'});
          assert.equal(await menu.getByRole('navigation', {name: 'Các mục quản trị'}).getByRole('button').count(), 13);
          await menu.getByRole('button', {name: 'Đơn Locket thủ công', exact: true}).tap();
          await page.waitForURL('**tab=orders');
          await menu.waitFor({state: 'hidden'});
        }
        console.log(`${engine}: ${width}px ${theme} checked`);
      }
      await context.close();
    } finally {await browser.close();}
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({checks, failures, errors}, null, 2));
  console.log(JSON.stringify({checks: checks.length, failures, errors, output}, null, 2));
  assert.equal(failures.length, 0); assert.equal(errors.length, 0);
})().catch(error => {console.error(error); console.error({output}); process.exitCode = 1;});
