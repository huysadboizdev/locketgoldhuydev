/* Synthetic layout regression; never writes real auth/settings/orders. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {responseFor}=require('./admin_responsive_check.cjs');
const base=process.env.ADMIN_PREVIEW_URL||'http://localhost:3000',output=fs.mkdtempSync(path.join(os.tmpdir(),'theme-toggle-'));
const user={id:71,username:'fixture',display_name:'Theme fixture',role:'user',email:'theme@example.invalid',is_active:true};
(async()=>{
  const checks=[],errors=[];
  for(const [engine,launcher,widths]of[['chromium',chromium,[320,768,1536]],['webkit',webkit,[390,812]]]) {
    const browser=await launcher.launch({headless:true});
    try{
      const context=await browser.newContext({viewport:{width:1536,height:900}});
      let authenticated=true;
      await context.route('**/*',route=>{
        const url=new URL(route.request().url()),p=url.pathname;
        if(url.origin!==new URL(base).origin)return route.abort();
        if(!p.startsWith('/api/'))return route.continue();
        if(route.request().method()!=='GET'&&p!=='/api/auth/refresh'){errors.push('Unexpected mutation '+p);return route.fulfill({status:405,json:{success:false}});}
        if(p==='/api/site-settings')return route.fulfill({json:{success:true,popup:{enabled:false},login_notice:{enabled:false},maintenance:{enabled:false},maintenance_active:false,
          seasonal:{mode:'auto',active_theme:'christmas',active_until:null,next_transition_at:null,server_now:new Date().toISOString(),events:[],effects:'off',timezone:'Asia/Ho_Chi_Minh'}}});
        if(p==='/api/auth/me'||p==='/api/auth/refresh')return authenticated?route.fulfill({json:{success:true,user,access_token:'synthetic-token',csrf_token:'synthetic-csrf'}}):route.fulfill({status:401,json:{success:false}});
        if(p==='/api/wallet')return route.fulfill({json:{success:true,balance_coin:100}});
        if(p==='/api/plans')return route.fulfill({json:{success:true,plans:[]}});
        if(p==='/api/orders'||p==='/api/spotify/orders')return route.fulfill({json:{success:true,items:[],total:0}});
        if(p==='/api/reviews/me')return route.fulfill({json:{success:true,review:null,has_review:false,is_eligible:false}});
        return route.fulfill({json:responseFor(url)});
      });
      await context.addInitScript(()=>{localStorage.setItem('theme','light');for(const key of ['guest','user:71'])localStorage.setItem('purchase-guide:v1:'+key,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));});
      const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
      for(const route of ['/','/dashboard']) {
        authenticated=route!=='/';
        await page.goto(base+route);const button=page.getByRole('switch');try{await button.waitFor();}catch(error){console.error({url:page.url(),body:(await page.locator('body').innerText()).slice(0,1300),errors});throw error;}
        for(const width of widths) {
          await page.setViewportSize({width,height:900});
          if(route==='/dashboard'&&width<768)await page.getByRole('button',{name:'Thêm',exact:true}).click();
          for(const theme of ['light','dark']) {
            if((await button.getAttribute('aria-checked'))!==String(theme==='dark'))await button.click();
            await page.mouse.move(0,890);await page.waitForTimeout(220);
            const read=()=>button.evaluate(el=>{const b=el.getBoundingClientRect(),s=el.querySelector('svg').getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height,dx:s.x+s.width/2-b.x-b.width/2,dy:s.y+s.height/2-b.y-b.height/2};});
            const before=await read();await button.hover();await page.waitForTimeout(220);const hover=await read();
            checks.push({engine,route,width,theme,before,hover});
            assert(Math.abs(hover.y-before.y)<.6,'Theme toggle moves out of its header row on hover: '+JSON.stringify(checks.at(-1)));
            assert(Math.abs(before.w-before.h)<.6&&before.w>=44&&Math.abs(before.dx)<.6&&Math.abs(before.dy)<.6,'Icon/button is not square/centered: '+JSON.stringify(before));
            await page.screenshot({path:path.join(output,`${engine}-${route==='/'?'home':'dashboard'}-${width}-${theme}.png`)});
          }
          if(route==='/dashboard'&&width<768)await page.getByRole('button',{name:'Đóng menu',exact:true}).click();
        }
      }
      await context.close();
    }finally{await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks:checks.length,errors,output},null,2));assert.equal(errors.length,0);
})().catch(e=>{console.error(e);console.error({output});process.exitCode=1;});
