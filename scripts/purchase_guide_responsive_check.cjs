/* Browser checks for the purchase guide. API responses use synthetic data. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {responseFor} = require('./admin_responsive_check.cjs');

const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), 'purchase-guide-responsive-'));
const quick = process.argv.includes('--quick');
const actionsOnly = process.argv.includes('--actions-only');
const webkitOnly = process.argv.includes('--webkit-only');
const results = [], failures = [], errors = [];
const welcomeChecks = [];
const landingChecks = [];
const dashboardChecks = [];
const actionChecks = [];
const customer = {id: 71, username: 'responsive-customer', display_name: 'Khách kiểm tra', role: 'user', email: 'customer@example.invalid'};
const manualPro = {id: 99, name: 'Locket Pro hướng dẫn', slug: 'pro-guide', duration_days: 30, price_vnd: 10000, price_coin: 10,
  supported_platforms: 'ios', service_type: 'locket', activation_provider: 'manual_locket_pro',
  ios_fulfillment_mode: 'manual_contact', android_fulfillment_mode: 'disabled', features: ['Admin hỗ trợ nâng cấp']};

function fixture(url) {
  if (url.pathname === '/api/auth/me' || url.pathname === '/api/auth/refresh') {
    return {success: true, access_token: 'browser-fixture', csrf_token: 'fixture', user: customer};
  }
  if (url.pathname === '/api/netflix/products') return {success: true, data: {enabled: true, currency: 'VND', products: [
    {plan: 'gold-30', product: 'locket', name: 'Locket Gold 30 ngày', price: 30000, months: 1, duration_days: 30, stock: 12, available: true},
    {plan: 'netflix-1m', product: 'netflix', name: 'Netflix 1 tháng', price: 30000, months: 1, stock: 12, available: true},
  ]}};
  if (url.pathname === '/api/plans') return {success: true, plans: [manualPro]};
  if (url.pathname === '/api/wallet') return {success: true, balance_coin: 100};
  if (url.pathname === '/api/orders/history') return {success: true, items: [], pagination: {total: 0, limit: 20, offset: 0, has_more: false}};
  if (url.pathname === '/api/platform-config') return {success: true, dns: {}, supported_platforms: ['ios', 'android'], bank_configured: true};
  if (url.pathname === '/api/reviews/me') return {success: true, review: null, has_review: false, is_eligible: false};
  return responseFor(url);
}

async function interceptRequest(route) {
  const request = route.request(), url = new URL(request.url());
  if (url.origin !== new URL(base).origin) return route.abort();
  if (!url.pathname.startsWith('/api/')) return route.continue();
  if (request.method() === 'POST' && url.pathname === '/api/lunakey/lookup') {
    errors.push('Manual Pro unexpectedly attempted an upstream lookup');
    return route.fulfill({status:503,json:{success:false,msg:'Lookup must not be required for Pro'}});
  }
  if (request.method() === 'POST' && url.pathname === '/api/checkout/review') {
    const draft = request.postDataJSON();
    return route.fulfill({json: {success: true, review: {review_token: 'fixture-review', expires_at: Date.now() / 1000 + 180, server_time: Date.now() / 1000,
      source: draft.source, method: draft.method, product: 'locket', name: manualPro.name, duration: {value: 30, unit: 'days'},
      fulfillment: draft.source === 'activation' ? 'manual_contact' : 'key_delivery', recipient: {label: 'Tài khoản Locket', value: draft.username || customer.username},
      platform: draft.platform || null, contact: {zalo: draft.contact_zalo || null, facebook: draft.contact_facebook || null},
      features: manualPro.features, original_vnd: 10000, discount_vnd: 0, total_vnd: 10000, total_coin: 10, coupon_code: null,
      balance_coin: 100, balance_after_coin: 90, notices: []}}});
  }
  if (request.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {
    errors.push(`Unexpected mutation: ${request.method()} ${url.pathname}`);
    return route.fulfill({status: 405, json: {success: false}});
  }
  return route.fulfill({json: fixture(url)});
}

async function checkWelcomeLifecycle(browser, engine) {
  const context = await browser.newContext({viewport: {width: 320, height: 568}, reducedMotion: 'reduce', hasTouch: true, isMobile: engine === 'webkit'});
  try {
    await context.route('**/*', interceptRequest);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(`${engine} welcome: ${error.message}`));
    await page.clock.install({time: new Date('2026-12-07T09:00:00Z')});
    const welcome = page.getByRole('dialog', {name: 'Mình hướng dẫn bạn dùng trang nhé!'});
    const launcher = page.getByRole('button', {name: 'Mở tinh linh hướng dẫn', exact: true});
    await page.goto(base + '/dashboard?tab=locket');
    await welcome.waitFor();
    await page.getByRole('button', {name: 'Mình tự khám phá', exact: true}).click();
    await welcome.waitFor({state: 'hidden'});
    await page.reload();
    await welcome.waitFor();
    await page.getByRole('button', {name: 'Tạm ẩn trong 2 giờ', exact: true}).click();
    await welcome.waitFor({state: 'hidden'});
    const deadline = await page.evaluate(() => JSON.parse(localStorage.getItem('purchase-guide:v1:user:71')).snoozedUntil);
    assert.ok(deadline > 0, 'The two-hour deadline must be saved.');
    await page.reload();
    await launcher.waitFor();
    assert.equal(await welcome.count(), 0, 'Reloading must respect the saved pause.');
    await launcher.click();
    await page.getByRole('dialog', {name: 'Tinh linh hướng dẫn'}).waitFor();
    await page.getByRole('button', {name: 'Đóng tinh linh', exact: true}).click();
    assert.equal(await welcome.count(), 0, 'Manual help must not cancel the pause.');
    await page.reload();
    await launcher.waitFor();
    const reloadedDeadline = await page.evaluate(() => JSON.parse(localStorage.getItem('purchase-guide:v1:user:71')).snoozedUntil);
    assert.equal(reloadedDeadline, deadline, 'Reloading must not extend the pause.');
    await page.clock.fastForward(2 * 60 * 60 * 1000);
    await welcome.waitFor();
    welcomeChecks.push({engine, reloadPromptsAgain: true, pauseSurvivesReload: true, manualHelpAvailable: true, expiresAfterTwoHours: true});
  } finally {await context.close();}
}

async function checkPostLoginGuide(browser, engine) {
  const context = await browser.newContext({viewport: {width: 375, height: 812}, reducedMotion: 'reduce', hasTouch: true, isMobile: engine === 'webkit'});
  let signedIn = false;
  try {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === new URL(base).origin && url.pathname === '/api/auth/login' && request.method() === 'POST') {
        signedIn = true;
        return route.fulfill({json: {success: true, access_token: 'browser-fixture', csrf_token: 'fixture', user: customer}});
      }
      if (url.origin === new URL(base).origin && (url.pathname === '/api/auth/me' || url.pathname === '/api/auth/refresh')) {
        return signedIn ? route.fulfill({json: fixture(url)}) : route.fulfill({status: 401, json: {success: false, error: 'not_authenticated'}});
      }
      return interceptRequest(route);
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(`${engine} post-login: ${error.message}`));
    await page.goto(base + '/');
    await page.getByRole('dialog', {name: 'Mình giúp bạn bắt đầu nhé!'}).getByRole('button', {name: 'Đăng nhập', exact: true}).click();
    await page.waitForURL(url => url.pathname === '/login');
    await page.getByLabel('Email hoặc Username', {exact: true}).fill('browser-fixture@example.invalid');
    await page.getByLabel('Mật khẩu', {exact: true}).fill('SyntheticOnly_2026!');
    await page.getByRole('button', {name: /^Đăng nhập$/i}).click();
    await page.waitForURL(url => url.pathname === '/dashboard');
    const welcome = page.getByRole('dialog', {name: 'Mình hướng dẫn bạn dùng trang nhé!'});
    await welcome.waitFor();
    await measure(page, welcome, 'post-login-welcome', engine, {width: 375, height: 812});
    await page.screenshot({path: path.join(output, `${engine}-375x812-post-login.png`)});
    await page.setViewportSize({width: 1536, height: 960});
    await measure(page, welcome, 'post-login-welcome', engine, {width: 1536, height: 960});
    await page.screenshot({path: path.join(output, `${engine}-1536x960-post-login.png`)});
    await welcome.getByRole('button', {name: 'Hướng dẫn mình', exact: true}).click();
    await page.getByRole('button', {name: 'Nâng cấp Locket Gold', exact: true}).click();
    await page.waitForURL(url => url.pathname === '/dashboard' && url.searchParams.get('tab') === 'locket');
    await page.getByRole('complementary', {name: 'Bước hướng dẫn mua'}).waitFor();
    dashboardChecks.push({engine, automaticGuideAfterLogin: true, mobileAndDesktop: true, startsSelectedProductGuide: true});
  } finally {await context.close();}
}

async function checkLandingPage(browser, engine) {
  const context = await browser.newContext({reducedMotion: 'reduce', hasTouch: true, isMobile: engine === 'webkit'});
  try {
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me' || url.pathname === '/api/auth/refresh') {
        return route.fulfill({status: 401, json: {success: false, error: 'not_authenticated'}});
      }
      return interceptRequest(route);
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(`${engine} landing: ${error.message}`));
    await page.clock.install({time: new Date('2026-12-07T09:00:00Z')});
    const welcome = page.getByRole('dialog', {name: 'Mình giúp bạn bắt đầu nhé!'});
    const launcher = page.getByRole('button', {name: 'Mở tinh linh hướng dẫn', exact: true});
    const sizes = [{width: 320, height: 568}, {width: 568, height: 320}, {width: 768, height: 1024}, {width: 1536, height: 960}];
    for (const viewport of sizes) {
      await page.setViewportSize(viewport);
      await page.goto(base + '/');
      await page.getByRole('heading', {level: 1, name: /Trải nghiệm Locket/}).waitFor();
      assert.equal(new URL(page.url()).pathname, '/', 'Anonymous customers must stay on the landing page.');
      await page.evaluate(() => document.fonts.ready);
      await measure(page, welcome, 'landing-welcome', engine, viewport);
      await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-landing.png`)});
      await welcome.getByRole('button', {name: 'Đăng nhập', exact: true}).waitFor();
      await welcome.getByRole('button', {name: 'Đăng ký tài khoản', exact: true}).waitFor();
      await checkDialog(page, 'landing-account', engine, viewport);
      await page.getByRole('button', {name: 'Xem hướng dẫn mua gói', exact: true}).click();
      await checkDialog(page, 'landing-choose', engine, viewport);
      await page.getByRole('button', {name: 'Về menu tinh linh', exact: true}).click();
      await page.getByRole('dialog').getByRole('button', {name: 'Câu hỏi thường gặp', exact: true}).click();
      await page.getByRole('dialog').getByRole('button', {name: 'Nâng cấp Locket Gold có cần iCloud không?', exact: true}).click();
      await page.getByRole('dialog').getByText(/Bạn không cần cung cấp tài khoản/).waitFor();
      await checkDialog(page, 'landing-faq', engine, viewport);
      await page.getByRole('button', {name: 'Đóng tinh linh', exact: true}).click();
    }
    for (const [label, destination] of [['Đăng nhập', '/login'], ['Đăng ký tài khoản', '/register']]) {
      await page.goto(base + '/');
      await welcome.getByRole('button', {name: label, exact: true}).click();
      await page.waitForURL(url => url.pathname === destination);
      assert.equal(new URL(page.url()).searchParams.get('returnTo'), '/dashboard');
    }
    for (const [choice, tab] of [['Nâng cấp Locket Gold', 'locket'], ['Nâng cấp Locket Pro', 'wizard&service=pro'], ['Mua key Netflix', 'netflix']]) {
      await page.goto(base + '/');
      await page.getByRole('button', {name: 'Xem hướng dẫn mua gói', exact: true}).click();
      await page.getByRole('button', {name: choice, exact: true}).click();
      await page.getByRole('button', {name: 'Đăng nhập để mua gói', exact: true}).click();
      await page.waitForURL(url => url.pathname === '/login');
      assert.equal(new URL(page.url()).searchParams.get('returnTo'), `/dashboard?tab=${tab}`);
    }
    await page.goto(base + '/');
    await page.getByRole('button', {name: 'Xem trang trước', exact: true}).click();
    await page.reload();
    await welcome.waitFor();
    await page.getByRole('button', {name: 'Tạm ẩn trong 2 giờ', exact: true}).click();
    await page.reload();
    await launcher.waitFor();
    assert.equal(await welcome.count(), 0, 'The landing-page guest pause must survive a reload.');
    const deadline = await page.evaluate(() => JSON.parse(localStorage.getItem('purchase-guide:v1:guest')).snoozedUntil);
    assert.ok(deadline > 0);
    await launcher.click();
    await page.getByRole('dialog', {name: 'Tinh linh hướng dẫn'}).waitFor();
    await page.getByRole('button', {name: 'Đóng tinh linh', exact: true}).click();
    await page.reload();
    await launcher.waitFor();
    await page.clock.fastForward(2 * 60 * 60 * 1000);
    await welcome.waitFor();
    landingChecks.push({engine, route: '/', viewportSizes: sizes.length, automaticAccountPrompt: true, loginAndRegistrationAvailable: true, guestGuideVisible: true, iCloudFaqAvailable: true,
      selectedProductSurvivesLogin: true, reloadPromptsAgain: true, guestSnoozeExpiresAfterTwoHours: true});
  } finally {await context.close();}
}

async function checkGuidedActions(browser, engine) {
  for (const viewport of [{width: 320, height: 568}, {width: 568, height: 320}, {width: 1536, height: 960}]) {
    const context = await browser.newContext({viewport, reducedMotion: 'reduce', hasTouch: true, isMobile: engine === 'webkit'});
    try {
      await context.route('**/*', interceptRequest);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(`${engine} actions: ${error.message}`));
      await page.goto(base + '/dashboard');
      await page.getByRole('button', {name: 'Hướng dẫn mình', exact: true}).click();
      await page.getByRole('button', {name: 'Nâng cấp Locket Pro', exact: true}).click();
      await page.waitForURL(url => url.searchParams.get('tab') === 'wizard' && url.searchParams.get('service') === 'pro');
      assert.equal(await page.getByRole('heading', {name: 'Locket Gold 30 ngày', exact: true}).count(), 0, 'Pro must open its own packages.');
      assert.equal(await page.getByTestId('purchase-guide-mask').count(), 0, 'Package selection must remain unrestricted.');
      await page.getByRole('button', {name: /Xem chi tiết gói Locket Pro hướng dẫn/}).click();
      await page.getByRole('button', {name: 'Chọn gói này', exact: true}).click();
      const expectTarget = async (target, scene) => {
        await page.locator(`[data-guide-target="${target}"]`).waitFor();
        await page.waitForFunction(anchor => {
          const highlight = document.querySelector(`[data-guide-target="${anchor}"]`);
          if (!highlight) return false;
          const box = highlight.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= innerHeight + 1 && box.width > 0 && box.height > 0;
        }, target).catch(async error => {
          console.log(JSON.stringify(await page.locator(`[data-guide-target="${target}"]`).evaluate(element => ({
            style: element.getAttribute('style'), bounds: element.getBoundingClientRect().toJSON(),
            parent: element.parentElement.getBoundingClientRect().toJSON(),
            width: innerWidth, height: innerHeight, devicePixelRatio, scrollY,
            visualViewport: {height: visualViewport?.height, offsetTop: visualViewport?.offsetTop, pageTop: visualViewport?.pageTop},
          }))));
          await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-${scene}-failed.png`)});
          throw error;
        });
        await measure(page, page.getByRole('complementary', {name: 'Bước hướng dẫn mua'}), scene, engine, viewport);
        await measure(page, page.getByTestId('purchase-guide-spotlight'), scene + '-highlight', engine, viewport);
        await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-${scene}.png`)});
        assert.equal(await page.getByRole('button', {name: /^Tiếp$/}).count(), 0, 'The guide must require the real action.');
      };
      await expectTarget('activation.username', 'action-username');
      const help = page.getByRole('button', {name:'Chưa biết lấy link hoặc username?',exact:true});
      await help.click();
      const picture = page.getByRole('img',{name:/Hồ sơ Locket minh họa/});
      await picture.waitFor();
      await picture.evaluate(img=>img.decode());
      assert.equal(await page.getByTestId('purchase-guide-spotlight').count(),0,'The coach must not cover the help picture.');
      await checkDialog(page,'pro-recipient-help',engine,viewport,'Đóng hướng dẫn lấy link Locket');
      await page.locator('.pro-recipient-help-image').scrollIntoViewIfNeeded();
      assert.equal(await page.locator('.pro-recipient-help-highlight rect[stroke]').count(),2,'The profile link and copy action both need highlights.');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Recipient help must not overflow the page.');
      await page.screenshot({path:path.join(output,`${engine}-${viewport.width}x${viewport.height}-pro-recipient-help.png`)});
      await page.getByRole('button',{name:'Đã hiểu, quay lại nhập',exact:true}).click();
      await page.locator('[data-guide-target="activation.username"]').waitFor();
      const routeBefore = page.url();
      // Dispatch directly to check the event guard even when the darkened control is covered by the coach.
      await page.getByRole('button', {name: 'Tổng quan', exact: true}).first().dispatchEvent('click');
      assert.equal(page.url(), routeBefore, 'Unrelated module navigation must wait for the highlighted action.');
      await page.getByPlaceholder(/huydev204/).fill('https://locket.cam/guide.customer');
      assert.equal(await page.getByRole('button', {name: 'Tra cứu', exact: true}).count(), 0, 'Manual Pro must not require lookup.');
      await page.getByRole('button', {name: 'Tiếp tục nhập liên hệ', exact: true}).click();
      await expectTarget('activation.contact', 'action-contact');
      await page.getByLabel(/Số điện thoại Zalo/).fill('0912345678');
      await page.getByRole('button', {name: 'Tiếp tục thanh toán', exact: true}).click();
      await expectTarget('activation.payment-method', 'action-method');
      await page.getByRole('button', {name: /Ví xu Locket/}).click();
      await expectTarget('activation.payment-review', 'action-preview');
      await page.getByRole('button', {name: /Xác nhận thanh toán ngay/}).click();
      const dialog = page.getByRole('dialog', {name: 'Bạn kiểm tra lại gói trước khi mua nhé'});
      await dialog.waitFor();
      const confirm = dialog.getByRole('button', {name: 'Xác nhận mua · 10 Coin', exact: true});
      await confirm.waitFor();
      assert.equal(await confirm.getAttribute('data-guide-confirm'), 'true');
      await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-action-confirm.png`)});
      await dialog.getByRole('button', {name: 'Quay lại chỉnh sửa', exact: true}).click();
      await page.getByRole('button', {name: 'Thu gọn hướng dẫn', exact: true}).click();
      await page.getByRole('button', {name: 'Tổng quan', exact: true}).first().click();
      await page.waitForURL(url => url.searchParams.get('tab') === 'overview');
      actionChecks.push({engine, viewport, dedicatedProModule: true, packageSelectionUnrestricted: true,
        realActionsRequired: true, outsideClicksBlocked: true, explicitConfirmation: true, canLeaveGuidance: true});
    } finally {await context.close();}
  }
}

async function measure(page, locator, scene, engine, viewport) {
  await locator.waitFor({state: 'visible'});
  const geometry = await locator.evaluate(element => {
    const box = element.getBoundingClientRect();
    const descendants = [...element.querySelectorAll('*')].filter(child => {
      const rect = child.getBoundingClientRect();
      return rect.width && rect.height && (rect.left < box.left - 1 || rect.right > box.right + 1);
    }).map(child => child.textContent.trim().slice(0, 70));
    return {left: box.left, top: box.top, right: box.right, bottom: box.bottom,
      scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
      viewportWidth: innerWidth, viewportHeight: innerHeight, descendants};
  });
  const result = {engine, viewport, scene, ...geometry};
  results.push(result);
  if (geometry.left < -1 || geometry.right > geometry.viewportWidth + 1
    || (scene !== 'gold-catalog' && (geometry.top < -1 || geometry.bottom > geometry.viewportHeight + 1))
    || geometry.scrollWidth > geometry.clientWidth + 1 || geometry.descendants.length) {
    failures.push(result);
  }
}

async function checkDialog(page, scene, engine, viewport, closeLabel = 'Đóng tinh linh') {
  const dialog = page.getByRole('dialog');
  await measure(page, dialog, scene, engine, viewport);
  await dialog.evaluate(element => {
    for (const child of [element, ...element.querySelectorAll('*')]) {
      if (getComputedStyle(child).overflowY === 'auto') child.scrollTop = child.scrollHeight;
    }
  });
  const close = dialog.getByRole('button', {name: closeLabel, exact: true});
  const closeReachable = await close.evaluate(element => {
    const box = element.getBoundingClientRect();
    const center = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return box.top >= 0 && box.bottom <= innerHeight && !!center && element.contains(center);
  });
  if (!closeReachable) failures.push({engine, viewport, scene, reason: 'The close button is hidden after scrolling the dialog.'});
  if (viewport.width === 320 || viewport.height === 320 || viewport.width === 768 || viewport.width === 1536) {
    await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-${scene}.png`)});
  }
}

(async () => {
  const viewports = quick ? [{width: 320, height: 568}, {width: 568, height: 320}] : [
    {width: 320, height: 568}, {width: 360, height: 640}, {width: 375, height: 812},
    {width: 390, height: 844}, {width: 414, height: 896}, {width: 568, height: 320},
    {width: 812, height: 375}, {width: 768, height: 1024}, {width: 1024, height: 768},
    {width: 1280, height: 800}, {width: 1536, height: 960}, {width: 1920, height: 1080},
  ];
  for (const [engine, launcher] of [['chromium', chromium], ['webkit', webkit]]) {
    if (webkitOnly && engine !== 'webkit') continue;
    const browser = await launcher.launch({headless: true});
    try {
      if (actionsOnly) {
        await checkGuidedActions(browser, engine);
      } else {
      const context = await browser.newContext({reducedMotion: 'reduce', hasTouch: true, isMobile: engine === 'webkit'});
      await context.route('**/*', interceptRequest);
      await context.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('theme', 'light');
      });
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(`${engine}: ${error.message}`));
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await page.goto(base + '/dashboard?tab=locket');
        await page.getByRole('heading', {name: 'Locket Gold 30 ngày', exact: true}).waitFor();
        await page.evaluate(() => document.fonts.ready);
        await measure(page, page.locator('main'), 'gold-catalog', engine, viewport);
        await measure(page, page.getByRole('dialog', {name: 'Mình hướng dẫn bạn dùng trang nhé!'}), 'welcome', engine, viewport);
        await page.screenshot({path: path.join(output, `${engine}-${viewport.width}x${viewport.height}-dashboard.png`)});
        await page.getByRole('button', {name: 'Hướng dẫn mình', exact: true}).click();
        await checkDialog(page, 'choose', engine, viewport);
        await page.getByRole('button', {name: 'Về menu tinh linh', exact: true}).click();
        await checkDialog(page, 'menu', engine, viewport);
        await page.getByRole('dialog').getByRole('button', {name: 'Câu hỏi thường gặp', exact: true}).click();
        const questions = page.getByRole('dialog').locator('button[aria-expanded]');
        for (const question of await questions.all()) await question.click();
        await checkDialog(page, 'faq', engine, viewport);
        await page.getByRole('button', {name: 'Về menu tinh linh', exact: true}).click();
        await page.getByRole('dialog').getByRole('button', {name: 'Liên hệ hỗ trợ', exact: true}).click();
        await checkDialog(page, 'support', engine, viewport);
        await page.getByRole('button', {name: 'Đóng tinh linh', exact: true}).click();
        await page.getByRole('dialog').waitFor({state: 'hidden'});
        await page.getByRole('button', {name: 'Mở tinh linh hướng dẫn', exact: true}).click();
        await page.getByRole('dialog').getByRole('button', {name: 'Hướng dẫn mua', exact: true}).click();
        await page.getByRole('button', {name: 'Nâng cấp Locket Gold', exact: true}).click();
        await measure(page, page.getByRole('complementary', {name: 'Bước hướng dẫn mua'}), 'coach', engine, viewport);
        await page.getByRole('button', {name: 'Bỏ qua hướng dẫn', exact: true}).click();
      }
      await context.close();
      await checkWelcomeLifecycle(browser, engine);
      await checkLandingPage(browser, engine);
       await checkPostLoginGuide(browser, engine);
       await checkGuidedActions(browser, engine);
      }
    } finally {await browser.close();}
    console.log(`${engine}: ${actionsOnly ? 3 : viewports.length} viewport sizes checked`);
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({results, welcomeChecks, landingChecks, dashboardChecks, actionChecks, failures, errors}, null, 2));
  console.log(JSON.stringify({checks: results.length, welcomeChecks, landingChecks, dashboardChecks, actionChecks, failures, errors, artifacts: output}, null, 2));
  assert.equal(failures.length + errors.length, 0, 'The purchase guide must fit each viewport and remain usable.');
})().catch(error => {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({results, welcomeChecks, landingChecks, dashboardChecks, actionChecks, failures, errors, error: error.message}, null, 2));
  console.error(error);console.log(`Artifacts: ${output}`);process.exitCode = 1;
});
