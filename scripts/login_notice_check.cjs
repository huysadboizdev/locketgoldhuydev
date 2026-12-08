/* Offline browser QA: all auth, config, coupon and review APIs are synthetic. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {responseFor}=require('./admin_responsive_check.cjs');
const base=process.env.ADMIN_PREVIEW_URL||'http://localhost:3000';
const output=fs.mkdtempSync(path.join(os.tmpdir(),'login-notice-'));
const ids=['national_day','mid_autumn','vietnam_women','women_day','christmas','halloween','tet'];
const template={enabled:true,title:'Chào {tên}',message:'Một lời chúc dành cho bạn.',icon:'gift',button_text:'Khám phá dịch vụ',button_url:'/dashboard?tab=wizard',coupon_id:null,coupon_required:false,coupon_year:null};
const config={enabled:false,revision:1,ordinary:{...template},events:Object.fromEntries(ids.map(id=>[id,{...template}])),manual:{...template,enabled:false,start_at:null,end_at:null}};
const user={id:71,username:'notice_fixture',display_name:'Khách kiểm thử',email:'notice@example.invalid',role:'user',is_active:true};
const pro={id:991,name:'Pro ưu đãi kiểm thử',slug:'notice-pro',duration_days:30,price_vnd:30000,price_coin:30,service_type:'locket',
  activation_provider:'manual_locket_pro',supported_platforms:'ios',ios_fulfillment_mode:'manual_contact',android_fulfillment_mode:'disabled',is_active:1,inventory_status:'in_stock',features:['Nội dung giả lập']};
const coupon={id:891,code:'NOTICE10',name:'Ưu đãi giả lập',discount_type:'percent',discount_value:10,max_discount_vnd:10000,min_order_vnd:1000,ends_at:null,eligible_plan_ids:[991]};
const results=[],errors=[];
async function measure(page,scene,engine,width) {
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const box=await page.getByRole('dialog').evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:innerHeight,scroll:el.scrollWidth,client:el.clientWidth,doc:document.documentElement.scrollWidth};});
  assert(box.x>=-1&&box.y>=-1&&box.right<=width+1&&box.bottom<=box.height+1&&box.scroll<=box.client+1&&box.doc<=width+1,JSON.stringify(box));
  results.push({engine,scene,width,...box});await page.screenshot({path:path.join(output,`${engine}-${scene}-${width}.png`)});
}
async function contextFor(browser,{admin=false,theme='light'}={}) {
  let signedIn=admin,scene='ordinary',noticeReads=0,configSaves=0;
  const currentUser={...user,...(admin?{id:1,role:'admin',username:'admin'}:{})};
  const notice=()=>({id:scene,revision:1,theme:scene==='ordinary'?null:scene,title:scene==='ordinary'?'Chào bạn, mừng trở lại!':'Giáng sinh an lành!',
    message:'Chúc bạn một ngày nhiều niềm vui.\nKhám phá các dịch vụ và chọn gói phù hợp với bạn.',icon:'gift',button_text:'Khám phá dịch vụ',button_url:'/dashboard?tab=wizard',coupon:scene==='ordinary'?null:coupon,valid_until:null});
  const context=await browser.newContext({viewport:{width:1536,height:960},reducedMotion:'reduce'});
  await context.addInitScript(theme=>{localStorage.setItem('theme',theme);localStorage.setItem('purchase-guide:v1:guest',JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));},theme);
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!==new URL(base).origin) return route.abort();
    if(!p.startsWith('/api/')) return route.continue();
    if(p==='/api/auth/login') {signedIn=true;return route.fulfill({json:{success:true,access_token:'synthetic-only-token',csrf_token:'synthetic-csrf',user:currentUser}});}
    if(p==='/api/auth/logout') {signedIn=false;return route.fulfill({json:{success:true}});}
    if(p==='/api/auth/refresh'||p==='/api/auth/me') return signedIn?route.fulfill({json:{success:true,access_token:'synthetic-only-token',csrf_token:'synthetic-csrf',user:currentUser}}):route.fulfill({status:401,json:{success:false}});
    if(p==='/api/me/login-notice') {noticeReads++;return route.fulfill({json:{success:true,server_now:new Date().toISOString(),notice:admin?null:notice()}});}
    if(p==='/api/admin/login-notice/preview') return route.fulfill({json:{success:true,preview:true,server_now:new Date().toISOString(),notice:notice()}});
    if(p==='/api/admin/login-notice') {if(request.method()==='PUT')configSaves++;return route.fulfill({json:{success:true,config}});}
    if(p==='/api/coupons/validate') return route.fulfill({json:{success:true,valid:true,code:coupon.code,coupon_name:coupon.name,discount_type:'percent',discount_value:10,original_vnd:30000,original_coin:30,discount_vnd:3000,discount_coin:3,final_vnd:27000,final_coin:27}});
    if(p==='/api/checkout/review') {
      const draft=request.postDataJSON();assert.equal(draft.coupon_code,'NOTICE10');
      return route.fulfill({json:{success:true,review:{review_token:'synthetic-review-only',expires_at:Date.now()/1000+180,server_time:Date.now()/1000,
        source:'activation',method:draft.method,product:'locket',name:pro.name,duration:{value:30,unit:'days'},fulfillment:'manual_contact',recipient:{label:'Tài khoản Locket',value:draft.username},
        platform:'ios',contact:{zalo:draft.contact_zalo,facebook:null},features:[],original_vnd:30000,discount_vnd:3000,total_vnd:27000,total_coin:27,coupon_code:'NOTICE10',balance_coin:100,balance_after_coin:73,notices:[]}}});
    }
    if(request.method()!=='GET'&&p!=='/api/auth/refresh') {errors.push(`Blocked mutation ${request.method()} ${p}`);return route.fulfill({status:405,json:{success:false}});}
    if(p==='/api/site-settings'||p==='/api/site/settings') return route.fulfill({json:{success:true,maintenance:{enabled:false},maintenance_active:false,login_notice:{enabled:true,revision:1},popup:{enabled:true,active:true,version:99,audience:'logged_in',display_mode:'every_visit',title:'LEGACY SHOULD NOT OPEN',message:'legacy',dismissible:true,routes:['*']}}});
    if(p==='/api/wallet') return route.fulfill({json:{success:true,balance_coin:100}});
    if(p==='/api/plans'||p==='/api/admin/plans') return route.fulfill({json:{success:true,plans:[pro]}});
    if(p==='/api/platform-config') return route.fulfill({json:{success:true,dns:{},supported_platforms:['ios'],bank_configured:true}});
    if(p==='/api/orders/history') return route.fulfill({json:{success:true,items:[],pagination:{total:0,limit:20,offset:0,has_more:false}}});
    if(p==='/api/orders') return route.fulfill({json:{success:true,items:[],total:0}});
    if(p==='/api/netflix/products') return route.fulfill({json:{success:true,data:{enabled:true,currency:'VND',products:[]}}});
    if(p==='/api/reviews/me') return route.fulfill({json:{success:true,review:null,has_review:false,is_eligible:false}});
    if(p==='/api/admin/coupons') return route.fulfill({json:{success:true,items:[{...coupon,is_active:true}],pagination:{pages:1,total:1}}});
    if(p==='/api/admin/coupons/891') return route.fulfill({json:{success:true,coupon:{...coupon,is_active:true}}});
    return route.fulfill({json:responseFor(url)});
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  const login=async(nextScene)=>{
    scene=nextScene;await page.setViewportSize({width:1536,height:960});
    if(signedIn&&!admin) {await page.goto(base+'/dashboard');await page.getByTitle('Đăng xuất',{exact:true}).click();await page.waitForURL(url=>url.pathname!='/dashboard');}
    await page.goto(base+'/login');await page.getByLabel('Email hoặc Username',{exact:true}).fill('notice@example.invalid');
    await page.getByLabel('Mật khẩu',{exact:true}).fill('SyntheticOnly_2026!');await page.getByRole('button',{name:/^Đăng nhập$/i}).click();
    await page.waitForURL(url=>url.pathname==='/dashboard');await page.getByRole('dialog',{name:notice().title}).waitFor();
    assert.equal(await page.getByRole('dialog').count(),1);
  };
  return {context,page,login,reads:()=>noticeReads,saves:()=>configSaves,setScene:value=>{scene=value;}};
}
(async()=>{
  for(const [engine,launcher,widths]of[['chromium',chromium,[320,768,1536,812]],['webkit',webkit,[390,812]]]) {
    const browser=await launcher.launch({headless:true});
    try{
      for(const theme of ['light','dark']) {
        const flow=await contextFor(browser,{theme});const {page}=flow;
        for(const scene of ['ordinary','christmas']) {
          await flow.login(scene);
          for(const width of widths) {await page.setViewportSize({width,height:width===812?375:width===320?568:960});await measure(page,`${theme}-${scene}`,engine,width);}
          await page.getByRole('button',{name:'Đóng lời chào',exact:true}).click();
          const before=flow.reads();await page.reload();await page.waitForLoadState('networkidle');
          assert.equal(await page.getByRole('dialog').count(),0,'Reload must not repeat welcome or guide');assert.equal(flow.reads(),before);
        }
        if(theme==='light') {
          await flow.login('christmas');await page.getByRole('button',{name:'Dùng ưu đãi',exact:true}).click();
          await page.getByPlaceholder(/huydev/).fill('synthetic.buyer');await page.getByRole('button',{name:/Tiếp tục.*liên hệ/}).click();
          await page.getByLabel(/Số điện thoại Zalo/).fill('0912345678');await page.getByRole('button',{name:/Tiếp tục thanh toán/}).click();
          await page.getByText('NOTICE10',{exact:true}).waitFor();await page.getByRole('button',{name:/Xác nhận thanh toán ngay/}).click();
          await page.getByRole('dialog').filter({has:page.getByRole('button',{name:/^Xác nhận mua/})}).waitFor();
          assert.equal(await page.getByRole('dialog').count(),1);await measure(page,'coupon-review',engine,1536);
        }
        await flow.context.close();
      }
      const admin=await contextFor(browser,{admin:true});await admin.page.goto(base+'/admin?tab=system');
      await admin.page.getByRole('button',{name:'Popup Thông Báo',exact:true}).click();
      await admin.page.getByLabel('Bật lời chào sau đăng nhập',{exact:true}).waitFor();assert.equal(await admin.page.getByLabel('Bật lời chào sau đăng nhập',{exact:true}).isChecked(),false);
      admin.setScene('christmas');await admin.page.getByLabel(/^Mẫu lời chào/).selectOption('christmas');
      await admin.page.getByLabel(/^Mã giảm giá đi kèm/).selectOption('891');
      await admin.page.getByRole('button',{name:'Xem thử lời chào',exact:true}).click();
      await admin.page.getByText('Bản xem thử — không gửi thông báo thật',{exact:true}).waitFor();
      assert.equal(await admin.page.locator('.login-notice-admin-preview').getByRole('button',{name:'Dùng ưu đãi',exact:true}).isDisabled(),true);
      assert.equal(admin.saves(),0);
      for(const width of [390,1536]) {await admin.page.setViewportSize({width,height:960});assert(await admin.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await admin.page.screenshot({path:path.join(output,`${engine}-admin-${width}.png`)});results.push({engine,scene:'admin-preview',width});}
      await admin.context.close();
    }finally{await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  console.log(JSON.stringify({checks:results.length,errors,output},null,2));assert.equal(errors.length,0);
})().catch(e=>{console.error(e);console.error({output});process.exitCode=1;});
