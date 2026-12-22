/* Every API response is synthetic. No purchases, customer writes or real messages. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {responseFor} = require('./admin_responsive_check.cjs');
const base = process.env.ADMIN_PREVIEW_URL || 'http://127.0.0.1:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'customer-mobile-ui-'));
const now = Math.floor(Date.now() / 1000);
const features = ['Quay video 30 giây có mic', 'Up ảnh, video từ bộ sưu tập', 'Khung widget tự chọn', 'Photobooth miễn phí', 'Filter AI 2 lượt/ngày', 'Quà tặng kèm theo', 'Tặng Spotify Premium', 'Tặng YouTube Premium', 'Tặng SoundCloud Go+', 'Tặng Wink VIP', 'Tặng Meitu VIP'];
const plans = [1, 365, 4000].map((days, i) => ({id: 9 + i, name: `Locket Gold Pro 6 in 1 ${i ? 'Gói dài hạn' : 'Dùng Thử'}`, slug: `fixture-${i}`, duration_days: days, price_vnd: i ? 100000 : 5000, price_coin: i ? 100 : 5,
  supported_platforms: 'ios', service_type: 'locket', activation_provider: 'manual_locket_pro', ios_fulfillment_mode: 'manual_contact', android_fulfillment_mode: 'disabled', inventory_status: 'in_stock', is_active: true, is_popular: i === 0, features}));
const orders = Array.from({length: 23}, (_, i) => ({source: 'key', service: 'netflix', order: {id: i + 1, order_code: `NF-UI-TEST-${i + 1}`, plan_name_snapshot: 'Netflix 1 tháng', plan_code: '1m', months_snapshot: 1, amount_vnd: 25000, coin_amount: 25, payment_method: 'coin', status: 'completed', product_type: 'netflix', created_at: now - i * 100, updated_at: now}}));
const txs = Array.from({length: 23}, (_, i) => ({id: i + 1, user_id: 1, type: 'topup', amount_coin: 25, balance_before: 0, balance_after: 25, description: `Giao dịch kiểm tra ${i + 1}`, created_at: now - i * 100}));
function fixture(url) {
  const p = url.pathname;
  if (['/api/auth/me', '/api/auth/refresh'].includes(p)) return {success: true, access_token: 'ui-fixture', csrf_token: 'ui-fixture', user: {id: 1, username: 'ui-customer', display_name: 'Khách kiểm tra', email: 'ui@example.invalid', role: 'user'}};
  if (p === '/api/site-settings') return {success: true, popup: {enabled: false}, login_notice: {enabled: false}, maintenance: {enabled: false}, maintenance_active: false, seasonal: {mode: 'auto', active_theme: 'christmas', events: [], effects: 'off', server_now: new Date().toISOString()}};
  if (p === '/api/plans') return {success: true, plans};
  if (p === '/api/wallet') return {success: true, balance_coin: 100000};
  if (p === '/api/pro-trial/status') return {success: true, trial: {day: '2026-12-10', free_remaining: 2, daily_limit: 2, resets_at: now + 3600, server_time: now, used: false, pending: false, eligible: true, message: '', price_vnd: 0, available_plan_ids: [9]}};
  if (p === '/api/platform-config') return {success: true, dns: {}, supported_platforms: ['ios', 'android'], bank_configured: true};
  if (p === '/api/reviews/me') return {success: true, review: null, has_review: false, is_eligible: false};
  if (['/api/orders/history', '/api/wallet/transactions'].includes(p)) {
    const items = p.includes('transactions') ? txs : orders;
    const limit = Number(url.searchParams.get('limit') || 5), offset = Number(url.searchParams.get('offset') || 0);
    return {success: true, items: items.slice(offset, offset + limit), pagination: {total: items.length, limit, offset, has_more: offset + limit < items.length}};
  }
  return responseFor(url);
}
async function reachable(locator) {
  await locator.evaluate(el => el.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'instant'}));
  const result = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    return {height: r.height, width: r.width, hit: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))};
  });
  assert(result.height >= 43 && result.hit, `Blocked touch target: ${JSON.stringify(result)}`);
}
async function layout(page, engine, width, scene, checks) {
  const result = await page.evaluate(() => ({width: innerWidth, scroll: document.documentElement.scrollWidth, header: document.querySelector('header').getBoundingClientRect().height}));
  assert(result.scroll <= result.width + 1, `${engine}/${width}/${scene} horizontal overflow: ${JSON.stringify(result)}`);
  if (width < 768) assert(result.header < 80, `Mobile header should fit one row: ${JSON.stringify(result)}`);
  checks.push({engine, width, scene, ...result});
  if ([390, 1536].includes(width)) await page.screenshot({path: path.join(output, `${engine}-${width}-${scene}.png`), fullPage: scene !== 'pro-expanded'});
}
(async () => {
  const checks = [], errors = [];
  for (const [engine, launcher, widths] of [['chromium', chromium, [320, 390, 768, 1536]], ['webkit', webkit, [375, 390, 812, 1536]]]) {
    const browser = await launcher.launch({headless: true});
    try {
      for (const width of widths) {
        const context = await browser.newContext({viewport: {width, height: width < 768 ? 844 : 960}, hasTouch: true, isMobile: width < 768, reducedMotion: 'reduce'});
        await context.addInitScript(() => {
          localStorage.setItem('theme', 'light');
          for (const scope of ['guest', 'user:1']) localStorage.setItem('purchase-guide:v1:' + scope, JSON.stringify({version: 1, snoozedUntil: Date.now() + 3600000, mode: 'minimized', completedJourneys: []}));
        });
        await context.route('**/*', route => {
          const req = route.request(), url = new URL(req.url());
          if (url.origin !== new URL(base).origin) return route.abort();
          if (!url.pathname.startsWith('/api/')) return route.continue();
          if (req.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {errors.push(`Unexpected mutation ${url.pathname}`); return route.fulfill({status: 405, json: {success: false}});}
          return route.fulfill({json: fixture(url)});
        });
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        page.on('pageerror', e => errors.push(e.message));
        for (const [tab, label] of [['orders', 'Phân trang đơn hàng'], ['wallet', 'Phân trang giao dịch ví']]) {
          await page.goto(`${base}/dashboard?tab=${tab}`);
          const nav = page.getByRole('navigation', {name: label});
          await nav.getByText(/Trang 1\/5/).waitFor();
          assert.equal(await nav.getByRole('combobox').inputValue(), '5');
          assert.equal(await page.locator('header').getByRole('button', {name: 'Mở tinh linh hướng dẫn'}).count(), 1);
          assert.equal(await page.getByRole('button', {name: 'Mở tinh linh hướng dẫn'}).evaluate(el => getComputedStyle(el).position), 'relative');
          await reachable(nav.getByRole('button', {name: 'Trang sau'}));
          await nav.getByRole('button', {name: 'Trang sau'}).tap();
          await nav.getByText(/Trang 2\/5/).waitFor();
          await nav.getByRole('combobox').selectOption('10');
          await nav.getByText(/Trang 1\/3/).waitFor();
          await nav.getByRole('combobox').selectOption('15');
          await nav.getByText(/Trang 1\/2/).waitFor();
          await nav.getByText(/Hiển thị 1–15/).waitFor();
          await reachable(nav.getByRole('combobox'));
          await layout(page, engine, width, tab, checks);
        }
        if (width < 768) {
          const mobileNav = page.getByRole('navigation', {name: 'Thanh điều hướng di động'});
          assert.equal(await mobileNav.getByRole('button').count(), 5);
          await mobileNav.getByRole('button', {name: 'Thêm'}).tap();
          const more = page.getByRole('dialog', {name: 'Thêm tiện ích'});
          await reachable(more.getByRole('switch'));
          await more.getByRole('switch').tap();
          assert.equal(await more.getByRole('switch').getAttribute('aria-checked'), 'true');
          await more.getByRole('switch').tap();
          await reachable(more.getByRole('button', {name: 'Cài đặt DNS'}));
          await more.getByRole('button', {name: 'Cài đặt DNS'}).tap();
          await page.getByRole('list', {name: 'Bốn bước cài đặt trên iPhone'}).waitFor();
          await page.getByRole('button', {name: 'Bật tin cậy chứng chỉ'}).tap();
          await layout(page, engine, width, 'dns', checks);
        }
        await page.goto(`${base}/dashboard?tab=wizard&service=pro`);
        const cards = page.locator('.pro-plan-card');
        await cards.first().waitFor();
        if (width < 640) {
          const first = cards.first();
          assert((await first.boundingBox()).height < 430, 'Mobile card should be compact');
          await reachable(first.getByRole('button', {name: /Xem chi tiết gói/}));
          await first.getByRole('button', {name: /Xem quyền lợi và quà tặng/}).tap();
          assert.equal(await page.getByRole('dialog').count(), 0, 'Disclosure must not open purchase');
          await first.getByRole('list', {name: 'Quyền lợi Locket Pro'}).waitFor();
          await layout(page, engine, width, 'pro-expanded', checks);
          await first.getByRole('button', {name: /Thu gọn quyền lợi và quà tặng/}).tap();
        }
        await layout(page, engine, width, 'pro', checks);
        await page.getByRole('button', {name: 'Mở tinh linh hướng dẫn'}).tap();
        const help = page.getByRole('dialog', {name: 'Tinh linh hướng dẫn'});
        await help.getByText(/còn 2\/2 suất/i).waitFor();
        await reachable(help.getByRole('button', {name: 'Đóng tinh linh'}));
        await help.getByRole('button', {name: 'Đóng tinh linh'}).tap();
        await context.close();
        console.log(`${engine}: ${width}px passed`);
      }
    } finally {await browser.close();}
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({checks, errors}, null, 2));
  console.log(JSON.stringify({checks: checks.length, errors, output}, null, 2));
  assert.equal(errors.length, 0);
})().catch(error => {console.error(error); console.error({output}); process.exitCode = 1;});
