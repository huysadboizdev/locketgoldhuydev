/* Adversarial admin audit. Every API request is intercepted; writes are simulated. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { responseFor } = require('./admin_responsive_check.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-admin-edge-'));
const findings = [];

(async () => {
  const browser = await chromium.launch({ headless: true });
  async function session(override, timezoneId = 'Asia/Bangkok') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId });
    await context.addInitScript(() => localStorage.setItem('theme', 'light'));
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (await override(route, req, url)) return;
      if (req.method() !== 'GET' && url.pathname !== '/api/auth/refresh') return route.fulfill({ status: 405, json: { success: false, error: 'audit_write_blocked' } });
      return route.fulfill({ json: responseFor(url) });
    });
    return { context, page: await context.newPage() };
  }
  try {
    // A newer filter response must not be overwritten by the old filter's GET.
    {
      let release, started;
      const start = new Promise(resolve => { started = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      const { context, page } = await session(async (route, req, url) => {
        if (url.pathname !== '/api/admin/users' || !url.searchParams.get('role')) return false;
        const role = url.searchParams.get('role');
        if (role === 'user') { started(); await gate; }
        const result = responseFor(url);
        const marker = role === 'admin' ? 'NEW_ADMIN_RESULT' : 'OLD_USER_RESULT';
        result.items[0] = { ...result.items[0], username: marker, display_name: marker, role };
        await route.fulfill({ json: result });
        return true;
      });
      await page.goto(`${base}/admin?tab=users`);
      const filter = page.getByRole('combobox', { name: 'Tất cả quyền', exact: true });
      await filter.selectOption('user');
      await start;
      await filter.selectOption('admin');
      await page.getByText('NEW_ADMIN_RESULT', { exact: true }).waitFor();
      const oldResponse = page.waitForResponse(response => new URL(response.url()).searchParams.get('role') === 'user');
      release();
      await (await oldResponse).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await filter.inputValue(), 'admin');
      assert.equal(await page.getByText('NEW_ADMIN_RESULT', { exact: true }).count(), 1, 'Newest filter data must remain');
      assert.equal(await page.getByText('OLD_USER_RESULT', { exact: true }).count(), 0, 'Old response must not overwrite the current filter');
      findings.push({ case: 'stale-filter-response', passed: true });
      await page.screenshot({ path: path.join(output, 'stale-filter.png') });
      await context.close();
    }
    // Simulate a committed wallet adjustment whose response is lost, then retry.
    {
      const keys = [], ledger = new Map();
      const { context, page } = await session(async (route, req, url) => {
        if (!url.pathname.endsWith('/adjust-wallet') || req.method() !== 'POST') return false;
        const data = req.postDataJSON();
        keys.push(data.idempotency_key);
        if (!ledger.has(data.idempotency_key)) ledger.set(data.idempotency_key, data.amount_coin);
        if (keys.length === 1) await route.abort('failed');
        else await route.fulfill({ json: { success: true, balance_coin: [...ledger.values()].reduce((a, b) => a + b, 0) } });
        return true;
      });
      await page.goto(`${base}/admin?tab=users`);
      await page.getByTitle('Điều chỉnh số dư ví', { exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('spinbutton').fill('10');
      await dialog.getByLabel(/Lý do điều chỉnh/).fill('Audit fixture only');
      const submit = dialog.getByRole('button', { name: 'Cập nhật số dư', exact: true });
      await submit.click();
      await dialog.getByText('Failed to fetch', { exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] button:disabled'));
      await page.setViewportSize({ width: 320, height: 568 });
      const mobileDialog = await dialog.boundingBox();
      assert.ok(mobileDialog && mobileDialog.x >= 0 && mobileDialog.y >= 0
        && mobileDialog.x + mobileDialog.width <= 321 && mobileDialog.y + mobileDialog.height <= 569);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      await page.screenshot({ path: path.join(output, 'wallet-uncertain-mobile.png') });
      await page.reload();
      await page.getByRole('button', { name: 'Tiếp tục thao tác ví', exact: true }).click();
      assert.equal(await page.getByRole('dialog').getByRole('spinbutton').inputValue(), '10');
      assert.equal(await page.getByRole('dialog').getByRole('spinbutton').isDisabled(), true);
      await page.getByRole('dialog').getByRole('button', { name: 'Thử lại cùng thao tác', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1], 'Retry after reload must keep the same operation key');
      assert.equal(ledger.size, 1);
      assert.equal([...ledger.values()].reduce((a, b) => a + b, 0), 10);
      findings.push({ case: 'wallet-retry-key-and-reload', passed: true, simulatedLedgerEntries: ledger.size, simulatedAmount: 10, realRequestsSent: 0 });
      await context.close();
    }
    // Opening and saving an unchanged coupon should preserve its schedule.
    for (const [timezone, expectedLocalInput] of [['Asia/Bangkok', '2026-11-27T17:00'], ['UTC', '2026-11-27T10:00'], ['America/New_York', '2026-11-27T05:00']]) {
      const startsAt = Date.parse('2026-11-27T10:00:37Z') / 1000;
      let captured;
      const { context, page } = await session(async (route, req, url) => {
        if (url.pathname === '/api/admin/coupons' && req.method() === 'GET') {
          const result = responseFor(url);
          result.items[0].starts_at = startsAt;
          result.items[0].ends_at = startsAt + 86400;
          await route.fulfill({ json: result }); return true;
        }
        if (url.pathname === '/api/admin/coupons/1' && req.method() === 'PUT') {
          captured = req.postDataJSON();
          await route.fulfill({ json: { success: true, msg: 'Fixture updated' } }); return true;
        }
        return false;
      }, timezone);
      await page.goto(`${base}/admin?tab=coupons`);
      await page.getByTitle('Chỉnh sửa', { exact: true }).click();
      const displayed = await page.getByLabel('Thời gian bắt đầu (Tùy chọn)', { exact: true }).inputValue();
      await page.getByRole('dialog').getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      assert.equal(displayed, expectedLocalInput);
      assert.equal(captured.starts_at, startsAt, 'Untouched start must preserve its seconds');
      assert.equal(captured.ends_at, startsAt + 86400, 'Untouched end must preserve its seconds');
      findings.push({ case: 'coupon-schedule-roundtrip', timezone, passed: true, shiftSeconds: 0, realRequestsSent: 0 });
      await context.close();
    }
    // Stats errors belong inside the open stats dialog.
    {
      let attempts = 0;
      const { context, page } = await session(async (route, req, url) => {
        if (!url.pathname.endsWith('/stats')) return false;
        if (++attempts === 1) await route.fulfill({ status: 503, json: { success: false, msg: 'EDGE_STATS_UNAVAILABLE' } });
        else await route.fulfill({ json: { success: true, stats: { redeemed_count: 7, recent_redemptions: [] } } });
        return true;
      });
      await page.goto(`${base}/admin?tab=coupons`);
      await page.getByTitle('Thống kê chi tiết', { exact: true }).click();
      await page.getByText('EDGE_STATS_UNAVAILABLE', { exact: true }).waitFor();
      const dialog = page.getByRole('dialog');
      assert.equal(await dialog.getByRole('alert').getByText('EDGE_STATS_UNAVAILABLE', { exact: true }).count(), 1);
      assert.equal(await dialog.getByText('Không có dữ liệu thống kê cho mã này.', { exact: true }).count(), 0);
      await page.screenshot({ path: path.join(output, 'stats-error.png') });
      await dialog.getByRole('button', { name: 'Thử tải lại', exact: true }).click();
      await dialog.getByText('7', { exact: true }).waitFor();
      assert.equal(await dialog.getByRole('alert').count(), 0);
      assert.equal(attempts, 2);
      findings.push({ case: 'coupon-stats-error-and-retry', passed: true });
      await context.close();
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(findings, null, 2));
    console.log(JSON.stringify({ findings, output }, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
