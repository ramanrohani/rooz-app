// Requires Playwright and Chromium; CHROMIUM_PATH optionally selects a local executable.
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {captureBrowserCoverage,coverageBundlePath} from './helpers/coverage.mjs';
import {createRequire} from 'node:module';
const engine=createRequire(import.meta.url)('playwright')[process.env.BROWSER||'chromium'];
const dir=mkdtempSync(tmpdir()+'/rooz-browser-');
const screenshots=process.env.ROOZ_SCREENSHOT_DIR||dir;
const coveredBundle=coverageBundlePath('calendar-browser.js');
const bundle=coveredBundle||dir+'/app.js';
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:bundle,sourcemap:coveredBundle?'inline':false});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
const pickerStyles=readFileSync('public/rooz-pickers.css','utf8');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(readFileSync(bundle))}else{res.setHeader('Content-Type','text/html');res.end('<html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+pickerStyles+'</style><div id="root"></div><script src="/app.js"></script></html>')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser,checks=0;
try{
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:{}),...(process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const width of [320,375,390,430,768,1366,1920]){
  for(const couple of [false,true]){
   const page=await browser.newPage({viewport:{width,height:950}});let active=couple;
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const data=()=>({me:'a',cycleEligible:couple,couple:active?'shared':null,members:[{id:'a',slot:1,name:'آزمایش شخصی',available_start:'09:00',available_end:'22:00'},...(active?[{id:'b',slot:2,name:'همراه آزمایشی',available_start:'09:00',available_end:'22:00'}]:[])],events:[],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[],syncedAt:new Date().toISOString()});
   await page.route('**/api/**',route=>route.fulfill({json:route.request().url().includes('/api/cycle')?route.request().url().includes('view=partner')?null:{gender:'female',days:[],sharing:false,settings:{enabled:couple,show_dots:true,cycle_length:28,period_length:5},logs:couple?[{id:'synthetic',start_date:new Date().toISOString().slice(0,10),end_date:new Date().toISOString().slice(0,10),flow:'',mood:'',symptoms:[]}]:[]}:route.request().url().includes('telegram')?{configured:false,connected:false}:data()}));
   const origin='http://127.0.0.1:'+server.address().port;
   const collectCoverage=await captureBrowserCoverage(page,origin+'/app.js',coveredBundle);
   await page.goto(origin);
   await page.getByText('در حال دریافت برنامه‌ها…',{exact:true}).waitFor({state:'hidden'});
   if(couple&&width<768){const coupleNav=page.locator('.bottom-nav');await coupleNav.getByRole('button',{name:'زمان ما',exact:true}).click();assert.equal(await page.locator('.free-panel').count(),1,'connected couple dashboard must render');assert.equal(await page.locator('.timeline-person').count(),2,'both partner schedules must render');await coupleNav.getByRole('button',{name:'روز من',exact:true}).click();}
   if(couple&&width===390){mkdirSync(screenshots,{recursive:true});await page.locator('.bottom-nav').getByRole('button',{name:'زمان ما',exact:true}).click();assert.equal(await page.locator('.partner-cycle-card').count(),0,'no cycle card without consent');assert.equal(await page.locator('.mood-card').count(),1,'mood sharing is visible in Couple Mode');await page.getByRole('button',{name:/دلم بغل می‌خواد/}).click();assert.equal(await page.getByRole('button',{name:'ارسال حس‌وحال'}).isEnabled(),true);await page.screenshot({path:screenshots+'/our-time-390.png',fullPage:true});await page.locator('.bottom-nav').getByRole('button',{name:'روز من',exact:true}).click();await page.screenshot({path:screenshots+'/my-day-390.png',fullPage:true});}
   if(couple&&width===390){
    await page.locator('.bottom-nav').getByRole('button',{name:'کارها',exact:true}).click();
    const title=page.locator('.personal-pane input').first();
    assert.ok((await page.locator('.personal-pane form').boundingBox()).height<=56);
    await title.fill('خرید');
    await page.getByRole('button',{name:'کارهای مشترک',exact:true}).click();
    const shared=page.locator('form.task-compose:visible');
    assert.ok((await shared.boundingBox()).height<=56);
    await shared.getByRole('button',{name:'مسئول و مهلت'}).click();
    const [assignee,deadline]=await Promise.all([shared.locator('select').boundingBox(),shared.locator('.rooz-picker-trigger').boundingBox()]);
    assert.ok(Math.abs(assignee.y-deadline.y)<2&&Math.abs(assignee.height-deadline.height)<2);
    await shared.locator('select').selectOption('b');
    await shared.getByRole('button',{name:'مسئول و مهلت'}).click();
    assert.match(await shared.locator('.task-summary').innerText(),/همراه/);
    await page.getByRole('button',{name:'کارهای شخصی',exact:true}).click();
    assert.equal(await title.inputValue(),'خرید');
    await page.locator('.bottom-nav').getByRole('button',{name:'روز من',exact:true}).click();
   }
   const headerMatchesCanvas=await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor===getComputedStyle(document.body).backgroundColor);
   assert.ok(headerMatchesCanvas,`header canvas ${width}`);
   if(width<768){
    const filter=page.locator('.day-availability>.person-filters').first();
    await filter.waitFor({state:'visible'});
    const [filterBox,mainBox,timelineBox]=await page.evaluate(()=>['.day-availability>.person-filters','main','.day-timeline'].map(selector=>{
     const node=document.querySelector(selector);
     return node?.getClientRects().length?node.getBoundingClientRect().toJSON():null;
    }));
    assert.ok(filterBox&&mainBox&&Math.abs((filterBox.x+filterBox.width/2)-(mainBox.x+mainBox.width/2))<=1,`centered day filter ${width}`);
    assert.ok(timelineBox&&timelineBox.y-filterBox.y-filterBox.height>=12&&timelineBox.y-filterBox.y-filterBox.height<=16,`filter gap ${width}`);
    assert.ok(await filter.evaluate(el=>getComputedStyle(el).borderRadius==='999px'),`pill shape ${width}`);
   }
   const nav=width<768?page.locator('.bottom-nav'):page.locator('.sidebar nav');
   for(const label of ['روز من','تقویم',active?'زمان ما':'زمان من','کارها','تنظیمات']){
    const target=label==='تنظیمات'&&width<768?page.locator('.header-settings'):nav.getByRole('button',{name:label,exact:label!=='زمان ما'});
    if(label==='کارها'&&width<768){
     const before=await page.locator('.bottom-nav').boundingBox();
     await page.evaluate(()=>{window.__roozScrollToCalls=0;const original=window.scrollTo;window.scrollTo=function(...args){window.__roozScrollToCalls++;return original.apply(this,args)}});
     await target.click();
     assert.equal(await page.evaluate(()=>window.__roozScrollToCalls),0,'tab navigation must not force document scroll');
     const after=await page.locator('.bottom-nav').boundingBox();
     assert.ok(before&&after&&Math.abs(before.y-after.y)<=1,'bottom nav stays anchored');
    }else await target.click();
    const overflow=await page.evaluate(()=>{
     const {scrollWidth}=document.documentElement;
     if(scrollWidth<=innerWidth+1)return null;
     const elements=[...document.querySelectorAll('body *')].filter(el=>{
      const {left,right}=el.getBoundingClientRect();
      return left< -1||right>innerWidth+1;
     }).slice(0,12).map(el=>{
      const {left,right}=el.getBoundingClientRect();
      return [el.localName,el.getAttribute('class'),Math.round(left),Math.round(right)];
     });
     return {scrollWidth,innerWidth,elements};
    });
    assert.equal(overflow,null,`overflow ${width} ${couple?'couple':'solo'} ${label}: ${JSON.stringify(overflow)}`);
    if(!active&&label!=='تنظیمات')assert.ok(!/پارتنر|دونفره|همدیگر|هردومون|کارهای مشترک|کنار هم/.test(await page.locator('main').innerText()),`solo copy ${label}`);
    checks++;
   }
   if(couple){
    await nav.getByRole('button',{name:'چرخه من',exact:true}).click();
    await page.locator('.cycle-page').waitFor();
    await page.locator('.cycle-clock svg .cycle-arc').last().waitFor({state:'attached'});
    assert.equal(await page.locator('.cycle-clock svg .cycle-arc').count(),28);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`cycle overflow ${width}`);
    await page.locator('.header-settings').click();
    if([375,390,430].includes(width)){
     await page.getByRole('button',{name:/مدیریت پارتنر/}).click();
     const disconnectBtn=page.getByRole('button',{name:'قطع ارتباط',exact:true});
     await disconnectBtn.click();
     const dlg=page.getByRole('alertdialog',{name:'قطع ارتباط'});
     await dlg.waitFor({state:'visible'});
     assert.ok(await dlg.evaluate(e=>e.scrollWidth<=e.clientWidth+1),`alertdialog overflow ${width}`);
     await page.keyboard.press('Escape');
     await dlg.waitFor({state:'hidden'});
     await disconnectBtn.click();
     await dlg.waitFor({state:'visible'});
     await page.getByRole('button',{name:'بستن پنجره'}).click();
     await dlg.waitFor({state:'hidden'});
     await page.getByRole('button',{name:'بازگشت به تنظیمات'}).click();
    }
   }
   await page.getByRole('button',{name:/ظاهر و تم/}).click();
   await page.getByRole('button',{name:'بنفش',exact:true}).click();
   assert.equal(await page.locator('html').getAttribute('data-theme'),'violet');
   await nav.getByRole('button',{name:'تقویم',exact:true}).click();
   if(width<768){
    const filter=page.locator('.calendar-panel>.person-filters');await filter.waitFor({state:'visible'});
    await page.waitForFunction(()=>{const filter=document.querySelector('.calendar-panel>.person-filters'),panel=document.querySelector('.calendar-panel');return !!filter&&!!panel&&filter.getBoundingClientRect().width>0&&panel.getBoundingClientRect().width>0});
    const {box,panel}=await page.evaluate(()=>({box:document.querySelector('.calendar-panel>.person-filters').getBoundingClientRect().toJSON(),panel:document.querySelector('.calendar-panel').getBoundingClientRect().toJSON()}));
    assert.ok(Math.abs((box.x+box.width/2)-(panel.x+panel.width/2))<=1,`centered calendar filter ${width}`);
    assert.ok(box.width<panel.width*.85,`compact calendar filter ${width}`);
   }
   await page.getByRole('button',{name:'ماه',exact:true}).click();
   assert.equal(await page.locator('.cycle-dots .period').count()>0,couple,'cycle marker only on opted-in account');
   await nav.getByRole('button',{name:'روز من',exact:true}).click();
   if(await page.locator('.fab').isVisible())await page.locator('.fab').click();else await page.locator('.sidebar').getByRole('button',{name:'رویداد جدید',exact:true}).click();
   await page.locator('dialog').waitFor({state:'visible'});
   if(!active)assert.ok(!/پارتنر|دونفره/.test(await page.locator('dialog').innerText()));
   assert.ok(await page.locator('dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),`modal overflow ${width}`);
   const shown=page.locator('dialog.event-sheet');
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.event-sheet')).opacity==='1');
   if(process.env.ROOZ_FORM_SCREENSHOT_DIR&&[375,1366].includes(width)){
    await page.screenshot({path:process.env.ROOZ_FORM_SCREENSHOT_DIR+'/'+width+'-'+(active?'couple':'solo')+'.png',animations:'disabled'});
   }
   assert.equal(await shown.locator('.event-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'content fits '+width);
   assert.equal(await shown.locator('.quick-entry button').innerText(),'پرکردن فرم');
   assert.match(await shown.locator('.event-title-field').innerText(),/عنوان رویداد/);
   const dateTrigger=shown.getByRole('button',{name:'تاریخ رویداد'});
   const startTrigger=shown.getByRole('button',{name:'ساعت شروع'});
   const endTrigger=shown.getByRole('button',{name:'ساعت پایان'});
   const [dateBox,startBox,endBox]=await Promise.all([dateTrigger.boundingBox(),startTrigger.boundingBox(),endTrigger.boundingBox()]);
   assert.ok(dateBox.width>=startBox.width+endBox.width,'full-width date, two time columns at '+width);
   assert.ok(dateBox.y<startBox.y&&Math.abs(startBox.y-endBox.y)<2,'times share a row after the date');
   assert.ok([dateBox,startBox,endBox].every(b=>b.height>=44),'accessible picker targets');
   assert.ok((await shown.locator('.event-when .date-hint').innerText()).trim());
   if(width===390&&active){
    const sheet=page.locator('.event-sheet');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.event-sheet')).opacity==='1');
    assert.ok((await sheet.boundingBox()).height<680);
    assert.equal(await sheet.locator('.event-when .rooz-picker-trigger').count(),3);
    assert.equal(await sheet.locator('details.event-options').count(),0,'event details are not collapsible');
    assert.equal(await sheet.locator('.event-options select').isVisible(),true);
    assert.equal(await sheet.locator('.event-options textarea').isVisible(),true);
    assert.equal(await sheet.locator('.event-palette button').count(),15);
    const head=sheet.locator('.modal-head');
    const original=await page.locator('html').evaluate(el=>({...el.dataset}));
    for(const theme of ['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light']){
     for(const appearance of ['normal','glass']){
      const seamless=await head.evaluate((el,state)=>{
       Object.assign(document.documentElement.dataset,state);
       const css=getComputedStyle(el);
       return css.backgroundColor==='rgba(0, 0, 0, 0)'&&css.backgroundImage==='none'&&css.boxShadow==='none'&&css.borderBottomWidth==='0px'&&
        [...el.querySelectorAll('button')].every(button=>button.offsetHeight>=44&&button.offsetWidth>=44);
      },{theme,appearance});
      assert.ok(seamless,theme+' '+appearance+' header and touch targets');
     }
    }
    await page.locator('html').evaluate((el,state)=>Object.assign(el.dataset,state),original);
    // Mobile keyboards can leave the layout viewport at its original height.
    await page.evaluate(()=>{
     Object.defineProperty(window.visualViewport,'height',{configurable:true,value:390});
     window.visualViewport.dispatchEvent(new Event('resize'));
    });
    const keyboardSheet=await sheet.boundingBox();
    assert.ok(keyboardSheet.y>=0&&keyboardSheet.y+keyboardSheet.height<=390);
    await page.evaluate(()=>{
     delete window.visualViewport.height;
     window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.setViewportSize({width,height:450});
    const body=sheet.locator('.event-content');
    const top=(await head.boundingBox()).y;
    await body.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert.ok(await body.evaluate(el=>el.scrollTop>0));
    assert.ok(Math.abs((await head.boundingBox()).y-top)<1,'scroll keeps header in place');
    await page.setViewportSize({width,height:950});
    const extras=sheet.locator('section.event-options');
    assert.match(await extras.getByRole('heading').innerText(),/دسته‌بندی، رنگ و یادداشت/);
    assert.equal(await extras.locator('summary').count(),0,'no expansion control is required');
    assert.equal(await extras.locator('select').isVisible(),true);
    assert.equal(await extras.locator('textarea').isVisible(),true);
    await sheet.locator('.event-repeat select').selectOption('weekly');
    assert.match(await sheet.locator('.event-repeat option:checked').innerText(),/هفتگی/);
    assert.ok(await sheet.locator('.event-schedule select').last().isVisible());
    const title=sheet.getByLabel('عنوان رویداد',{exact:true});
    const save=sheet.getByRole('button',{name:'ذخیره رویداد'});
    assert.ok(await save.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    const visibility=sheet.locator('#event-partner-visibility');
    const submissions=[];
    await page.route('**/api/calendar',route=>{
     if(route.request().method()!=='POST')return route.fallback();
     submissions.push(route.request().postDataJSON().event);
     return route.fulfill({status:409,json:{error:'دوباره تلاش کن'}});
    });
    await title.fill('تمرین');
    assert.equal(await visibility.inputValue(),'');
    await save.click();
    await sheet.locator('#event-visibility-error').waitFor();
    assert.equal(await visibility.getAttribute('aria-invalid'),'true');
    assert.ok(await visibility.evaluate(el=>el===document.activeElement));
    assert.equal(submissions.length,0,'an explicit visibility decision is required');
    for(const choice of ['busy','details']){
     await visibility.selectOption(choice);
     await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/calendar')&&r.request().method()==='POST'),save.click()]);
     await sheet.getByRole('alert').waitFor();
     assert.equal(submissions.at(-1).visibility,choice);
     assert.equal(submissions.at(-1).shared,false);
    }
    await page.unroute('**/api/calendar');
    await sheet.getByRole('button',{name:/دونفره · با دعوت/}).click();
    const sentence=sheet.getByLabel('جملهٔ رویداد');
    await sentence.fill('فردا ساعت ۱۸ تا ۲۰ پیاده‌روی');
    await sentence.press('Enter');
    assert.match(await title.inputValue(),/پیاده/);
    assert.equal(await sheet.getByRole('button',{name:/دونفره · با دعوت/}).getAttribute('aria-pressed'),'true');
    const allDay=sheet.getByLabel('رویداد تمام‌روز');
    await allDay.check();await allDay.uncheck();
    const start=sheet.getByRole('button',{name:'ساعت شروع'});
    assert.equal(await start.innerText(),'۱۸:۰۰');
    await start.click();
    await page.locator('.rooz-picker input').fill('1700');
    await page.locator('.rooz-picker').getByRole('button',{name:'تأیید'}).click();
    assert.equal(await sheet.getByRole('button',{name:'ساعت پایان'}).innerText(),'۱۹:۰۰');
    await title.fill('');
    await save.click();
    assert.equal(await title.getAttribute('aria-invalid'),'true');
    assert.match(await sheet.locator('#'+await title.getAttribute('aria-describedby')).innerText(),/عنوان رویداد را وارد کن/);
    assert.ok(await title.evaluate(el=>el===document.activeElement));
    await title.fill('پیاده‌روی');
    let payload;
    await page.route('**/api/calendar',route=>{
     payload=route.request().postDataJSON();
     return route.fulfill({status:409,json:{error:'دوباره تلاش کن'}});
    });
    await save.click();
    await sheet.getByRole('alert').waitFor();
    assert.equal(payload.event.repeat_rule,'weekly');
    assert.equal(payload.event.shared,true);
    assert.equal(payload.event.google_sync,false);
    assert.equal(await title.inputValue(),'پیاده‌روی');
    await page.unroute('**/api/calendar');
   }
   await page.getByRole('button',{name:'انصراف از رویداد'}).click();
   await page.waitForFunction(()=>!document.querySelector('dialog').open);
   if(width===375){await page.screenshot({path:dir+`/${active?'couple':'solo'}-375.png`,fullPage:true})}
   active=!active;
   if(width>=768)await page.getByRole('button',{name:'همگام‌سازی',exact:true}).click();
   else await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await nav.getByRole('button',{name:active?'زمان ما':'زمان من',exact:!active}).waitFor({state:'attached'});
   assert.deepEqual(errors,[]);await collectCoverage();await page.close();
  }
 }
 console.log('PASS: '+checks+' rendered Solo/Couple page-width combinations, event dialogs, theme selection and live membership transitions');
 console.log('Screenshots: '+dir);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
