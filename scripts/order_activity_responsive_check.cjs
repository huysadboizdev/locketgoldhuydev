/* Offline browser regression: every API call is intercepted; no real orders or provider calls. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.ACTIVITY_PREVIEW_URL || 'http://127.0.0.1:4178';
const output = fs.mkdtempSync(path.join(process.env.ACTIVITY_ARTIFACT_ROOT || process.env.TEMP || process.cwd(), 'order-activity-'));
const config = {enabled: true, revision: 1, audience: 'all', show_auth_pages: false,
  first_delay_min_seconds: 0, first_delay_max_seconds: 0, display_seconds: 15,
  delay_min_seconds: 2, delay_max_seconds: 5, repeat_window_seconds: 600, history_days: null, service_types: ['locket','pro','netflix']};
const item = {event_key: 'public-history-fixture', actor_key: 'public-customer-fixture', actor_label: '@hu***', source: 'historical_order',
  service: 'locket', product_name: 'Locket Gold — tên gói dài kiểm tra cách xuống dòng trên điện thoại và máy tính', duration_label: '365 ngày',
  action: 'key_delivered', order_created_at: Date.parse('2026-12-08T12:00:00+07:00') / 1000, completed_at: null, destination: '/dashboard?tab=locket'};
const user = {id: 2, username: 'browser_fixture', display_name: 'Khách kiểm tra', email: 'fixture@example.invalid', role: 'user'};
const sizes = [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1536,height:960},{width:812,height:375}];

function responseFor(p, authenticated) {
  if (p === '/api/activity-notifications') return {success:true, config, items:[item], refresh_after_seconds:60};
  if (p === '/api/auth/csrf') return {success:true, csrf_token:'browser-fixture-csrf'};
  if (p === '/api/auth/refresh' || p === '/api/auth/me') return authenticated
    ? {success:true,access_token:'browser-fixture-token',csrf_token:'browser-fixture-csrf',user}
    : {success:false,error:'missing_refresh_token'};
  if (p === '/api/site-settings') return {success:true,maintenance_active:false,maintenance:{enabled:false},
    popup:{enabled:false},login_notice:{enabled:false},seasonal:{mode:'off'},theme:{name:'gold'},layout:{name:'stacked'}};
  if (p === '/api/reviews') return {success:true,reviews:[],stats:{total:0,average:0,distribution:{}},pagination:{total:0,has_more:false}};
  if (p === '/api/reviews/me') return {success:true,eligible:false,has_review:false,review:null};
  if (p === '/api/creators') return {success:true,creators:[],total:0};
  if (p === '/api/plans') return {success:true,plans:[]};
  if (p === '/api/wallet') return {success:true,balance_coin:0};
  if (p === '/api/pro-trial/status') return {success:true,eligible:false,used:true,pending:false,free_remaining:0,plans:[]};
  if (p === '/api/queue/global-status') return {success:true,total_queue:0,status:'idle',estimated_time:0};
  return {success:true,items:[],pagination:{total:0,has_more:false,limit:20,offset:0}};
}

(async () => {
  const results = [], errors = [];
  for (const engine of ['chromium','webkit']) {
    const browser = await playwright[engine].launch({headless:true});
    try {
      for (const authenticated of [false,true]) for (const theme of ['light','dark']) for (const viewport of sizes) {
        const context = await browser.newContext({viewport,reducedMotion:'reduce',hasTouch:true});
        try {
          await context.addInitScript(({theme}) => {
            localStorage.setItem('theme',theme);
            for (const scope of ['guest','user:2']) localStorage.setItem(`purchase-guide:v1:${scope}`,JSON.stringify({version:1,snoozedUntil:Date.now()+7_000_000,mode:'minimized',completedJourneys:[]}));
          }, {theme});
          await context.route('**/*',async route => {
            const req=route.request(),url=new URL(req.url());
            if(url.origin !== new URL(base).origin) return route.abort();
            if(!url.pathname.startsWith('/api/')) return route.continue();
            if(req.method() !== 'GET' && url.pathname !== '/api/auth/refresh') {
              errors.push(`Unexpected mutation ${req.method()} ${url.pathname}`);
              return route.fulfill({status:405,json:{success:false}});
            }
            const status=!authenticated && ['/api/auth/refresh','/api/auth/me'].includes(url.pathname)?401:200;
            return route.fulfill({status,json:responseFor(url.pathname,authenticated)});
          });
          const page=await context.newPage();
          page.on('pageerror',error=>errors.push(error.message));
          await page.goto(base+(authenticated?'/dashboard':'/'));
          const card=page.getByRole('complementary',{name:'Đơn hàng đã hoàn tất'});
          await card.waitFor({state:'visible'});
          assert.match(await card.innerText(),/08\/12\/2026/);
          assert.equal(await page.locator('.oa-card').count(),1);
          const box=await card.boundingBox();
          assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=viewport.width+1 && box.y+box.height<=viewport.height+1,`Card outside viewport ${engine} ${authenticated} ${JSON.stringify(viewport)} ${JSON.stringify(box)}`);
          if(authenticated && viewport.width<768) assert.ok(box.y+box.height<=viewport.height-56,'Card overlaps mobile bottom nav');
          const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
          assert.equal(overflow,false,'Horizontal page overflow');
          const animation=await card.evaluate(el=>getComputedStyle(el).animationName);
          assert.equal(animation,'none','Reduced motion must disable animation');
          const launcher=page.getByRole('button',{name:'Mở tinh linh hướng dẫn'});
          if(await launcher.isVisible()) {
            const guide=await launcher.boundingBox();
            assert.ok(guide && (box.x+box.width<=guide.x || guide.x+guide.width<=box.x || box.y+box.height<=guide.y || guide.y+guide.height<=box.y),'Card overlaps guide launcher');
          }
          if(viewport.width===320 || viewport.width===1536) await page.screenshot({path:path.join(output,`${engine}-${authenticated?'customer':'guest'}-${theme}-${viewport.width}.png`)});
          await card.getByRole('button',{name:'Tạm ẩn trong 2 giờ'}).click();
          await card.waitFor({state:'hidden'});
          assert.ok(await page.evaluate(()=>Number(localStorage.getItem('locket:historical-activity:snoozed'))>Date.now()));
          results.push({engine,authenticated,theme,...viewport});
        } finally {await context.close();}
      }
      for(const viewport of [{width:320,height:568},{width:1536,height:960}]) {
        const context=await browser.newContext({viewport,reducedMotion:'reduce'});
        let saved={...config,enabled:false},saves=0;
        try {
          await context.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url()),p=url.pathname;
            if(url.origin!==new URL(base).origin) return route.abort();
            if(!p.startsWith('/api/')) return route.continue();
            if(p==='/api/admin/activity-notifications') {
              if(req.method()==='PUT') {saved={...req.postDataJSON(),revision:saved.revision+1};saves++;}
              return route.fulfill({json:{success:true,config:saved}});
            }
            if(p==='/api/admin/activity-notifications/preview') return route.fulfill({json:{success:true,config:req.postDataJSON(),items:[item],refresh_after_seconds:60}});
            if(req.method()!=='GET' && p!=='/api/auth/refresh') {errors.push(`Unexpected admin mutation ${req.method()} ${p}`);return route.fulfill({status:405,json:{success:false}});}
            let data=responseFor(p,true);
            if(data.user) data={...data,user:{...user,role:'admin'}};
            if(p==='/api/admin/overview') data={success:true,cards:{},charts:{}};
            if(p==='/api/admin/accounts') data={success:true,accounts:[]};
            return route.fulfill({json:data});
          });
          const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
          await page.goto(base+'/admin?tab=system');
          await page.getByRole('button',{name:'Thông báo đơn hàng cũ',exact:true}).click();
          await page.getByLabel('Bật thông báo',{exact:true}).waitFor();
          await page.getByRole('button',{name:'Liên tục',exact:true}).click();
          assert.equal(await page.getByLabel('Nghỉ tối thiểu (giây)').inputValue(),'2');
          await page.getByRole('button',{name:'Xem thử',exact:true}).click();
          const preview=page.getByRole('complementary',{name:'Đơn hàng đã hoàn tất'});
          await preview.waitFor({state:'visible'});assert.match(await preview.innerText(),/08\/12\/2026/);
          assert.equal(saves,0,'Preview must not save settings');
          await page.getByLabel('Bật thông báo',{exact:true}).check();
          await page.getByRole('button',{name:'Lưu cấu hình',exact:true}).click();
          await page.getByText('Đã lưu cấu hình thông báo.',{exact:true}).waitFor();
          assert.equal(saves,1);assert.equal(saved.enabled,true);assert.equal(saved.delay_max_seconds,5);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Admin horizontal overflow');
          await page.screenshot({path:path.join(output,`${engine}-admin-${viewport.width}.png`),fullPage:true});
          results.push({engine,role:'admin',...viewport});
        } finally {await context.close();}
      }
    } finally {await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:results.length,errors,output},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
