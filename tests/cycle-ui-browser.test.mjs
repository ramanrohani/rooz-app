// Synthetic API fixtures only. Run with Playwright and CHROMIUM_PATH if needed.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)('playwright');
const dir=mkdtempSync(tmpdir()+'/rooz-cycle-ui-');
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js',plugins:process.env.BOARD_BASELINE?[{name:'baseline',setup(b){b.onLoad({filter:/feature-panels\.tsx$/},()=>({contents:readFileSync('work/baseline-panels.tsx','utf8'),loader:'tsx'}))}}]:[]});
const css=readFileSync('app/globals.css','utf8').replace(/@import[^;]+;/g,'');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,checks=0;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||chromium.executablePath()});
 for(const width of [375,390])for(const female of [false,true])for(const couple of [false,true]){
  const page=await browser.newPage({viewport:{width,height:812}});page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let shared=couple,consent=couple,delayNext=false,release,requestCount=0;
  const task=(i)=>({id:'synthetic-'+i,title:'کار آزمایشی '+i,done:0,revision:1,reminder_count:0});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
  const start=new Date(Date.parse(today+'T00:00:00Z')-8*86400000).toISOString().slice(0,10);
  const cycle={gender:female?'female':'male',notifications:false,sharing:false,days:[],settings:{enabled:female,show_dots:true,cycle_length:28,period_length:5},logs:female?[{id:'synthetic',start_date:start,end_date:'',start_only:1,symptoms:[],flow:'',mood:''}]:[]};
  const summary={phase:'fertile',next:{kind:'ovulation',date:today,days:0},marks:{},period:null,ovulation:today,activeDay:null};
  await page.route('**/api/**',async route=>{
   const url=route.request().url();let json;
   if(url.includes('view=partner')){requestCount++;json=consent?summary:null;if(delayNext){delayNext=false;await new Promise(r=>release=r)}}
   else if(url.includes('/api/cycle'))json=cycle;
   else if(url.includes('telegram'))json={configured:false,connected:false};
   else json={me:'a',cycleEligible:female,couple:shared?'pair':null,members:[{id:'a',slot:1,name:'من',available_start:'09:00',available_end:'22:00'},...(shared?[{id:'b',slot:2,name:'همراه',available_start:'09:00',available_end:'22:00'}]:[])],events:[],tasks:Array.from({length:20},(_,i)=>({...task(i),created_by:'a',assignee:'a',due:''})),personal_tasks:Array.from({length:12},(_,i)=>task(i)),milestones:[],comments:[],moods:[],preferences:[]};
   try{await route.fulfill({json})}catch{/* Deliberately aborted stale request. */}
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.loading').waitFor({state:'hidden'});
  const nav=page.locator('.bottom-nav');
  // Enter the short board from the bottom of the tall settings page.
  await (female?page.locator('.header-settings'):nav.getByRole('button',{name:'تنظیمات',exact:true})).click();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await nav.getByRole('button',{name:'کارها',exact:true}).click();
  const selector=await page.locator('.board-tabs').boundingBox();
  assert.ok(selector.y>=-1&&selector.y+selector.height<=755,`board selector visible after tall tab: ${width} ${female} ${couple}`);
  const bar=await nav.boundingBox();
  const geometry=()=>page.locator('form.feature-card').evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}));
  const off=await geometry();
  for(const count of ['1','0','3','0']){
   await page.getByLabel('تعداد یادآوری').selectOption(count);
   const form=await geometry();assert.equal(form.width,off.width,'reminder does not change form width');if(count==='0')assert.equal(form.height,off.height,'reminder off restores natural height');
   assert.equal((await nav.boundingBox()).y,bar.y,'fixed nav');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');checks++;
  }
  if(couple){
   await page.getByRole('button',{name:'کارهای مشترک',exact:true}).click();
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await page.getByRole('button',{name:'کارهای شخصی',exact:true}).click();
   const rect=await page.locator('.board-tabs').boundingBox();assert.ok(rect.y>=-1&&rect.y+rect.height<755,'subtab selector stays usable');
   await nav.getByRole('button',{name:'زمان ما',exact:true}).click();await page.locator('.partner-cycle-card strong').waitFor();
   assert.match(await page.locator('.partner-cycle-card').innerText(),/امروز.*تخمک/,'partner card independent of viewer gender');
   // A stale permitted request must never replace a newer revocation response.
   delayNext=true;await page.evaluate(()=>dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>!document.querySelector('.partner-cycle-card strong'));
   while(!release)await new Promise(r=>setTimeout(r,10));consent=false;
   await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.getByText(/اطلاعات اشتراک‌گذاری‌شده‌ای در دسترس نیست/).waitFor();
   release();await page.waitForTimeout(100);assert.equal(await page.locator('.partner-cycle-card strong').count(),0);
   shared=false;await page.evaluate(()=>dispatchEvent(new Event('focus')));await nav.getByRole('button',{name:'زمان من',exact:true}).waitFor();assert.equal(await page.locator('.partner-cycle-card').count(),0);
  }
  if(female){
   await nav.getByRole('button',{name:'چرخه من',exact:true}).click();await page.locator('.cycle-clock svg').waitFor();
   assert.equal(await page.locator('.cycle-arc').count(),28);assert.equal(await page.locator('.today-marker').count(),1);
   assert.match(await page.locator('.clock-countdown').innerText(),/باروری/);assert.match(await page.locator('.cycle-phase').innerText(),/سایر روزها/);
   assert.equal(await page.locator('.cycle-clock').evaluate(el=>getComputedStyle(el).animationIterationCount),'1');
   await page.waitForTimeout(320);await page.screenshot({path:dir+`/clock-${width}.png`,fullPage:true});
  }
  await nav.getByRole('button',{name:'روز من',exact:true}).click();await page.locator('.fab').click();
  const dialog=page.locator('dialog');await page.waitForFunction(()=>document.querySelector('dialog').dataset.motion==='open');
  await page.waitForTimeout(330);assert.equal(await dialog.evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.getByLabel('عنوان رویداد',{exact:true}).fill('متن آزمایشی');
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).opacity),'1','typing never restarts motion');
  await page.setViewportSize({width,height:480});await page.getByRole('button',{name:'ذخیره رویداد',exact:true}).scrollIntoViewIfNeeded();
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'keyboard-sized sheet fits');
  await page.setViewportSize({width,height:812});
  await page.getByRole('button',{name:'انصراف از رویداد'}).click();
  assert.equal(await dialog.evaluate(el=>el.open),true,'exit retains native dialog');
  await page.waitForFunction(()=>!document.querySelector('dialog').open);
  assert.equal(await page.evaluate(()=>document.body.style.position),'','scroll lock released');
  assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('fab')),true,'native focus restored');
  await page.emulateMedia({reducedMotion:'reduce'});await page.locator('.fab').click();await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('dialog').open);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: '+checks+' reminder transitions at 375/390, male/female Solo/Couple, tall-to-short tabs, consent revocation/race, cycle clock, dialog exit/focus/keyboard/reduced motion');
 console.log('Synthetic screenshots: '+dir);
}finally{await browser?.close();server.close()}
