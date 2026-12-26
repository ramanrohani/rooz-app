// Synthetic API fixtures only. Run with Playwright and CHROMIUM_PATH if needed.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
const engine=createRequire(import.meta.url)('playwright')[process.env.BROWSER||'chromium'];
const dir=mkdtempSync(tmpdir()+'/rooz-cycle-ui-');
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js'});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,checks=0;
try{
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:{}),...(process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const width of [375,390])for(const female of [false,true])for(const couple of [false,true]){
  const page=await browser.newPage({viewport:{width,height:812},isMobile:true,hasTouch:true});page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let shared=couple,consent=couple,delayNext=false,release,delayCalendar=false,releaseCalendar,failCalendar=false;
  const task=(i)=>({id:'synthetic-'+i,title:'کار آزمایشی '+i,done:0,revision:1,reminder_count:0});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
  const start=new Date(Date.parse(today+'T00:00:00Z')-8*86400000).toISOString().slice(0,10);
  const cycle={gender:female?'female':'male',notifications:false,sharing:false,days:[],settings:{enabled:female,show_dots:true,cycle_length:28,period_length:5},logs:female?[{id:'synthetic',start_date:start,end_date:'',start_only:1,symptoms:[],flow:'',mood:''}]:[]};
  const summary={phase:'fertile',next:{kind:'ovulation',date:today,days:0},marks:{},period:null,ovulation:today,activeDay:null};
  await page.route('**/api/**',async route=>{
   const url=route.request().url();let json;
   if(url.includes('/api/calendar')&&route.request().method()==='POST'&&route.request().postDataJSON().action==='disconnect'){shared=false;return route.fulfill({json:{ok:true}})}
   if(url.includes('/api/calendar')&&failCalendar)return route.abort();
   if(url.includes('view=partner')){json=consent?summary:null;if(delayNext){delayNext=false;await new Promise(r=>release=r)}}
   else if(url.includes('/api/cycle')){
    if(route.request().method()==='POST'){
     const body=route.request().postDataJSON();
     if(body.action==='finish')cycle.logs[0].end_date=body.end_date;
     if(body.action==='start')cycle.logs.unshift({id:'started-again',start_date:body.start_date,end_date:'',start_only:1,symptoms:[],flow:'',mood:''});
    }
    assert.equal(route.request().headers()['x-rooz-account'],'a');
    json=route.request().method()==='POST'?{ok:true}:cycle;
   }
   else if(url.includes('telegram'))json={configured:false,connected:false};
   else json={me:'a',cycleEligible:female,couple:shared?'pair':null,members:[{id:'a',slot:1,name:'من',available_start:'09:00',available_end:'22:00'},...(shared?[{id:'b',slot:2,name:'همراه',available_start:'09:00',available_end:'22:00'}]:[])],events:[],tasks:Array.from({length:20},(_,i)=>({...task(i),created_by:'a',assignee:'a',due:''})),personal_tasks:Array.from({length:12},(_,i)=>task(i)),milestones:[],comments:[],moods:[],preferences:[]};
   if(url.includes('/api/calendar')&&delayCalendar){delayCalendar=false;await new Promise(r=>releaseCalendar=r)}
   try{await route.fulfill({json})}catch{/* Deliberately aborted stale request. */}
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.loading').waitFor({state:'hidden'});
  const nav=page.locator('.bottom-nav');
  // Enter the short board from the bottom of the tall settings page.
  await page.locator('.header-settings').click();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await nav.getByRole('button',{name:'کارها',exact:true}).click();
  const selector=await page.locator('.board-tabs').boundingBox();
  assert.ok(selector.y>=-1&&selector.y+selector.height<=755,`board selector visible after tall tab: ${width} ${female} ${couple}`);
  const bar=await nav.boundingBox();
  assert.equal(await page.getByLabel('تعداد یادآوری').isVisible(),false);
  await page.getByRole('button',{name:'یادآوری کار',exact:true}).click();
  const geometry=()=>page.locator('form.task-compose').evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}));
  const off=await geometry();
  for(const count of ['1','0','3','0']){
   await page.getByLabel('تعداد یادآوری').selectOption(count);
   const form=await geometry();assert.equal(form.width,off.width,'reminder does not change form width');if(count==='0')assert.equal(form.height,off.height,'reminder off restores natural height');
   assert.equal((await nav.boundingBox()).y,bar.y,'fixed nav');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');checks++;
  }
  await page.locator('.task-list .task-card').last().scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(()=>scrollY>0),'personal task list uses the document scroller');
  if(process.env.BROWSER==='webkit')await page.evaluate(()=>window.scrollBy(0,-300));else await page.mouse.wheel(0,-300);await page.waitForTimeout(100);
  await page.locator('.board-tabs').scrollIntoViewIfNeeded();
  if(couple){
   await page.getByRole('button',{name:'کارهای مشترک',exact:true}).click();
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await page.getByRole('button',{name:'کارهای شخصی',exact:true}).click();
   const rect=await page.locator('.board-tabs').boundingBox();assert.ok(rect.y>=-1&&rect.y+rect.height<755,'subtab selector stays usable');
   await nav.getByRole('button',{name:'زمان ما',exact:true}).click();await page.locator('.partner-cycle-card strong').waitFor();
   assert.match(await page.locator('.partner-cycle-card').innerText(),/امروز.*تخمک/,'partner card independent of viewer gender');
   // A stale permitted request must never replace a newer revocation response.
   delayNext=true;await page.evaluate(()=>dispatchEvent(new Event('focus')));
   assert.equal(await page.locator('.partner-cycle-card strong').count(),1,'revalidation retains the consented card without flicker');
   for(let attempt=0;!release&&attempt<700;attempt++)await new Promise(r=>setTimeout(r,10));assert.ok(release,'partner revalidation started');consent=false;
   await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.locator('.partner-cycle-card').waitFor({state:'detached'});
   release();await page.waitForTimeout(100);assert.equal(await page.locator('.partner-cycle-card strong').count(),0);
   if(width===375){
    await page.locator('.header-settings').click();delayCalendar=true;await page.evaluate(()=>dispatchEvent(new Event('focus')));
    for(let attempt=0;!releaseCalendar&&attempt<700;attempt++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseCalendar,'calendar revalidation started');
    await page.getByRole('button',{name:/مدیریت پارتنر/}).click();
    await page.getByRole('button',{name:'قطع ارتباط',exact:true}).click();
    await page.getByRole('button',{name:'تأیید قطع ارتباط',exact:true}).click();
    await nav.getByRole('button',{name:'زمان من',exact:true}).waitFor();
    const failedRefresh=page.waitForEvent('requestfailed',{predicate:request=>request.method()==='GET'&&new URL(request.url()).pathname==='/api/calendar'});
    failCalendar=true;releaseCalendar();
    await failedRefresh;
    const status=(text)=>page.getByRole('status').filter({hasText:text});
    await status('برای دیدن یا مدیریت اتصال پارتنر به اینترنت وصل شو.').waitFor();
    assert.equal(await status('هنوز پارتنری متصل نیست.').count(),0,'failed refresh must not show an unverified relationship status');
    assert.equal(await page.locator('.couple-settings').count(),0,'offline partner controls stay hidden');
    assert.equal(await page.getByRole('button',{name:'قطع ارتباط',exact:true}).count(),0,'relationship controls are unavailable offline');
    assert.equal(await nav.getByRole('button',{name:'زمان ما',exact:true}).count(),0,'stale in-flight calendar cannot restore a disconnected pair');
    assert.equal(await page.locator('.partner-cycle-card').count(),0,'partner cycle remains hidden after failed refresh');
    failCalendar=false;await page.evaluate(()=>dispatchEvent(new Event('focus')));
    await status('هنوز پارتنری متصل نیست.').waitFor();
    assert.equal(await status('برای دیدن یا مدیریت اتصال پارتنر به اینترنت وصل شو.').count(),0,'verified reconnect restores the online settings state');
    assert.equal(await nav.getByRole('button',{name:'زمان ما',exact:true}).count(),0,'fresh reconnect confirms that the pair is still disconnected');
   }else{shared=false;await page.evaluate(()=>dispatchEvent(new Event('focus')));await nav.getByRole('button',{name:'زمان من',exact:true}).waitFor()}
   assert.equal(await page.locator('.partner-cycle-card').count(),0);
  }
  if(female){
   await nav.getByRole('button',{name:'چرخه من',exact:true}).click();await page.locator('.cycle-clock svg').waitFor();
   assert.equal(await page.getByRole('button',{name:/^پریودم (شروع شد|تموم شد)$/}).count(),1,'exactly one primary period action exists');
   assert.equal(await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).count(),1,'persisted open period keeps the end action after predicted duration');
   assert.equal(await page.getByText('ثبت پایان واقعی پریود (اختیاری)',{exact:true}).count(),0,'the separate period-end disclosure is removed');
   const periodActionBefore=await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).evaluate(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y+scrollY}));
   await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'تأیید پایان پریود',exact:true}).count(),1,'the shared form opens for ending');
   await page.getByRole('button',{name:'تأیید پایان پریود',exact:true}).click();
   await page.getByRole('button',{name:'پریودم شروع شد',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:/^پریودم (شروع شد|تموم شد)$/}).count(),1,'successful end restores the same unified action');
   const periodActionAfterEnd=await page.getByRole('button',{name:'پریودم شروع شد',exact:true}).evaluate(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y+scrollY}));
   assert.ok(Math.abs(periodActionBefore.x-periodActionAfterEnd.x)<1&&Math.abs(periodActionBefore.y-periodActionAfterEnd.y)<1,'period action keeps its location after ending');
   await page.getByRole('button',{name:'پریودم شروع شد',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'تأیید شروع پریود',exact:true}).count(),1,'the shared form opens for starting');
   await page.getByRole('button',{name:'تأیید شروع پریود',exact:true}).click();
   await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:/^پریودم (شروع شد|تموم شد)$/}).count(),1,'successful start restores the same unified action');
   const periodActionAfterStart=await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).evaluate(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y+scrollY}));
   assert.ok(Math.abs(periodActionAfterEnd.x-periodActionAfterStart.x)<1&&Math.abs(periodActionAfterEnd.y-periodActionAfterStart.y)<1,'period action keeps its location after starting');
   await page.reload();
   await nav.getByRole('button',{name:'چرخه من',exact:true}).click();
   await page.getByRole('button',{name:'پریودم تموم شد',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:/^پریودم (شروع شد|تموم شد)$/}).count(),1,'active state persists after reload');
   assert.equal(await page.locator('.cycle-arc').count(),28);assert.equal(await page.locator('.today-marker').count(),1);
   assert.match(await page.locator('.clock-countdown').innerText(),/پریود/);assert.match(await page.locator('.clock-countdown').innerText(),/تخمک/);assert.equal(await page.locator('.forecast-cards time[datetime]').count(),1,'only a supported forecast has a date after a new observation');assert.match(await page.locator('.forecast-cards').innerText(),/تخمین قابل اتکا در دسترس نیست/);assert.match(await page.locator('.cycle-phase').innerText(),/پریود ثبت‌شده/);
   assert.equal(await page.locator('.cycle-clock').evaluate(el=>getComputedStyle(el).animationIterationCount),'1');
   assert.equal(await page.locator('.cycle-arc').first().evaluate(el=>getComputedStyle(el).animationName),'cycle-arc-in');
   await page.waitForTimeout(800);await page.screenshot({path:dir+`/clock-${width}.png`,fullPage:true});
   cycle.logs[0].start_date=today;await page.locator('.header-settings').click();await nav.getByRole('button',{name:'چرخه من',exact:true}).click();
   await page.getByText(/روز ۱ پریود/).waitFor();
   if(shared){await page.getByText('تنظیمات و حریم خصوصی',{exact:true}).click();assert.equal(await page.getByRole('switch',{name:'نمایش چرخه به پارتنر'}).isChecked(),false,'sharing defaults off');}
  }
  await nav.getByRole('button',{name:'روز من',exact:true}).click();await page.locator('.fab').click();
  const dialog=page.locator('dialog');await page.waitForFunction(()=>document.querySelector('dialog').dataset.motion==='open');
  assert.ok(await dialog.evaluate(el=>parseFloat(getComputedStyle(el).transitionDuration)>0),'opening uses a real transition');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('dialog')).opacity==='1');
  await page.getByLabel('عنوان رویداد',{exact:true}).fill('متن آزمایشی');
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).opacity),'1','typing never restarts motion');
  await page.setViewportSize({width,height:480});await page.getByRole('button',{name:'ذخیره رویداد',exact:true}).scrollIntoViewIfNeeded();
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'keyboard-sized sheet fits');
  await page.setViewportSize({width,height:812});
  // Observe the native exit lifecycle before the actual Cancel gesture. The
  // click/actionability round trip can finish after the real .29s transition
  // or its 340ms safety close, so a later instantaneous open check is racy.
  await dialog.evaluate(el=>{
   const style=getComputedStyle(el),list=value=>value.split(',').map(part=>part.trim());
   const properties=list(style.transitionProperty),durations=list(style.transitionDuration),delays=list(style.transitionDelay);
   const ms=value=>parseFloat(value)*(value.endsWith('ms')?1:1000);
   const opacityIndex=properties.lastIndexOf('opacity')>=0?properties.lastIndexOf('opacity'):properties.lastIndexOf('all');
   const duration=opacityIndex>=0?ms(durations[opacityIndex%durations.length]):0;
   const delay=opacityIndex>=0?ms(delays[opacityIndex%delays.length]):0;
   const events=[];
   const mark=(kind,details={})=>events.push({kind,t:performance.now(),open:el.open,motion:el.dataset.motion??null,fixed:document.body.style.position==='fixed',...details});
   const click=event=>{if(event.target.closest?.('.cancel-event'))mark('cancel-click',{trusted:event.isTrusted})};
   const transition=event=>{if(event.target===el&&event.propertyName==='opacity')mark(event.type,{trusted:event.isTrusted,elapsed:event.elapsedTime,pseudo:event.pseudoElement})};
   const close=event=>mark('close',{trusted:event.isTrusted});
   const observer=new MutationObserver(records=>{
    if(records.some(record=>record.attributeName==='data-motion')&&el.dataset.motion==='closed'&&el.open){
     const animating=typeof el.getAnimations==='function'&&el.getAnimations().some(animation=>animation.transitionProperty==='opacity'&&animation.playState!=='finished');
     mark('closing',{animating});
    }
    if(records.some(record=>record.attributeName==='open')&&!el.open)mark('open-removed');
   });
   observer.observe(el,{attributes:true,attributeFilter:['data-motion','open']});
   el.addEventListener('click',click,true);
   el.addEventListener('transitionrun',transition,true);
   el.addEventListener('transitionstart',transition,true);
   el.addEventListener('transitionend',transition,true);
   el.addEventListener('close',close,true);
   // Observe, without changing, the native 340ms fallback used by this
   // dialog hook. MutationObserver itself can be delivered after the CSS
   // clock started, so its sample cannot measure the safety timer's age.
   const nativeTimer=window.setTimeout;let timerId=0;
   const tracedTimer=function(callback,delay,...args){
    if(typeof callback!=='function'||delay!==340||!el.open||el.dataset.motion!=='closed'||!events.some(event=>event.kind==='cancel-click'&&event.trusted))return nativeTimer.call(window,callback,delay,...args);
    const id=++timerId;mark('fallback-scheduled',{id,delay});
    return nativeTimer.call(window,function(...values){
     mark('fallback-fired',{id});const wasOpen=el.open;
     try{return callback.apply(this,values)}finally{mark('fallback-returned',{id,closedByCallback:wasOpen&&!el.open})}
    },delay,...args);
   };
   window.setTimeout=tracedTimer;
   window.__cycleExitEvidence={duration,delay,events,cleanup(){
    if(window.setTimeout===tracedTimer)window.setTimeout=nativeTimer;
    observer.disconnect();el.removeEventListener('click',click,true);
    for(const name of ['transitionrun','transitionstart','transitionend'])el.removeEventListener(name,transition,true);
    el.removeEventListener('close',close,true);
   }};
  });
  await page.getByRole('button',{name:'انصراف از رویداد'}).click();
  await page.waitForFunction(()=>!document.querySelector('dialog').open&&window.__cycleExitEvidence.events.some(event=>event.kind==='close'));
  const exit=await page.evaluate(()=>{
   const {duration,delay,events,cleanup}=window.__cycleExitEvidence;cleanup();delete window.__cycleExitEvidence;
   return {duration,delay,events};
  });
  const gesture=exit.events.find(event=>event.kind==='cancel-click');
  const closing=exit.events.find(event=>event.kind==='closing');
  const liveTransition=exit.events.find(event=>['transitionrun','transitionstart'].includes(event.kind)&&event.trusted&&event.open&&event.fixed&&event.motion==='closed');
  const removed=exit.events.find(event=>event.kind==='open-removed');
  const closed=exit.events.find(event=>event.kind==='close');
  assert.ok(gesture?.trusted&&gesture.open&&gesture.fixed&&gesture.motion==='open','actual Cancel starts from the retained native top layer');
  assert.ok(exit.duration>0&&closing?.open&&closing.fixed&&(!!liveTransition||closing.animating),'exit retains native dialog and scroll lock during a real opacity transition: '+JSON.stringify(exit));
  const completed=exit.events.find((event,index)=>event.kind==='transitionend'&&event.trusted&&event.open&&event.fixed&&event.motion==='closed'&&event.elapsed*1000>=exit.duration-1&&event.t<=removed?.t&&exit.events.slice(0,index).some(start=>['transitionrun','transitionstart'].includes(start.kind)&&start.trusted&&start.open&&start.fixed&&start.motion==='closed'&&start.pseudo===event.pseudo));
  const fallback=exit.events.find(event=>event.kind==='fallback-returned'&&event.closedByCallback);
  const scheduled=exit.events.find(event=>event.kind==='fallback-scheduled'&&event.id===fallback?.id);
  const fired=exit.events.find(event=>event.kind==='fallback-fired'&&event.id===fallback?.id);
  const completeFallback=scheduled?.delay===340&&fired?.open&&fired.fixed&&fired.motion==='closed'&&fired.t>=scheduled.t+scheduled.delay-1&&fallback.t<=removed?.t;
  assert.ok(removed&&!removed.open&&(!!completed||completeFallback),'native removal requires actual completed opacity transition or the elapsed existing fallback: '+JSON.stringify(exit));
  assert.ok(closed?.trusted&&!closed.open&&closed.t>=gesture.t,'actual native close event completes the exit');
  assert.equal(await page.evaluate(()=>document.body.style.position),'','scroll lock released');
  if(process.env.BROWSER!=='webkit')assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('fab')),true,'native focus restored');
  await page.emulateMedia({reducedMotion:'reduce'});await page.locator('.fab').click();await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('dialog').open);
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: '+checks+' reminder transitions at 375/390, male/female Solo/Couple, tall-to-short tabs, consent revocation/race, cycle clock, dialog exit/focus/keyboard/reduced motion');

}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
