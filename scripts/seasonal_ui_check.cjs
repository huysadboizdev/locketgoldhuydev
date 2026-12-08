/* Synthetic browser QA. No requests reach a real account, bank or provider API. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { responseFor } = require('./admin_responsive_check.cjs');
const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-seasonal-'));
const motion = process.argv.includes('--motion');
const ids = ['national_day','mid_autumn','vietnam_women','women_day','christmas','halloween','tet'];
const names = ['Quốc Khánh','Trung Thu','Ngày Phụ nữ Việt Nam','Quốc tế Phụ nữ','Giáng Sinh','Halloween','Tết Nguyên Đán'];
const events = ids.map((id,i)=>({id,enabled:true,days_before:10,days_after:1,priority:90-i,greeting:'Lời chúc mùa lễ hội · Khoảnh khắc gần nhau',anchor_at:'2026-12-25T00:00:00+07:00',start_at:'2026-12-15T00:00:00+07:00',end_at:'2026-12-27T00:00:00+07:00'}));
const settings = id => ({mode:'auto',manual_theme:'christmas',override_until:null,effects:'subtle',events,active_theme:id,active_until:'2026-12-27T00:00:00+07:00',next_transition_at:'2026-12-27T00:00:00+07:00',server_now:'2026-12-08T00:00:00+07:00',timezone:'Asia/Ho_Chi_Minh',upcoming:{id:'tet',start_at:'2027-01-23T00:00:00+07:00',end_at:'2027-02-13T00:00:00+07:00'}});
const results=[], failures=[], errors=[], assets=new Set();
function save() { fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,failures,errors,assets:[...assets]},null,2)); }
async function measure(page, scene, engine, width, dark, id) {
  await page.evaluate(()=>document.fonts.ready);
  if(motion) await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
    missing:[...document.querySelectorAll('img[src*="/seasonal/"]')].filter(x=>x.complete && !x.naturalWidth).map(x=>x.src),
    theme:document.querySelector('.seasonal-root')?.dataset.season || null,
    previewDark:document.querySelector('.seasonal-preview') ? getComputedStyle(document.querySelector('.seasonal-preview')).getPropertyValue('--season-page').trim() : null,
    primary:document.querySelector('.gold-primary') ? getComputedStyle(document.querySelector('.gold-primary')).backgroundColor : null,
    accent:document.querySelector('[data-season]') ? getComputedStyle(document.querySelector('[data-season]')).getPropertyValue('--season-accent').trim() : null,
    particles:[...document.querySelectorAll('.seasonal-particle')].filter(el=>{const r=el.getBoundingClientRect();return getComputedStyle(el).display!=='none' && +getComputedStyle(el).opacity>.03 && r.bottom>0 && r.top<innerHeight;}).length,
    animations:document.getAnimations().filter(a=>a.effect?.target?.classList?.contains('seasonal-particle') && a.playState==='running').length,
    controls:[...document.querySelectorAll('.gold-nav .gold-primary,.gold-nav .seasonal-icon-button,.gold-nav .seasonal-quiet-button,.seasonal-motion-toggle')].filter(el=>el.getBoundingClientRect().width>0).map(el=>({height:el.getBoundingClientRect().height,text:el.getAttribute('aria-label')||el.textContent.trim()})),
    pairs:[...document.querySelectorAll('.seasonal-cta-row')].map(row=>[...row.children].map(el=>({height:el.getBoundingClientRect().height,radius:getComputedStyle(el).borderRadius})))
  }));
  const item={scene,engine,width,dark,id,...metrics}; results.push(item);
  const lightPages={national_day:'#fff9ec',mid_autumn:'#faf6eb',vietnam_women:'#fff6f2',women_day:'#fcf7ff',christmas:'#fff8ed',halloween:'#fbf5ef',tet:'#fff6e5'};
  if(metrics.scroll>width+1 || metrics.missing.length || (scene==='home' && metrics.theme!==id) || (scene==='admin' && metrics.theme)
    || (scene==='admin' && !dark && metrics.previewDark!==lightPages[id])
    || (scene==='home' && (metrics.controls.some(c=>c.height<44) || metrics.pairs.some(pair=>pair.length===2 && (Math.abs(pair[0].height-pair[1].height)>1 || pair[0].radius!==pair[1].radius))))
    || (motion && scene==='home' && (!metrics.particles || !metrics.animations))) failures.push(item);
  if(scene==='home' || (scene==='admin' && ['christmas','tet'].includes(id))) {
    await page.screenshot({path:path.join(output,`${engine}-${scene}-${id}-${dark?'dark':'light'}-${width}.png`),animations:motion?'allow':'disabled'});
  }
  save();
}
(async()=>{
  for(const [engine,launcher,widths] of [['chromium',chromium,[320,768,1440]],['webkit',webkit,[390]]]) {
    const browser=await launcher.launch({headless:true});
    try {
      let current='christmas', role='guest';
      const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:motion?'no-preference':'reduce'});
      await context.addInitScript(()=>{
        for(const scope of ['guest','user:1']) localStorage.setItem(`purchase-guide:v1:${scope}`,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));
      });
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==new URL(base).origin) return route.abort();
        if(url.pathname.startsWith('/seasonal/')) assets.add(url.pathname);
        if(!url.pathname.startsWith('/api/')) return route.continue();
        if(req.method()!=='GET' && url.pathname!=='/api/auth/refresh') { errors.push(`Blocked ${req.method()} ${url.pathname}`);return route.fulfill({status:405,json:{success:false}}); }
        if(url.pathname==='/api/auth/me' || url.pathname==='/api/auth/refresh') {
          if(role==='guest') return route.fulfill({status:401,json:{success:false}});
          const data=responseFor(url);if(role==='user') data.user={...data.user,role:'user'};
          return route.fulfill({json:data});
        }
        if(['/api/site-settings','/api/site/settings'].includes(url.pathname)) return route.fulfill({json:{...responseFor(url),seasonal:settings(current)}});
        if(url.pathname==='/api/admin/seasonal') return route.fulfill({json:{success:true,seasonal:settings(current)}});
        if(url.pathname==='/api/wallet/balance') return route.fulfill({json:{success:true,balance_coin:1000}});
        if(url.pathname==='/api/plans') return route.fulfill({json:{success:true,plans:[]}});
        if(url.pathname==='/api/orders/history') return route.fulfill({json:{success:true,items:[],pagination:{total:0,limit:20,offset:0,has_more:false}}});
        if(url.pathname==='/api/netflix/products') return route.fulfill({json:{success:true,data:{products:[],enabled:true,currency:'VND'}}});
        if(url.pathname==='/api/netflix/orders') return route.fulfill({json:{success:true,items:[],total:0,limit:30,offset:0}});
        return route.fulfill({json:responseFor(url)});
      });
      const page=await context.newPage();page.setDefaultTimeout(12000);
      page.on('pageerror',e=>{errors.push(`${engine}: ${e.message}`);save();});
      for(const width of widths) for(const dark of [false,true]) {
        await page.setViewportSize({width,height:width===320?740:1000});
        for(const id of ids) {
          current=id;role='guest';
          await page.goto(base+'/',{waitUntil:'domcontentloaded'});
          const close=page.getByRole('button',{name:'Đóng tinh linh',exact:true});
          if(await close.isVisible()) await close.click();
          await page.evaluate(value=>{localStorage.setItem('theme',value);document.documentElement.classList.remove('dark','light');document.documentElement.classList.add(value);},dark?'dark':'light');
          await page.locator('.seasonal-hero-art').waitFor();
          await page.locator('.seasonal-hero-art').evaluate(img=>img.decode());
          await measure(page,'home',engine,width,dark,id);
        }
      }
      if(motion) {
        const stop=page.getByRole('button',{name:'Tắt hiệu ứng lễ hội'});
        await stop.click();
        if(await page.locator('[data-seasonal-effects]').count()) throw new Error('Visitor stop did not remove motion');
        await page.getByRole('button',{name:'Bật hiệu ứng lễ hội'}).click();
        await page.locator('[data-seasonal-effects]').waitFor();
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.getByRole('button',{name:'Hiệu ứng đã giảm theo thiết bị'}).waitFor();
        if(await page.locator('[data-seasonal-effects]').count()) throw new Error('Reduced motion retained ambient particles');
        await page.emulateMedia({reducedMotion:'no-preference'});
      }
      role='admin';current='christmas';
      for(const width of [320,1440]) {
        await page.setViewportSize({width,height:900});
        await page.goto(base+'/admin?tab=system',{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Giao Diện Dịp Lễ'}).click();
        await page.getByRole('heading',{name:'Dịp lễ & lịch tự động'}).waitFor();
        for(let index=0;index<ids.length;index++) {
          await page.getByRole('button',{name:`Xem trước ${names[index]}`,exact:true}).click();
          for(const dark of [false,true]) {
            await page.evaluate(()=>{document.documentElement.classList.remove('light');document.documentElement.classList.add('dark');});
            await page.getByRole('button',{name:dark?'Tối':'Sáng',exact:true}).click();
            await page.locator('.seasonal-preview').scrollIntoViewIfNeeded();
            await page.locator('.seasonal-preview-hero > img').evaluate(img=>img.decode());
            await measure(page,'admin',engine,width,dark,ids[index]);
          }
        }
      }
    } finally {await browser.close();}
  }
  save();console.log(JSON.stringify({output,checks:results.length,failures,errors,assets:[...assets]},null,2));
  if(failures.length||errors.length) process.exitCode=1;
})().catch(e=>{errors.push(e.stack);save();console.error(JSON.stringify({output,error:e.stack}));process.exitCode=1;});
