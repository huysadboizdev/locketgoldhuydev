/* Local UI regression. All mutations are intercepted; no real requests or Telegram sends. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browserName = process.env.FRAME_BROWSER || 'chromium';
const {responseFor} = require('./admin_responsive_check.cjs');
const base = process.env.FRAME_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-frames-'));

(async () => {
  const catalog = await (await fetch(`${base}/api/frames`)).json();
  assert.equal(catalog.items.length, 53);
  const frame = catalog.items[0];
  const browser = await playwright[browserName].launch({headless:true, ...(process.env.PLAYWRIGHT_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_EXECUTABLE} : {})});
  const results = [], errors = [];
  try {
    for (const role of ['user', 'admin']) {
      let record = null, posts = 0;
      const context = await browser.newContext();
      await context.addInitScript(() => {
        localStorage.setItem('theme', new URL(location.href).searchParams.get('previewTheme') || 'light');
      });
      await context.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url()), p = url.pathname;
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!p.startsWith('/api/')) return route.continue();
        if (request.method() === 'GET' && (p === '/api/frames' || p.startsWith('/api/frames/images/'))) return route.continue();
        let data;
        if (p === '/api/frame-requests' && request.method() === 'POST') {
          posts++;
          const body = request.postDataJSON();
          assert.equal(body.frame_id, frame.id);
          assert.equal(body.username, '@qa_user');
          record = {id:1,request_code:'FRAME000001',user_id:2,website_username:'qa_web',locket_username:'qa_user',frame_id:frame.id,frame_name_snapshot:frame.name,frame_sha256_snapshot:'a'.repeat(64),image_url:frame.image_url,status:'pending',created_at:Date.now()/1000,updated_at:Date.now()/1000,notification_status:'sent'};
          data = {success:true,request:record,idempotent:false};
        } else if (p === '/api/frame-requests/mine' || p === '/api/admin/frame-requests') {
          data = {success:true,items:record?[record]:[],pagination:{total:record?1:0,limit:10,offset:0,has_more:false}};
        } else if (/^\/api\/admin\/frame-requests\/1\/(start|complete)$/.test(p) && request.method() === 'POST') {
          record.status = p.endsWith('/start') ? 'processing' : 'completed';
          data = {success:true,request:record};
        } else if (request.method() !== 'GET' && p !== '/api/auth/refresh') {
          errors.push(`Unexpected mutation: ${request.method()} ${p}`);
          return route.fulfill({status:405,json:{success:false}});
        } else {
          data = responseFor(url);
          if (p.startsWith('/api/auth/') && data.user) data = {...data,user:{...data.user,role}};
          if (p === '/api/plans') data = {success:true,plans:[]};
          if (p === '/api/wallet') data = {success:true,balance_coin:0};
        }
        return route.fulfill({json:data});
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      if (role === 'admin') record = {id:1,request_code:'FRAME000001',website_username:'qa_web',locket_username:'qa_user',frame_name_snapshot:frame.name,image_url:frame.image_url,status:'pending',created_at:Date.now()/1000,updated_at:Date.now()/1000,notification_status:'sent'};
      for (const theme of ['light','dark']) {
        for (const viewport of [{width:320,height:568},{width:568,height:320},{width:390,height:844},{width:1536,height:960}]) {
          await page.setViewportSize(viewport);
          await page.goto(`${base}/${role === 'admin' ? 'admin?tab=frame-requests&request_id=1' : 'dashboard?tab=frames'}&previewTheme=${theme}`);
          if (role === 'user') {
            try {await page.locator('.lf-card').first().waitFor();} catch (error) {
              await page.screenshot({path:path.join(output,'failure.png')});
              console.error({url:page.url(),body:(await page.locator('body').innerText()).slice(0,3500),output,errors});
              throw error;
            }
            assert.equal(await page.locator('.lf-card').count(),53);
            await page.getByRole('button',{name:'Đóng tinh linh',exact:true}).click();
            if (viewport.width === 390 || viewport.width === 1536) {
              await page.screenshot({path:path.join(output,`catalog-${theme}-${viewport.width}.png`)});
            }
            await page.getByRole('textbox',{name:'Tìm khung'}).fill(frame.name);
            assert.ok(await page.locator('.lf-card').count() >= 1);
            await page.getByRole('textbox',{name:'Tìm khung'}).fill('');
            await page.locator('.lf-card').first().click();
            await page.getByRole('textbox',{name:'Username hoặc link Locket'}).fill('@qa_user');
            await page.getByRole('button',{name:'Xem lại yêu cầu',exact:true}).click();
          } else await page.getByRole('button',{name:'Bắt đầu xử lý',exact:true}).waitFor();
          const dialog = page.getByRole('dialog');
          const background = await dialog.evaluate(el => getComputedStyle(el).backgroundColor);
          assert.ok(background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent', 'Modal needs an opaque readable background');
          const box = await dialog.boundingBox();
          assert.ok(box && box.x >= 0 && box.y >= 0 && box.x+box.width <= viewport.width+1 && box.y+box.height <= viewport.height+1,`Dialog outside ${JSON.stringify(viewport)}`);
          const width = await page.evaluate(() => document.documentElement.scrollWidth);
          assert.ok(width <= viewport.width+1,`Horizontal overflow ${width} > ${viewport.width}`);
          await page.screenshot({path:path.join(output,`${role}-${theme}-${viewport.width}.png`)});
          if (role === 'user') {
            const confirm = page.getByRole('button',{name:'Xác nhận gửi yêu cầu',exact:true});
            await confirm.scrollIntoViewIfNeeded();
            if (theme === 'light' && viewport.width === 390) {
              await confirm.click();
              await page.getByText('Đã gửi yêu cầu FRAME000001',{exact:true}).waitFor();
              assert.equal(posts,1);
            } else await page.getByRole('button',{name:'Đóng xem trước',exact:true}).click();
          } else {
            await page.getByRole('button',{name:'Bắt đầu xử lý',exact:true}).click();
            await page.getByRole('button',{name:'Đánh dấu hoàn thành',exact:true}).click();
            await page.locator('.lf-modal .lf-status-completed').waitFor();
            record.status = 'pending';
          }
          results.push({role,theme,...viewport});
        }
      }
      await context.close();
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({browser:browserName,passed:results.length,output,errors},null,2));
  } finally {await browser.close();}
})().catch(error => {console.error(error);process.exitCode=1;});
