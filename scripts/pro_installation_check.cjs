/* All API responses are synthetic. No payment, supplier request or download. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {responseFor} = require('./admin_responsive_check.cjs');
const base = process.env.ADMIN_PREVIEW_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'pro-installation-'));
const order = {id:901,user_id:1,plan_name_snapshot:'Pro installation fixture',product_id_snapshot:'pro-fixture',
  duration_days_snapshot:365,price_vnd_snapshot:100000,price_coin_snapshot:100,payment_method:'coin',platform:'ios',
  locket_username:'synthetic_buyer',fulfillment_mode_snapshot:'manual_contact',activation_provider_snapshot:'manual_locket_pro',
  status:'paid',created_at:1796688000,updated_at:1796688000};
(async()=>{
  const results=[], errors=[];
  for (const [engine,launcher,widths] of [['chromium',chromium,[320,1536]],['webkit',webkit,[390,812]]]) {
    const browser=await launcher.launch({headless:true});
    try {
      for(const width of widths) for(const theme of ['light','dark']) {
        let status='paid';
        const context=await browser.newContext({viewport:{width,height:width===812?375:width===320?568:900}});
        await context.addInitScript(theme=>{
          localStorage.setItem('theme',theme);
          for(const scope of ['guest','user:1']) localStorage.setItem(`purchase-guide:v1:${scope}`,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));
        },theme);
        await context.route('**/*',async route=>{
          const req=route.request(),url=new URL(req.url());
          if(url.origin!==new URL(base).origin) return route.abort();
          if(!url.pathname.startsWith('/api/')) return route.continue();
          if(req.method()!=='GET' && url.pathname!=='/api/auth/refresh') {
            errors.push(`Blocked mutation ${req.method()} ${url.pathname}`);
            return route.fulfill({status:405,json:{success:false}});
          }
          const current={...order,status};
          if(url.pathname==='/api/wallet') return route.fulfill({json:{success:true,balance_coin:100000}});
          if(url.pathname==='/api/plans') return route.fulfill({json:{success:true,plans:[]}});
          if(url.pathname==='/api/reviews/me') return route.fulfill({json:{success:true,review:null,has_review:false,is_eligible:false}});
          if(url.pathname==='/api/orders/history') return route.fulfill({json:{success:true,items:[{source:'activation',service:'locket',order:current}],pagination:{total:1,limit:20,offset:0,has_more:false}}});
          if(url.pathname==='/api/orders/901') return route.fulfill({json:{success:true,order:current,queue:null}});
          return route.fulfill({json:responseFor(url)});
        });
        const page=await context.newPage();
        page.on('pageerror',e=>errors.push(`${engine}: ${e.message}`));
        for(status of ['paid','processing','completed','awaiting_payment']) {
          await page.goto(base+'/dashboard?tab=orders');
          try {await page.getByRole('button',{name:'Xem đơn #901',exact:true}).click();}
          catch(error) {await page.screenshot({path:path.join(output,'failure.png')}); console.error({url:page.url(),text:(await page.locator('body').innerText()).slice(0,2400),output,errors});throw error;}
          const modal=page.getByRole('dialog'); await modal.waitFor();
          const guide=modal.getByRole('region',{name:'Hướng dẫn cài đặt Pro'});
          if(status==='awaiting_payment') {assert.equal(await guide.count(),0);continue;}
          await guide.waitFor();
          assert.equal(await guide.getByRole('listitem').count(),4);
          await guide.getByRole('status').getByText(status==='completed' ? 'Admin đã xác nhận gửi link DNS' : 'Admin sẽ gửi cho bạn một link DNS',{exact:true}).waitFor();
          assert(await guide.getByText('Cài đặt → Đã tải hồ sơ → Cài đặt',{exact:true}).isVisible());
          assert(await guide.getByText('Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận',{exact:true}).isVisible());
          assert(await guide.getByText('Xóa Locket → App Store → Tải lại → Đăng nhập tài khoản cũ',{exact:true}).isVisible());
          const layout=await modal.evaluate(el=>{
            const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,scroll:el.scrollWidth,client:el.clientWidth};
          });
          assert(layout.x>=-1 && layout.y>=-1 && layout.right<=width+1 && layout.bottom<=layout.height+1 && layout.scroll<=layout.client+1,JSON.stringify(layout));
          await guide.getByRole('heading',{name:'Xóa app Locket rồi tải lại'}).scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(output,`${engine}-${width}-${theme}-${status}.png`)});
          results.push({engine,width,theme,status,layout});
          await modal.getByRole('button',{name:'Đóng',exact:true}).click();
        }
        await context.close();
      }
    }finally{await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  console.log(JSON.stringify({checks:results.length,errors,output},null,2));
  assert.equal(errors.length,0);
})().catch(e=>{console.error(e);process.exitCode=1;});
