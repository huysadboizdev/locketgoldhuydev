/* Read-only layout checks: every API request is synthetic; no real account or transaction. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {responseFor} = require('./admin_responsive_check.cjs');
const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'locket-new-responsive-'));
const now = Math.floor(Date.now() / 1000);
const longName = 'responsive_long_customer_name_0123456789';
const pro = {id:9,name:'Locket Gold Pro 4 in 1 · Gói kiểm tra',slug:'responsive-pro',duration_days:365,price_vnd:100000,
  price_coin:100,features:['Quyền lợi do admin nhập','Thông tin kiểm tra trên màn hình nhỏ'],supported_platforms:'ios',service_type:'locket',
  activation_provider:'manual_locket_pro',ios_fulfillment_mode:'manual_contact',android_fulfillment_mode:'disabled',inventory_status:'in_stock',is_active:1};
const manual = {id:101,user_id:2,plan_name_snapshot:pro.name,product_id_snapshot:'fixture',duration_days_snapshot:365,price_vnd_snapshot:100000,
  price_coin_snapshot:100,payment_method:'coin',platform:'ios',locket_username:longName,status:'paid',fulfillment_mode_snapshot:'manual_contact',
  activation_provider_snapshot:'manual_locket_pro',service_type_snapshot:'locket',contact_zalo:'090***4567',created_at:now,updated_at:now};
const qr = {payment_id:77,payment_code:'RESP-QR77',transfer_code:'RESPONSIVEQR77',amount_vnd:30000,qr_url:'/logo-locket.png',status:'pending',expires_at:now+3600};
const keyBase = {id:201,order_code:'NF-RESP-COMPLETE',plan_code:'1m',plan_name_snapshot:'Netflix kiểm tra',months_snapshot:1,unit_price_vnd:30000,
  amount_vnd:30000,coin_amount:30,payment_method:'coin',payment_order_id:null,status:'completed',product_type:'netflix',created_at:now,updated_at:now,
  activation_url:'https://dichvuchat.com/?tab=netflix'};
const pending = {...keyBase,id:202,order_code:'LK-RESP-PENDING',plan_code:'locket-fixture',plan_name_snapshot:'Locket Gold kiểm tra',product_type:'locket',
  status:'awaiting_payment',payment_method:'qr',payment_order_id:77,payment:qr};
const adminKey = {...keyBase,id:203,order_code:'LK-RESP-REFUND',username:longName,email:`${longName}@example.invalid`,user_id:2,
  status:'refund_pending',payment_method:'qr',provider_request_id:'REQUEST-RESPONSIVE-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789',product_type:'locket',
  payment_review:{reason:'multiple_paid_payments',payments:[{id:77,payment_code:'RESP-QR77',amount_vnd:30000,bank_transaction_id:'BANK-RESPONSIVE-ABCDEFGHIJKLMNOPQRSTUVWXYZ',paid_at:now}]}};
const bank = {id:301,source:'payment',user_id:2,customer_username:longName,payment_code:'RESP-TOPUP',transfer_code:'RESPONSIVETOPUP',
  purpose:'wallet_topup',amount_vnd:30000,coin_amount:30,status:'pending',created_at:now};
const txn = {...bank,id:203,source:'key',payment_code:adminKey.order_code,transfer_code:adminKey.order_code,purpose:'plan_purchase',status:'refund_pending',
  key_order:adminKey,payments:[{...bank,id:77,payment_code:qr.payment_code,transfer_code:qr.transfer_code,purpose:'plan_purchase',status:'expired'}]};
const products = [{plan:'1m',product:'netflix',name:'Netflix kiểm tra',months:1,price:30000,stock:12,available:true},
  {plan:'locket-fixture',product:'locket',name:'Locket Gold kiểm tra',months:1,duration_days:30,price:30000,stock:12,available:true}];
const envelope = (items) => ({success:true,items,total:items.length,pagination:{total:items.length,limit:10,page:1,pages:1,offset:0,has_more:false}});
function fixtures(url) {
  const p = url.pathname;
  if (process.env.SEASONAL_TEST_THEME && ['/api/site-settings','/api/site/settings'].includes(p)) return {
    ...responseFor(url),seasonal:{mode:'auto',manual_theme:'christmas',override_until:null,effects:'subtle',events:[],
      active_theme:process.env.SEASONAL_TEST_THEME,active_until:null,next_transition_at:null,server_now:new Date().toISOString(),
      timezone:'Asia/Ho_Chi_Minh',upcoming:null}};
  if (p==='/api/plans') return {success:true,plans:[pro]};
  if (p==='/api/wallet') return {success:true,balance_coin:100000};
  if (p==='/api/orders') return envelope([manual]);
  if (p==='/api/spotify/orders') return envelope([]);
  if (p==='/api/orders/101') return {success:true,order:manual,queue:null};
  if (p==='/api/orders/history') return {success:true,items:[{source:'activation',service:'locket',order:manual},
    {source:'key',service:'netflix',order:keyBase},{source:'key',service:'locket',order:pending}],pagination:{total:3,limit:20,offset:0,has_more:false}};
  if (p==='/api/platform-config') return {success:true,dns:{},supported_platforms:['ios','android'],apk_available:false,bank_configured:true};
  if (p==='/api/reviews/me') return {success:true,review:null,has_review:false,is_eligible:false};
  if (p==='/api/netflix/products') return {success:true,data:{products,currency:'VND',enabled:true}};
  if (p==='/api/netflix/orders') return {success:true,items:url.searchParams.get('product_type')==='netflix'?[keyBase]:[pending],total:1,limit:30,offset:0};
  if (p==='/api/netflix/orders/201') return {success:true,order:{...keyBase,key:'MOCK-KEY-ONLY-FOR-RESPONSIVE-TEST-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'}};
  if (p==='/api/netflix/orders/202') return {success:true,order:pending};
  if (p.startsWith('/api/netflix/payments/')) return {success:true,payment:{status:'pending'},order:pending};
  if (p==='/api/admin/transactions') return envelope([bank,txn]);
  if (p.startsWith('/api/admin/transactions/key/')) return {success:true,transaction:txn};
  if (p==='/api/admin/plans') return {success:true,plans:[pro]};
  return responseFor(url);
}
async function dimensions(page, scene, width, engine, results, failures) {
  const result = await page.evaluate(() => {
    const main = document.querySelector('main');
    const box = main?.getBoundingClientRect();
    const overflow = box ? [...main.querySelectorAll('*')].filter((el) => {
      const rect=el.getBoundingClientRect();
      if (!rect.width || rect.right <= box.right+1) return false;
      for(let ancestor=el.parentElement;ancestor && ancestor!==main;ancestor=ancestor.parentElement) {
        if(['auto','scroll','hidden'].includes(getComputedStyle(ancestor).overflowX)) return false;
      }
      return true;
    }).slice(0,4).map(el=>({tag:el.tagName,text:el.textContent.slice(0,60)})) : [];
    const dialogs=[...document.querySelectorAll('[role="dialog"]')].map(el=>{
      const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,scroll:el.scrollWidth,client:el.clientWidth};
    });
    return {viewport:innerWidth,height:innerHeight,document:document.documentElement.scrollWidth,
      main:main?{width:main.clientWidth,scroll:main.scrollWidth}:null,overflow,dialogs};
  });
  const check={engine,scene,width,...result}; results.push(check);
  if(Math.abs(result.viewport-width)>1 || result.document>width+1 || result.main?.scroll>result.main?.width+1 || result.overflow.length
    || result.dialogs.some(d=>d.x < -1 || d.y < -1 || d.x+d.width>width+1 || d.y+d.height>result.height+1 || d.scroll>d.client+1)) failures.push(check);
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,failures},null,2));
  if([320,375,768,1536].includes(width)) await page.screenshot({path:path.join(output,`${engine}-${scene}-${width}.png`)});
}
(async()=>{
  const results=[],failures=[],errors=[];
  for(const [engine,launcher,widths] of [['chromium',chromium,[320,375,768,812,1024,1280,1536]],['webkit',webkit,[375,812]]]) {
    const browser=await launcher.launch({headless:true});
    try {
      const context=await browser.newContext({viewport:{width:375,height:900},hasTouch:true,isMobile:engine==='webkit',deviceScaleFactor:1});
      await context.route('**/*', async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==new URL(base).origin) return route.abort();
        if(!url.pathname.startsWith('/api/')) return route.continue();
        if(request.method()!=='GET' && url.pathname!=='/api/auth/refresh') {
          errors.push(`Blocked mutation: ${request.method()} ${url.pathname}`);
          return route.fulfill({status:405,json:{success:false}});
        }
        return route.fulfill({json:fixtures(url)});
      });
      await context.addInitScript(()=>{
        localStorage.setItem('theme','light');
        for (const scope of ['guest','user:1','user:2']) localStorage.setItem(`purchase-guide:v1:${scope}`,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));
      });
      const page=await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror',error=>errors.push(`${engine}: ${error.message}`));
      for(const width of widths) {
        await page.setViewportSize({width,height:width===320?568:width===375?812:width===812?375:900});
        for(const [scene,route,ready] of [
          ['admin-transactions','/admin?tab=payments',()=>page.getByText('LK-RESP-REFUND',{exact:true})],
          ['admin-catalog','/admin?tab=netflix',()=>page.getByRole('heading',{name:'Cửa hàng key Netflix & Locket'})],
          ['admin-plans','/admin?tab=plans',()=>page.getByRole('button',{name:'Thêm Gói Mới',exact:true})],
          ['catalog','/dashboard?tab=wizard',()=>page.getByRole('heading',{name:'Locket Gold kiểm tra',exact:true})],
          ['orders','/dashboard?tab=orders',()=>page.getByRole('button',{name:'Xem đơn LK-RESP-PENDING'})],
          ['netflix','/dashboard?tab=netflix',()=>page.getByRole('heading',{name:'Netflix kiểm tra',exact:true})],
          ['locket','/dashboard?tab=locket',()=>page.getByRole('heading',{name:'Locket Gold kiểm tra',exact:true})]]) {
          await page.goto(base+route);
          await ready().waitFor();
          await page.evaluate(()=>document.fonts.ready);
          await dimensions(page,scene,width,engine,results,failures);
          if(scene==='admin-transactions') {
            await page.getByRole('button',{name:'Xem đơn LK-RESP-REFUND'}).click();
            await page.getByRole('dialog').waitFor();
            await dimensions(page,'admin-detail',width,engine,results,failures);
          }
          if(scene==='admin-plans') {
            await page.getByRole('button',{name:'Thêm Gói Mới',exact:true}).click();
            await page.getByRole('dialog').waitFor();
            await page.getByLabel('Dịch vụ',{exact:true}).selectOption('manual_locket_pro');
            await dimensions(page,'admin-pro-form',width,engine,results,failures);
          }
          if(scene==='orders') {
            for(const [code,label] of [['NF-RESP-COMPLETE','key-detail'],['LK-RESP-PENDING','qr-detail'],['#101','manual-detail']]) {
              await page.getByRole('button',{name:`Xem đơn ${code}`,exact:true}).click();
              const modal=page.getByRole('dialog');await modal.waitFor();
              if(label==='key-detail') await modal.getByRole('button',{name:'Sao chép và mở Netflix'}).waitFor();
              if(label==='qr-detail') await modal.getByRole('heading',{name:'Thanh toán VietQR'}).waitFor();
              await dimensions(page,label,width,engine,results,failures);
              await modal.getByRole('button',{name:'Đóng',exact:true}).click(); await modal.waitFor({state:'hidden'});
            }
          }
        }
      }
      console.log(`${engine}: viewport checks complete`);
    } finally {await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,failures,errors},null,2));
  console.log(JSON.stringify({checks:results.length,failures,errors,artifacts:output},null,2));
  if(failures.length||errors.length) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
