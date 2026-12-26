import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {captureBrowserCoverage,coverageBundlePath} from './helpers/coverage.mjs';

test('redesigned Settings hub, search, subpages, contextual feedback and admin navigation isolation',async()=>{
 const bundle=coverageBundlePath('settings-feedback-browser.js');
 const {outputFiles}=await build({
  stdin:{
   contents:`import {createRoot} from 'react-dom/client';import App from './app/calendar-app';
   createRoot(document.getElementById('root')).render(<App/>);`,
   resolveDir:process.cwd(),
   loader:'tsx',
  },
  bundle:true,
  jsx:'automatic',
  write:false,
  ...(bundle&&{outfile:bundle,sourcemap:'inline'}),
 });
 if(bundle)writeFileSync(bundle,outputFiles[0].contents);
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 const server=createServer((req,res)=>{
  if(req.url==='/app.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(req.url==='/login')return res.end('<!doctype html><title>Synthetic sign-in landing</title>');
  res.end(`<!doctype html><html lang="fa" dir="rtl" data-theme="green" data-appearance="normal"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script>`);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port;
 const shots=process.env.ROOZ_SETTINGS_SCREENSHOT_DIR;
 if(shots)mkdirSync(shots,{recursive:true});

 let browser;
 try{
  const isWebKit=process.env.BROWSER==='webkit';
  const executablePath=isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
  browser=await (isWebKit?webkit:chromium).launch({headless:true,...(executablePath&&{executablePath})});

  const themes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'];
  const widths=[320,375,390,393,402,430,768,1024,1366,1440];

  for(const width of widths){
   const context=await browser.newContext({
    viewport:{width,height:860},
    isMobile:width<768,
    hasTouch:width<768,
    ...(width===390&&{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'}),
   });
   const page=await context.newPage();
   const errors=[];
   const cycleGender=width===375?'other':width===390?'undisclosed':'female';
   let cycleErasureRequests=0;
   page.on('pageerror',e=>errors.push(e.message));
   let currentAccount='u1',logouts=0;

   const submittedReports=[
    {
     id:'11111111-1111-4111-8111-111111111111',
     reference:'RZ-9A8B7C',
     category:'bug',
     title:'تأخیر در باز شدن پنجره رویداد',
     description:'روی موبایل حدود یک ثانیه طول می‌کشد.',
     reproductionSteps:'',
     diagnostics:{appVersion:'multiuser-beta',theme:'green',viewport:`${width}x860`},
     status:'in_review',
     priority:'high',
     duplicateOf:null,
     adminResponse:'در حال بررسی تیم فنی است.',
     internalNotes:'Verified on staging',
     githubIssueNumber:null,
     githubIssueUrl:'',
     attachmentId:null,
     createdAt:Date.now()-3600_000,
     updatedAt:Date.now()-1800_000,
     duplicateCandidates:[],
     auditHistory:[{id:'a1',action:'report_updated',detail:{},createdAt:Date.now()-1800_000}],
    },
   ];

   await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());
    const method=route.request().method();
    if(url.pathname==='/api/auth/status'){
     return route.fulfill({json:{authenticated:true,user:{name:'رامان',email:'raman@example.test'},accountDeletionEnabled:false}});
    }
    if(url.pathname==='/api/auth/sessions'){
     return route.fulfill({json:{totalActive:2,sessions:[{id:1,current:true,expiresAt:Date.now()+86400000},{id:2,current:false,expiresAt:Date.now()+43200000}],ok:true,revoked:1}});
    }
    if(url.pathname==='/api/auth/logout'){
     logouts++;
     return route.fulfill({json:{ok:true}});
    }
    if(url.pathname==='/api/notifications'){
     return route.fulfill({json:{history:[],unread:0,preferences:{inApp:true}}});
    }
    if(url.pathname==='/api/calendar'){
     return route.fulfill({json:{
      me:currentAccount,couple:'c1',cycleEligible:cycleGender==='female',cycleGender,
      features:['tasks','goals',...(width===375?[]:['reminders']),'couple','free-time'],
      notificationsEnabled:false,
      members:[{id:'u1',name:'رامان',slot:1},{id:'u2',name:'پارتنر',slot:2}],
      events:[],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],
      preferences:[{theme:'green',calendar:'persian',glassEnabled:false,glassIntensity:55,glassBlur:50,reflectionIntensity:50,motionEffects:true,motionIntensity:55}],
      syncedAt:new Date().toISOString(),
     }});
    }
    if(url.pathname==='/api/cycle'){
     if(method==='POST'){
      assert.equal(route.request().headers()['x-rooz-account'],'u1');
      assert.deepEqual(route.request().postDataJSON(),{action:'erase',confirm:true});
      cycleErasureRequests++;
      return route.fulfill({json:{ok:true}});
     }
     return route.fulfill({json:{gender:cycleGender,notifications:false,sharing:false,days:[],logs:[],settings:{enabled:cycleGender==='female',show_dots:true,cycle_length:28,period_length:5}}});
    }
    if(url.pathname==='/api/google-calendar/status'){
     return route.fulfill({json:{connected:false,configured:true}});
    }
    if(url.pathname==='/api/telegram'){
     return route.fulfill({json:{configured:true,connected:false}});
    }
    if(url.pathname==='/api/feedback'&&method==='POST'){
     const body=route.request().postDataJSON();
     submittedReports.unshift({
      ...submittedReports[0],
      id:'22222222-2222-4222-8222-222222222222',
      reference:'RZ-NEW123',
      category:body.category,
      title:body.title,
      description:body.description,
      status:'new',
      adminResponse:'',
     });
     return route.fulfill({status:201,json:{id:'22222222-2222-4222-8222-222222222222',reference:'RZ-NEW123',status:'new',createdAt:Date.now()}});
    }
    if(url.pathname==='/api/feedback/mine'){
     return route.fulfill({json:{reports:submittedReports.map(r=>({id:r.id,reference:r.reference,category:r.category,title:r.title,status:r.status,adminResponse:r.adminResponse,createdAt:r.createdAt,updatedAt:r.updatedAt,hasAttachment:false}))}});
    }
    if(url.pathname.startsWith('/api/admin/'))return route.fulfill({status:401,json:{code:'unauthorized'}});
    return route.fulfill({json:{ok:true}});
   });

   const collectCoverage=width===390?await captureBrowserCoverage(page,origin+'/app.js',bundle):async()=>{};
   await page.goto(origin);
   await page.locator('.loading').waitFor({state:'hidden'});
   const bell=page.getByRole('button',{name:'مرکز اعلان‌ها 0'});
   await bell.click();
   const center=page.getByRole('dialog',{name:'مرکز اعلان‌ها'});
   await center.getByText('هنوز اعلانی نداری.').waitFor();
   await center.getByRole('button',{name:'بستن'}).click();
   await page.locator('.header-settings').click();
   await page.locator('.settings-hub').waitFor();

   if(width===375||width===390){
    await page.getByRole('button',{name:/اعلان‌ها و یادآوری‌ها/}).click();
    await page.getByRole('button',{name:'مرکز اعلان‌ها',exact:true}).click();
    await center.getByText('هنوز اعلانی نداری.').waitFor();
    await center.getByRole('button',{name:'بستن'}).click();
    assert.equal(await page.getByText('یادآوری رویدادهای من در اپ').count(),width===375?0:1);
    await page.getByRole('button',{name:'بازگشت به تنظیمات'}).click();
   }
   // Verify all 4 category headings + profile header + logout at bottom
   for(const heading of ['شخصی‌سازی','روابط و امکانات','حساب و امنیت','پشتیبانی و بازخورد']){
    await page.getByRole('heading',{name:heading,exact:true}).waitFor();
   }
   await page.getByRole('button',{name:'خروج از حساب کاربری'}).waitFor();

   // Verify accessible touch targets (>= 44px) on settings nav items
   const minHeight=await page.locator('.settings-nav-item').first().evaluate(el=>el.getBoundingClientRect().height);
   assert.ok(minHeight>=44,`touch target >= 44px at ${width}px, got ${minHeight}`);

   // Check all 12 themes x Normal & Liquid Glass for zero horizontal overflow
   for(const theme of themes){
    for(const appearance of ['normal','glass']){
     await page.evaluate(({t,a})=>Object.assign(document.documentElement.dataset,{theme:t,appearance:a}),{t:theme,a:appearance});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`settings hub overflow ${theme}/${appearance} at ${width}px`);
     if(shots&&width===390&&theme==='green'){
      await page.screenshot({path:`${shots}/390-settings-hub-${appearance}.png`,fullPage:true});
     }
    }
   }
   await page.evaluate(()=>Object.assign(document.documentElement.dataset,{theme:'green',appearance:'normal'}));
   if(shots&&width===1440){
    await page.screenshot({path:`${shots}/1440-settings-hub-normal.png`,fullPage:true});
   }

   if(cycleGender!=='female'){
    assert.equal(await page.getByRole('button',{name:/^تنظیمات چرخه/}).count(),0);
    await page.getByRole('button',{name:/^حریم خصوصی و امنیت/}).click();
    const erasePanel=page.locator('.cycle-erase-settings');
    await erasePanel.getByRole('button',{name:'پاک‌سازی همهٔ داده‌های چرخه'}).click();
    assert.equal(cycleErasureRequests,0,'opening the confirmation does not erase');
    await erasePanel.getByRole('button',{name:'انصراف'}).click();
    assert.equal(cycleErasureRequests,0,'cancel is non-destructive');
    await erasePanel.getByRole('button',{name:'پاک‌سازی همهٔ داده‌های چرخه'}).click();
    await erasePanel.getByRole('button',{name:'تأیید پاک‌سازی دائمی'}).click();
    await erasePanel.getByRole('status').filter({hasText:'داده‌های چرخه پاک شد.'}).waitFor();
    assert.equal(cycleErasureRequests,1);
    await page.locator('.settings-subpage-title').filter({hasText:'حریم خصوصی و امنیت'}).waitFor();
    await page.getByRole('button',{name:'بازگشت به تنظیمات'}).click();
   }

   // Exercise search, feedback submission, My Reports, Account Data gate, and Admin Dashboard at 390px
   if(width===390){
    const searchInput=page.getByRole('searchbox',{name:'جستجو در تنظیمات'});
    await searchInput.fill('گوگل تقويم');
    assert.equal(await page.getByRole('button',{name:/گوگل کلندر/}).count(),1);
    await searchInput.fill('دعوت همسر');
    assert.equal(await page.getByRole('button',{name:/مدیریت پارتنر/}).count(),1);
    await searchInput.fill('گزارش مشکل');
    await page.getByRole('button',{name:/گزارش مشکل/}).click();
    const form=page.locator('.feedback-form');
    await form.waitFor();
    await form.getByLabel('عنوان').fill('مشکل نمایش تقویم در موبایل');
    await form.getByLabel('توضیحات').fill('هنگام اسکرول در صفحه تقویم، دکمه امروز کمی جابه‌جا می‌شود.');
    await form.getByLabel(/ارسال اطلاعات فنی/).check();
    await form.locator('.feedback-diagnostics-preview').waitFor();
    if(shots)await page.screenshot({path:`${shots}/390-feedback-form.png`,fullPage:true});
    await form.getByRole('button',{name:'تأیید و ارسال گزارش'}).click();
    await page.getByText('RZ-NEW123').waitFor();
    await page.getByRole('button',{name:'مشاهده گزارش‌های من'}).click();
    await page.locator('.my-reports-card').waitFor();
    await page.getByText('RZ-9A8B7C').waitFor();
    await page.getByText('در حال بررسی تیم فنی است.').waitFor();
    if(shots)await page.screenshot({path:`${shots}/390-my-reports.png`,fullPage:true});

    // Back to hub -> Account Data (verify deletion activation gate is preserved)
    await page.getByRole('button',{name:'بازگشت به تنظیمات'}).click();
    await page.getByRole('button',{name:/مدیریت داده‌های حساب/}).click();
    await page.getByText(/حذف دائمی حساب در این محیط هنوز فعال نشده است/).waitFor();

    await page.getByRole('button',{name:'بازگشت به تنظیمات'}).click();
    assert.equal(await page.getByRole('button',{name:/داشبورد مدیریت گزارش‌ها/}).count(),0);

    // The Settings page still belongs to u1, but an ordinary server read
    // now authenticates u2. A stale UI must not send an actual sign-out.
    currentAccount='u2';
    const signOut=page.getByRole('button',{name:'خروج از حساب کاربری'});
    await signOut.click();
    await page.getByText('ارتباط برقرار نشد.',{exact:true}).waitFor();
    assert.equal(logouts,0,'Stale settings must not sign out the replacement account');
    currentAccount='u1';
    const authorizedLogout=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/auth/logout');
    await signOut.click();
    assert.equal((await authorizedLogout).status(),200);
    await page.waitForURL(origin+'/login');
    assert.equal(logouts,1,'A matching account still signs out normally');
   }

   assert.deepEqual(errors,[]);
   await collectCoverage();
   await context.close();
  }
  console.log('PASS: redesigned Settings hub, search, subpages, feedback, My Reports across 6 widths and 12 themes x 2 appearances');
 }finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
