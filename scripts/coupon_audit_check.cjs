/* Synthetic admin/user coupon UI audit. All mutations are intercepted. */
const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {responseFor}=require('./admin_responsive_check.cjs');
const base=process.env.ADMIN_PREVIEW_URL||'http://localhost:3000';
const output=fs.mkdtempSync(path.join(os.tmpdir(),'coupon-audit-'));
const plan={id:991,name:'Coupon Pro fixture',slug:'coupon-pro-fixture',duration_days:30,price_vnd:30000,price_coin:30,
  service_type:'locket',activation_provider:'manual_locket_pro',supported_platforms:'ios',ios_fulfillment_mode:'manual_contact',android_fulfillment_mode:'disabled',is_active:true,features:[]};
const coupon={id:891,code:'AUDIT10',name:'Synthetic coupon',discount_type:'percent',discount_value:10,min_order_vnd:1000,
  usage_limit_total:10,usage_limit_per_user:1,is_active:true,starts_at:null,ends_at:null,applicable_plan_ids:[991],total_used:0};
(async()=>{
  const checks=[], errors=[];
  for(const [engine,launcher,width] of [['chromium',chromium,1536],['webkit',webkit,390]]) {
    const browser=await launcher.launch({headless:true});
    try{
      const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
      let created;
      await context.addInitScript(()=>{
        localStorage.setItem('theme','light');
        for(const scope of ['guest','user:1']) localStorage.setItem(`purchase-guide:v1:${scope}`,JSON.stringify({version:1,snoozedUntil:Date.now()+3600000,mode:'minimized',completedJourneys:[]}));
      });
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),p=url.pathname;
        if(url.origin!==new URL(base).origin) return route.abort();
        if(!p.startsWith('/api/')) return route.continue();
        if(p==='/api/admin/coupons'&&req.method()==='POST') {
          created=req.postDataJSON();return route.fulfill({status:201,json:{success:true,coupon:{...coupon,...created}}});
        }
        if(p==='/api/coupons/validate'&&req.method()==='POST') {
          const body=req.postDataJSON();assert.equal(body.plan_id,991);
          if(body.code==='AUDIT10') return route.fulfill({json:{success:true,valid:true,code:'AUDIT10',coupon_name:coupon.name,
            discount_type:'percent',discount_value:10,original_vnd:30000,original_coin:30,discount_vnd:3000,discount_coin:3,final_vnd:27000,final_coin:27}});
          return route.fulfill({status:400,json:{success:false,valid:false,msg:'Mã giảm giá đã hết hạn sử dụng.'}});
        }
        if(req.method()!=='GET'&&p!=='/api/auth/refresh') {errors.push(`Blocked ${req.method()} ${p}`);return route.fulfill({status:405,json:{success:false}});}
        if(p==='/api/admin/coupons') return route.fulfill({json:{success:true,items:[coupon],pagination:{total:1,pages:1}}});
        if(p==='/api/plans'||p==='/api/admin/plans') return route.fulfill({json:{success:true,plans:[plan]}});
        if(p==='/api/wallet') return route.fulfill({json:{success:true,balance_coin:100}});
        if(p==='/api/netflix/products') return route.fulfill({json:{success:true,data:{enabled:true,products:[],currency:'VND'}}});
        if(p==='/api/platform-config') return route.fulfill({json:{success:true,dns:{},supported_platforms:['ios'],bank_configured:true}});
        return route.fulfill({json:responseFor(url)});
      });
      const page=await context.newPage();page.setDefaultTimeout(15000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base+'/admin?tab=coupons');
      await page.getByRole('button',{name:'Thêm mã mới',exact:true}).click();
      let modal=page.getByRole('dialog');
      await modal.getByLabel(/Mã giảm giá \(Code\)/).fill('AUDITNEW');
      await modal.getByLabel(/Tên chương trình/).fill('Synthetic create');
      await modal.getByRole('button',{name:'Tạo mã ngay',exact:true}).click();
      await modal.waitFor({state:'hidden'});
      assert.equal(created.code,'AUDITNEW');assert.equal(created.discount_value,10);
      await page.getByTitle('Chỉnh sửa',{exact:true}).click();modal=page.getByRole('dialog');
      assert.equal(await modal.getByLabel(/Mã giảm giá \(Code\)/).getAttribute('readonly'),'');
      await page.screenshot({path:path.join(output,`${engine}-admin-edit.png`)});
      checks.push({engine,scene:'admin-create-edit',width});
      await page.goto(base+'/dashboard?tab=wizard');
      await page.getByRole('button',{name:/Xem chi tiết gói.*Coupon Pro fixture/}).click();
      await page.getByRole('button',{name:/chọn gói này/i}).click();
      await page.getByPlaceholder(/huydev/).fill('synthetic.buyer');
      await page.getByRole('button',{name:/Tiếp tục.*liên hệ/}).click();
      await page.getByLabel(/Số điện thoại Zalo/).fill('0912345678');
      await page.getByRole('button',{name:/Tiếp tục thanh toán/}).click();
      const input=page.getByPlaceholder(/Nhập mã ưu đãi/);
      await input.fill('AUDIT10');await page.getByRole('button',{name:'Áp dụng',exact:true}).click();
      await page.getByText('AUDIT10',{exact:true}).waitFor();
      await page.getByText(/Giảm 3.000 đ.*3 Coin/).waitFor();
      await page.screenshot({path:path.join(output,`${engine}-user-applied.png`)});
      await page.getByRole('button',{name:'Hủy áp dụng',exact:true}).click();
      await input.waitFor();await input.fill('EXPIRED');await page.getByRole('button',{name:'Áp dụng',exact:true}).click();
      await page.getByText('Mã giảm giá đã hết hạn sử dụng.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Hủy áp dụng',exact:true}).count(),0);
      checks.push({engine,scene:'user-apply-remove-reject',width});
    }finally{await browser.close();}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({checks,errors},null,2));
  console.log(JSON.stringify({checks:checks.length,errors,output},null,2));assert.equal(errors.length,0);
})().catch(e=>{console.error(e);process.exitCode=1;});
