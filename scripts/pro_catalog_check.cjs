/* All API responses are synthetic; does not edit live plans or purchase. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {responseFor}=require('./admin_responsive_check.cjs');
const base=process.env.ADMIN_PREVIEW_URL||'http://localhost:3000',output=fs.mkdtempSync(path.join(os.tmpdir(),'pro-catalog-'));
const stress=process.argv.includes('--stress');
const responsive=process.argv.includes('--responsive');
const allPopular=process.argv.includes('--all-popular');
const viewportHeights={320:568,360:800,375:812,390:844,412:915,430:932,568:320,600:960,768:1024,812:375,820:1180,844:390,1024:768,1180:820,1280:720,1366:768,1440:900,1536:960,1904:926};
const features=['Quay video 30 giây có mic','Up ảnh, video từ bộ sưu tập','Khung widget tự chọn','Photobooth miễn phí','Filter AI 9999 lượt/ngày','Quà tặng kèm theo','Tặng Spotify Premium','Tặng YouTube Premium','Tặng SoundCloud Go+','Tặng Wink VIP','Tặng Meitu VIP'];
const plans=[['Dùng Thử',1,5000],['1 Năm',365,100000],['Gói dài hạn',4000,160000]].map(([name,days,price],index)=>({id:9+index,name:'Locket Gold Pro 6 in 1 '+name,slug:'pro-fixture-'+index,duration_days:days,price_vnd:price,price_coin:price/1000,service_type:'locket',activation_provider:'manual_locket_pro',supported_platforms:'ios',ios_fulfillment_mode:'manual_contact',android_fulfillment_mode:'disabled',inventory_status:'in_stock',is_active:true,is_popular:allPopular||index===1,features}));
const ordinaryPlan={...plans[0],id:20,name:'Ordinary manual Gold fixture',activation_provider:'legacy',is_popular:false};
const ordinaryKey={plan:'gold-fixture',product:'locket',name:'Ordinary Gold API fixture',months:1,price:15000,stock:10,available:true};
if(stress){plans[1].name+=' — Gói quyền lợi mở rộng dành cho khách có nhu cầu sử dụng nhiều ứng dụng';plans[1].short_description='Mô tả dài do admin nhập để khách kiểm tra đầy đủ thông tin trước khi thanh toán. '.repeat(6);features.push('Ghi chú riêng '+ 'NoiDungRatDaiKhongCoKhoangTrang'.repeat(8));}
(async()=>{
  const checks=[],errors=[];
  const matrix=responsive?[
    ['chromium-touch',chromium,[320,360,412,600,768,1024,844],{isMobile:true,hasTouch:true,deviceScaleFactor:2}],
    ['webkit-touch',webkit,[375,390,430,568,820,1180],{isMobile:true,hasTouch:true,deviceScaleFactor:2}],
    ['chromium',chromium,[1280,1366,1536,1904],{}],
    ['webkit',webkit,[1024,1440],{}],
  ]:[['chromium',chromium,[320,768,1536,1904,812],{}],['webkit',webkit,[390,1536,812],{}]];
  for(const [engine,launcher,widths,deviceOptions]of matrix) {
    const browser=await launcher.launch({headless:true});
    try {
      const context=await browser.newContext({viewport:{width:1536,height:960},reducedMotion:'reduce',...deviceOptions});
      await context.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url()),p=url.pathname;
        if(url.origin!==new URL(base).origin)return route.abort();
        if(!p.startsWith('/api/'))return route.continue();
        if(req.method()!=='GET'&&p!=='/api/auth/refresh'){errors.push('Blocked mutation '+p);return route.fulfill({status:405,json:{success:false}});}
        if(p==='/api/site-settings')return route.fulfill({json:{success:true,popup:{enabled:false},login_notice:{enabled:false},maintenance:{enabled:false},maintenance_active:false,
          seasonal:{mode:'auto',active_theme:'christmas',events:[],effects:'off',server_now:new Date().toISOString()}}});
        if(p==='/api/plans')return route.fulfill({json:{success:true,plans:[...plans,ordinaryPlan]}});
        if(p==='/api/wallet')return route.fulfill({json:{success:true,balance_coin:1000}});
        if(p==='/api/orders'||p==='/api/spotify/orders')return route.fulfill({json:{success:true,items:[],total:0}});
        if(p==='/api/netflix/products')return route.fulfill({json:{success:true,data:{enabled:true,currency:'VND',products:[ordinaryKey]}}});
        if(p==='/api/reviews/me')return route.fulfill({json:{success:true,review:null,has_review:false,is_eligible:false}});
        return route.fulfill({json:responseFor(url)});
      });
      await context.addInitScript(()=>{localStorage.setItem('theme','light');for(const scope of ['guest','user:1'])localStorage.setItem('purchase-guide:v1:'+scope,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));});
      const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base+'/dashboard?tab=wizard');const cards=page.locator('.pro-plan-card');await cards.first().waitFor();
      const assertProOnly=async()=>{
        await cards.first().waitFor();assert.equal(await cards.count(),3);
        assert.equal(await page.getByText(ordinaryPlan.name,{exact:true}).count(),0);
        assert.equal(await page.getByRole('heading',{name:ordinaryKey.name,exact:true}).count(),0);
        assert.equal(await page.getByRole('button',{name:'Tất cả',exact:true}).count(),0);
        assert.equal(await page.locator('[aria-label="Lọc dịch vụ"]').count(),0);
      };
      await assertProOnly();
      for(const width of [1536,390]){
        await page.setViewportSize({width,height:960});
        await page.getByRole('button',{name:'Locket Gold',exact:true}).click();
        await page.getByRole('heading',{name:ordinaryKey.name,exact:true}).waitFor();
        assert.equal(await cards.count(),0);
        await page.getByRole('button',{name:/Locket Gold Pro 6 in 1/}).click();
        await assertProOnly();assert(new URL(page.url()).searchParams.get('service')==='pro');
      }
      if(stress)await page.addStyleTag({content:':root{font-size:200%!important}'});
      assert.equal(await cards.count(),3);assert.equal(await page.getByRole('img',{name:'Spotify',exact:true,includeHidden:true}).count(),3);
      assert.equal(await page.getByText('Phổ biến nhất',{exact:true}).count(),allPopular?3:1);
      for(const width of widths) {
        await page.setViewportSize({width,height:viewportHeights[width]||960});
        for(const theme of ['light','dark']) {
          if(width<768)await page.getByRole('button',{name:'Thêm',exact:true}).click();
          const toggle=page.getByRole('switch');if((await toggle.getAttribute('aria-checked'))!==String(theme==='dark'))await toggle.click();
          if(width<768)await page.getByRole('button',{name:'Đóng menu',exact:true}).click();
          await page.evaluate(()=>window.scrollTo(0,0));
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          if(width>=1200&&!stress){const rows=await cards.evaluateAll(elements=>elements.map(el=>({top:el.getBoundingClientRect().top,price:el.querySelector('.pro-plan-price').getBoundingClientRect().top})));for(const card of rows)assert(rows.filter(other=>Math.abs(other.top-card.top)<1).every(other=>Math.abs(other.price-card.price)<1),'Featured badge must not shift price rows');}
          const layout=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth,minCard:parseFloat(getComputedStyle(document.documentElement).fontSize)*18.75,cards:[...document.querySelectorAll('.pro-plan-card')].map(el=>{
            const r=el.getBoundingClientRect();return {x:r.x,right:r.right,bottom:r.bottom,height:r.height,width:r.width,parent:el.parentElement.clientWidth,scroll:el.scrollWidth,client:el.clientWidth};})}));
          assert(layout.document<=width+1&&layout.cards.every(card=>card.x>=-1&&card.right<=width+1&&card.scroll<=card.client+1),JSON.stringify(layout));
          assert(layout.cards.every(card=>card.width>=Math.min(layout.minCard,card.parent)-1),'Cards must remain readable inside the sidebar layout: '+JSON.stringify(layout));
          const icons=await cards.locator('.pro-app-icon').evaluateAll(elements=>elements.map(el=>{
            const box=el.getBoundingClientRect(),svg=el.querySelector('svg').getBoundingClientRect();
            return{box:{x:box.x,y:box.y,width:box.width,height:box.height},svg:{x:svg.x,y:svg.y,width:svg.width,height:svg.height}};
          }));
          assert(icons.every(({box,svg})=>Math.abs(svg.width-box.width)<.5&&Math.abs(svg.height-box.height)<.5&&Math.abs(svg.x-box.x)<.5&&Math.abs(svg.y-box.y)<.5),'App SVG must fit its square icon frame: '+JSON.stringify(icons));
          if(width>=1500&&!stress)assert(layout.cards.every(card=>card.bottom<=page.viewportSize().height-12),'All standard Pro plans should fit the desktop view: '+JSON.stringify(layout));
          const helper=await page.getByRole('button',{name:'Mở tinh linh hướng dẫn',exact:true}).boundingBox();assert(helper&&helper.width<=64&&helper.height<=64,'Helper must stay compact on Pro catalog');
          checks.push({engine,width,theme,scene:'catalog',layout});if(!responsive||theme==='light')await page.screenshot({path:path.join(output,`${engine}-${width}-${theme}-cards.png`),fullPage:!responsive||!stress,scale:'css'});
          if(deviceOptions.hasTouch){
            try{await cards.nth(1).locator('.pro-plan-cta').tap();}catch(error){
              console.error(await page.evaluate(()=>({viewport:{innerWidth,innerHeight,visualHeight:visualViewport?.height,visualOffset:visualViewport?.offsetTop},elements:[document.querySelector('header'),document.querySelector('nav[aria-label="Thanh điều hướng di động"]'),document.querySelectorAll('.pro-plan-cta')[1]].map(el=>{const r=el.getBoundingClientRect();return{tag:el.tagName,top:r.top,bottom:r.bottom,height:r.height};})})));
              await page.screenshot({path:path.join(output,'touch-failure.png'),scale:'css'});throw error;
            }
          }else await cards.nth(1).locator('.pro-plan-cta').press('Enter');
          const modal=page.getByRole('dialog');await modal.waitFor();
          const dismiss=await modal.getByRole('button',{name:'Đóng cửa sổ chi tiết gói',exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:innerHeight,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});
          assert(dismiss.top>=0&&dismiss.bottom<=dismiss.height+1&&dismiss.hit,'Close action must remain visible with long content: '+JSON.stringify(dismiss));
          if(stress){const body=await modal.locator('.plan-details-body').evaluate(el=>({height:el.clientHeight,scroll:el.scrollHeight}));assert(body.height>=64&&body.scroll>body.height,'Long content needs a usable scrolling region: '+JSON.stringify(body));}
          for(const name of ['Spotify','YouTube','SoundCloud','Wink','Meitu'])assert.equal(await modal.getByRole('img',{name,exact:true}).count(),1);
          await modal.getByRole('button',{name:/chọn gói này/i}).scrollIntoViewIfNeeded();
          const action=await modal.getByRole('button',{name:/chọn gói này/i}).evaluate(el=>{const r=el.getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:innerHeight,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});
          assert(action.top>=0&&action.bottom<=action.height+1&&action.hit,'Purchase action must remain reachable: '+JSON.stringify(action));
          assert(action.bottom-action.top>=44,'Choose action needs a 44px touch target');
          assert(dismiss.bottom-dismiss.top>=44,'Close action needs a 44px touch target');
          const box=await modal.evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:innerHeight,scroll:el.scrollWidth,client:el.clientWidth};});
          assert(box.x>=-1&&box.y>=-1&&box.right<=width+1&&box.bottom<=box.height+1&&box.scroll<=box.client+1,JSON.stringify(box));
          checks.push({engine,width,theme,scene:'details',box});if(!responsive||theme==='light')await page.screenshot({path:path.join(output,`${engine}-${width}-${theme}-details.png`),scale:'css'});
          await modal.getByRole('button',{name:'Đóng cửa sổ chi tiết gói',exact:true}).click();await modal.waitFor({state:'hidden'});
        }
      }
      await page.getByRole('button',{name:'Mở tinh linh hướng dẫn',exact:true}).click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'Đóng tinh linh',exact:true}).click();
      await context.close();
    }finally{await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({responsive,stress,checks,errors},null,2));console.log(JSON.stringify({responsive,stress,checks:checks.length,errors,output},null,2));assert.equal(errors.length,0);
})().catch(e=>{console.error(e);console.error({output});process.exitCode=1;});
