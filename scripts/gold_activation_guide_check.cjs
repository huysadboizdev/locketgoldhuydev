/* All commerce/activation responses are synthetic. No real key, account or purchase. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {responseFor}=require('./admin_responsive_check.cjs');
const base=process.env.ADMIN_PREVIEW_URL||'http://localhost:3000';
const output=fs.mkdtempSync(path.join(os.tmpdir(),'gold-activation-guide-'));
const results=[],failures=[],errors=[],navigations=[];
const quick=process.argv.includes('--quick');
const now=Math.floor(Date.now()/1000);
const customer={id:71,username:'gold-guide-customer',display_name:'Khách kiểm tra',role:'user',email:'guide@example.invalid'};
const product={plan:'lk-30',product:'locket',name:'Locket Gold hướng dẫn',months:0,duration_days:30,price:30000,stock:100,available:true};
const owned={id:201,order_code:'LK-GUIDE-201',plan_code:product.plan,plan_name_snapshot:product.name,product_type:'locket',
  months_snapshot:0,duration_days_snapshot:30,unit_price_vnd:30000,amount_vnd:30000,coin_amount:30,payment_method:'coin',payment_order_id:null,
  status:'completed',created_at:now,updated_at:now,activation_url:'https://untrusted.invalid/never-use',key:'SYNTHETIC +&?#/KEY-201'};
const pending={...owned,id:202,order_code:'LK-GUIDE-PENDING',status:'awaiting_payment',payment_method:'qr',payment_order_id:77,key:'UNDISPATCHED-KEY',
  payment:{payment_id:77,payment_code:'PAY-GUIDE',transfer_code:'GUIDE77',amount_vnd:30000,qr_url:'/logo-locket.png',status:'pending',expires_at:now+3600}};
const fresh={...owned,id:203,order_code:'LK-GUIDE-203',key:'SYNTHETIC-GUIDE-203'};
const metadata=o=>({...o,key:undefined});
function save(){fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,failures,errors,navigations},null,2));}
function fixture(url){
  const p=url.pathname;
  if(['/api/auth/me','/api/auth/refresh'].includes(p))return {success:true,access_token:'synthetic-session',csrf_token:'fixture',user:customer};
  if(p==='/api/wallet')return {success:true,balance_coin:100};
  if(p==='/api/plans')return {success:true,plans:[]};
  if(p==='/api/reviews/me')return {success:true,review:null,has_review:false,is_eligible:false};
  if(p==='/api/netflix/products')return {success:true,data:{products:[product],enabled:true,currency:'VND'}};
  if(p==='/api/netflix/orders')return {success:true,items:[metadata(owned)],total:1,limit:30,offset:0};
  if(p==='/api/orders/history')return {success:true,items:[{source:'key',service:'locket',order:metadata(owned)},{source:'key',service:'locket',order:metadata(pending)}],pagination:{total:2,limit:20,offset:0,has_more:false}};
  if(p==='/api/netflix/orders/201')return {success:true,order:owned};
  if(p==='/api/netflix/orders/202')return {success:true,order:pending};
  if(p==='/api/netflix/orders/203')return {success:true,order:fresh};
  if(p.startsWith('/api/netflix/payments/'))return {success:true,payment:pending.payment,order:pending};
  return responseFor(url);
}
async function measure(page,dialog,engine,viewport,dark,scene){
  const state=await dialog.evaluate(el=>{const r=el.getBoundingClientRect();const x=document.documentElement;
    return {x:r.x,y:r.y,width:r.width,height:r.height,scroll:el.scrollWidth,client:el.clientWidth,doc:x.scrollWidth,viewport:innerWidth,h:innerHeight};});
  const entry={engine,viewport,dark,scene,...state};results.push(entry);
  if(state.x < -1||state.y < -1||state.x+state.width>state.viewport+1||state.y+state.height>state.h+1||state.scroll>state.client+1||state.doc>state.viewport+1)failures.push(entry);
  const close=dialog.getByRole('button',{name:'Đóng hướng dẫn kích hoạt',exact:true});
  const reachable=await close.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
  if(!reachable)failures.push({...entry,reason:'Close control covered'});
  if(viewport.width===320||viewport.width===390||viewport.width===1536)await page.screenshot({path:path.join(output,`${engine}-${viewport.width}-${dark?'dark':'light'}-${scene}.png`),animations:'disabled'});
  save();
}
(async()=>{
  for(const [engine,launcher,sizes]of[['chromium',chromium,[{width:320,height:568},{width:768,height:1024},{width:1536,height:960},{width:812,height:375}]],['webkit',webkit,[{width:390,height:844},{width:812,height:375}]]]){
    if(quick&&engine!=='chromium')continue;
    const browser=await launcher.launch({headless:true});
    try{for(const viewport of sizes)for(const dark of[false,true]){
      if(quick&&(viewport.width!==768||dark))continue;
      const context=await browser.newContext({viewport,reducedMotion:'reduce',hasTouch:true,isMobile:engine==='webkit'});
      await context.addInitScript(theme=>{localStorage.setItem('theme',theme);localStorage.setItem('purchase-guide:v1:user:71',JSON.stringify({version:1,mode:'minimized',snoozedUntil:Date.now()+3600000,completedJourneys:[]}));},dark?'dark':'light');
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==new URL(base).origin){
          if(url.origin==='https://dichvuchat.com'){navigations.push(url.href);return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic destination</title><p>Activation request intercepted; nothing submitted.</p>'});}
          return route.abort();
        }
        if(!url.pathname.startsWith('/api/'))return route.continue();
        if(req.method()==='POST'&&url.pathname==='/api/checkout/review'){
          const draft=req.postDataJSON();return route.fulfill({json:{success:true,review:{review_token:'fixture-review',expires_at:now+3600,server_time:now,
            source:'keyshop',method:draft.method,product:'locket',name:product.name,duration:{value:30,unit:'days'},fulfillment:'key_delivery',
            recipient:{label:'Tài khoản website',value:customer.username},platform:null,contact:{zalo:null,facebook:null},features:[],original_vnd:30000,discount_vnd:0,total_vnd:30000,total_coin:30,coupon_code:null,balance_coin:100,balance_after_coin:70,notices:[]}}});
        }
        if(req.method()==='POST'&&url.pathname==='/api/netflix/orders/coin')return route.fulfill({json:{success:true,order:fresh,remaining_balance:70,idempotent:false}});
        if(req.method()!=='GET'&&url.pathname!=='/api/auth/refresh'){errors.push('Blocked mutation: '+req.method()+' '+url.pathname);return route.fulfill({status:405,json:{success:false}});}
        return route.fulfill({json:fixture(url)});
      });
      const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(engine+': '+e.message));
      try{
        await page.goto(base+'/dashboard?tab=orders');
        await page.getByRole('button',{name:'Xem đơn LK-GUIDE-201',exact:true}).click();
        const parent=page.getByRole('dialog',{name:'Chi tiết đơn LK-GUIDE-201'});
        const help=parent.getByRole('button',{name:'Xem hướng dẫn',exact:true});
        await help.click();
        const guide=page.getByRole('dialog',{name:'Hướng dẫn kích hoạt Locket Gold'});
        for(const [index,label]of[[1,'Nhập key'],[2,'Tài khoản'],[3,'Xác nhận']]){
          await guide.getByRole('tab',{name:new RegExp(index+'.*'+label)}).click();
          await measure(page,guide,engine,viewport,dark,'step-'+index);
        }
        await page.keyboard.press('Escape');await guide.waitFor({state:'hidden'});
        const focused=await help.evaluate(el=>document.activeElement===el);
        if(!focused)failures.push({engine,viewport,dark,reason:'Nested guide did not restore focus to its trigger',active:await page.evaluate(()=>document.activeElement?.textContent)});
        await parent.getByRole('button',{name:'Làm mới chi tiết',exact:true}).focus();
        const keyboardBefore=await page.evaluate(()=>({active:document.activeElement?.textContent?.slice(0,40),dialogs:[...document.querySelectorAll('[role="dialog"]')].map(el=>({label:el.getAttribute('aria-label'),top:el.closest('[data-overlay-top]')?.getAttribute('data-overlay-top')}))}));
        await page.keyboard.press('Shift+Tab');
        if(!await parent.getByText('Mã và cách mở thủ công',{exact:true}).evaluate(el=>document.activeElement===el))failures.push({engine,viewport,dark,reason:'Keyboard focus entered collapsed recovery content',keyboardBefore,active:await page.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.textContent?.slice(0,100)}))});
        await help.click();
        const next=context.waitForEvent('page');await guide.getByRole('button',{name:'Mở trang kích hoạt',exact:true}).click();
        const popup=await next;await popup.waitForLoadState('domcontentloaded');
        assert.equal(new URL(popup.url()).searchParams.get('code'),owned.key);assert.equal(await popup.evaluate(()=>window.opener===null),true);
        await popup.close();await guide.waitFor({state:'hidden'});assert.equal(await parent.count(),1);
        await parent.getByText('Mã và cách mở thủ công',{exact:true}).click();
        await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('fixture denied'))}}));
        await parent.getByRole('button',{name:'Sao chép mã kích hoạt',exact:true}).click();
        await parent.getByRole('alert').waitFor();
        await parent.getByRole('button',{name:'Đóng',exact:true}).click();
        await page.getByRole('button',{name:'Xem đơn LK-GUIDE-PENDING',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'Xem hướng dẫn',exact:true}).count(),0);
        assert.equal(await page.getByText('UNDISPATCHED-KEY',{exact:true}).count(),0);
        // Exercise the actual guide and explicit confirmation using only synthetic purchase responses.
        if(!dark&&viewport.height>500){
          await page.goto(base+'/dashboard?tab=locket');
          await page.getByRole('button',{name:'Mở tinh linh hướng dẫn',exact:true}).click();
          await page.getByRole('button',{name:'Hướng dẫn mua',exact:true}).click();
          await page.getByRole('button',{name:'Nâng cấp Locket Gold',exact:true}).click();
          await page.getByRole('button',{name:'Mua bằng Coin',exact:true}).click();
          await page.getByRole('button',{name:/Xác nhận mua.*30 Coin/}).click();
          await page.locator('[data-guide-target="keyshop.locket-activate"]').waitFor();
          await page.getByRole('button',{name:'Xem hướng dẫn',exact:true}).click();
          await guide.waitFor();await page.getByTestId('purchase-guide-spotlight').waitFor({state:'hidden'});
          await guide.getByRole('button',{name:'Đã xem hướng dẫn',exact:true}).click();
          await page.locator('[data-guide-target="keyshop.locket-activate"]').waitFor();
          const saved=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('locket-activation-guide:')));
          assert.ok(saved.length>0);assert.ok(!JSON.stringify(saved).includes(fresh.key));
        }
      }finally{await context.close();}
    }}finally{await browser.close();}
  }
  save();console.log(JSON.stringify({output,checks:results.length,failures,errors,syntheticNavigations:navigations.length},null,2));if(failures.length||errors.length)process.exitCode=1;
})().catch(e=>{errors.push(e.stack);save();console.error(JSON.stringify({output,error:e.stack}));process.exitCode=1;});
