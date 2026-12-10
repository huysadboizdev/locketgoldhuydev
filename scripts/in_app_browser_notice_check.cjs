/* UA fixtures and intercepted APIs: no logins, orders or provider requests. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BROWSER_NOTICE_PREVIEW_URL || 'http://127.0.0.1:4173';
const output = fs.mkdtempSync(path.join(process.env.BROWSER_NOTICE_ARTIFACT_ROOT || process.env.TEMP, 'browser-notice-'));
const title = 'Hãy mở bằng Safari hoặc Chrome';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36';
const agents = [
  {app:'Zalo',platform:'ios',userAgent:iphone+' Zalo/24.12.01'},
  {app:'Messenger',platform:'ios',userAgent:iphone+' [FBAN/MessengerForiOS;FBAV/490.0.0;]'},
  {app:'Zalo',platform:'android',userAgent:android+' Zalo android/24.12.01'},
  {app:'Messenger',platform:'android',userAgent:android+' [FBAN/Orca-Android;FBAV/490.0.0;]'},
];
const sizes = [{width:320,height:568},{width:390,height:844},{width:812,height:375}];

function apiResponse(p) {
  if (p==='/api/auth/csrf') return {success:true,csrf_token:'browser-notice-fixture'};
  if (p==='/api/auth/refresh') return {success:false,error:'missing_refresh_token'};
  if (p==='/api/site-settings') return {success:true,maintenance_active:false,maintenance:{enabled:false},popup:{enabled:false},login_notice:{enabled:false},seasonal:{mode:'off'}};
  if (p==='/api/activity-notifications') return {success:true,config:{enabled:false,revision:1,audience:'all',show_auth_pages:false,first_delay_min_seconds:8,first_delay_max_seconds:15,display_seconds:6,delay_min_seconds:20,delay_max_seconds:45,repeat_window_seconds:600,history_days:null,service_types:['locket','pro','netflix']},items:[]};
  if (p==='/api/reviews') return {success:true,reviews:[],stats:{total:0,average:0,distribution:{}},pagination:{total:0,has_more:false}};
  if (p==='/api/queue/global-status') return {success:true,total_queue:0,status:'idle',estimated_time:0};
  return {success:true,items:[],creators:[],plans:[],pagination:{total:0,has_more:false}};
}

(async()=>{
  const results=[],errors=[];
  for (const engine of ['chromium','webkit']) {
    const browser=await playwright[engine].launch({headless:true});
    try {
      for (const agent of agents) for (const theme of ['light','dark']) for (const viewport of sizes) {
        const context=await browser.newContext({viewport,userAgent:agent.userAgent,hasTouch:true,reducedMotion:'reduce'});
        let settingsRequests=0;
        try {
          await context.addInitScript(({theme})=>{
            localStorage.setItem('theme',theme);
            localStorage.setItem('purchase-guide:v1:guest',JSON.stringify({version:1,snoozedUntil:Date.now()+7_000_000,mode:'minimized',completedJourneys:[]}));
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{
              if (theme==='dark') throw new Error('Clipboard denied for fixture');
              window.__browserNoticeCopied=value;
            }}});
          },{theme});
          await context.route('**/*',async route=>{
            const req=route.request(),url=new URL(req.url());
            if (url.origin!==new URL(base).origin) return route.abort();
            if (!url.pathname.startsWith('/api/')) return route.continue();
            if (url.pathname==='/api/site-settings') settingsRequests++;
            if (req.method()!=='GET' && url.pathname!=='/api/auth/refresh') {
              errors.push(`Unexpected mutation ${req.method()} ${url.pathname}`);
              return route.fulfill({status:405,json:{success:false}});
            }
            return route.fulfill({status:url.pathname==='/api/auth/refresh'?401:200,json:apiResponse(url.pathname)});
          });
          const page=await context.newPage();
          page.on('pageerror',error=>errors.push(error.message));
          await page.goto(base+'/?service=locket#huong-dan');
          const dialog=page.getByRole('dialog',{name:title});
          await dialog.waitFor({state:'visible'});
          assert.equal(settingsRequests,0,'Notice must not wait for site settings or mount other popup flows');
          assert.equal(await page.getByRole('dialog').count(),1);
          assert.ok((await dialog.innerText()).includes('trong '+agent.app));
          assert.ok((await dialog.getByRole('list').innerText()).includes('Mở '+(agent.platform==='ios'?'Safari':'Chrome')));
          const box=await dialog.boundingBox();
          assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=viewport.width+1 && box.y+box.height<=viewport.height+1,'Dialog outside viewport');
          const heading=await dialog.getByRole('heading',{name:title}).boundingBox();
          assert.ok(heading && heading.y>=box.y && heading.y+heading.height<=box.y+box.height,'Initial focus must keep the notice title in view');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Horizontal overflow');
          if (viewport.width===320 && agent.app==='Zalo') await page.screenshot({path:path.join(output,`${engine}-${agent.platform}-${theme}-initial.png`)});
          await dialog.getByRole('button',{name:'Sao chép liên kết',exact:true}).click();
          if (theme==='light') {
            await dialog.getByRole('status').waitFor();
            assert.equal(await page.evaluate(()=>window.__browserNoticeCopied),page.url());
          } else {
            await dialog.getByRole('alert').waitFor();
          }
          const link=dialog.getByLabel('Liên kết website');
          assert.equal(await link.inputValue(),page.url());
          await link.focus();
          assert.equal(await link.evaluate(el=>el.selectionEnd-el.selectionStart),(await link.inputValue()).length);
          if (viewport.width===320 && agent.app==='Zalo') await page.screenshot({path:path.join(output,`${engine}-${agent.platform}-${theme}.png`)});
          // Wait for the newly mounted feed before reloading. Otherwise WebKit
          // can report a cancelled intercepted request as an access-control error.
          const activityResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/activity-notifications');
          await dialog.getByRole('button',{name:'Đã hiểu',exact:true}).click();
          await dialog.waitFor({state:'hidden'});
          await page.getByRole('main').waitFor({state:'visible'});
          assert.equal(await (await activityResponse).finished(),null);
          await page.reload();
          await page.getByRole('dialog',{name:title}).waitFor({state:'visible'});
          results.push({engine,...agent,theme,...viewport});
        } finally {await context.close();}
      }
      for (const userAgent of [iphone+' Version/18.0 Safari/604.1',android,'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36']) {
        const context=await browser.newContext({userAgent});
        try {
          await context.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if (url.origin!==new URL(base).origin) return route.abort();
            if (!url.pathname.startsWith('/api/')) return route.continue();
            return route.fulfill({status:url.pathname==='/api/auth/refresh'?401:200,json:apiResponse(url.pathname)});
          });
          const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
          const activityResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/activity-notifications');
          await page.goto(base);
          await page.getByRole('main').waitFor({state:'visible'});
          assert.equal(await (await activityResponse).finished(),null);
          assert.equal(await page.getByRole('dialog',{name:title}).count(),0,'Ordinary browser must not show the notice');
          results.push({engine,userAgent,ordinary:true});
        } finally {await context.close();}
      }
    } finally {await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:results.length,errors,output},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
