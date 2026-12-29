import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

// Fixed Saturday in Tehran: the next week begins January 2. All requests
// use synthetic fixtures in a loopback app; external requests are blocked.
const today='2026-12-26',nextWeek='2027-01-02',fixed=new Date('2026-12-26T05:00:00Z');
const member=(id,name,slot)=>({id,name,slot,available_start:'09:00',available_end:'18:00'});
const known={id:'known',owner_id:'a',date:today,start:'10:00',end:'11:00',title:'برنامه شناخته‌شده',notes:'',shared:true,visibility:'details',invitation_status:'accepted',category:'personal',color:'#baa6da',revision:1,repeat_rule:'none'};
const unsupported=(id,date,fields={})=>({...known,id,date,title:'الگوی ناشناخته '+id,repeat_rule:'none',recurrence_unsupported:true,...fields});
const unknown=/الگوی بعضی برنامه‌های تکراری/;

test('unassessable recurrence never appears as free availability in the rendered timeline, shared time or smart planner',async t=>{
 const bundle=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import App from './app/calendar-app';createRoot(document.querySelector('#root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 const server=createServer((req,res)=>{
  if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<!doctype html><html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script></html>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port,wk=process.env.BROWSER==='webkit';
 const browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});t.after(()=>browser.close());
 for(const width of [375,1366])for(const scope of ['today','nextWeek'])await t.test(width+'px '+scope,async v=>{
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tehran',isMobile:width<700,hasTouch:width<700});v.after(()=>context.close());
  const page=await context.newPage();page.setDefaultTimeout(8000);await page.clock.setFixedTime(fixed);
  const errors=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
  const rows=[known,unsupported('opaque',scope==='today'?today:nextWeek),unsupported('transparent','2026-12-01',{transparency:'transparent'}),unsupported('declined','2026-12-01',{invitation_status:'declined'})];
  const calendar={me:'a',couple:'pair',features:['calendar','couple','free-time','tasks','goals'],members:[member('a','الف',1),member('b','ب',2)],events:rows,tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[{theme:'green',calendar:'persian',glassEnabled:false}],goal_sessions:[],syncedAt:fixed.toISOString()};
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(!u.pathname.startsWith('/api/'))return r.continue();
   if(r.request().method()!=='GET'){writes.push(u.pathname);return r.fulfill({status:400,json:{error:'Fixture is read-only'}})}
   const result=u.pathname==='/api/calendar'?calendar:u.pathname==='/api/goals'?{goals:[],sessions:[],entries:[],progress:[],suggestions:[],impossible:[]}:u.pathname==='/api/cycle'?null:u.pathname==='/api/notifications'?{history:[],unread:0,preferences:{}}:{ok:true};
   return r.fulfill({json:result});
  });
  await page.goto(origin);const timeline=page.locator('.day-timeline'),nav=page.locator(width<700?'.bottom-nav':'.sidebar nav');
  const shared=page.locator('.free-panel'),duration=shared.getByLabel('حداقل مدت زمان مشترک'),planner=page.locator('.smart-card');
  const todayHealthy=scope==='nextWeek';
  await page.locator('.event-list .event-card').filter({hasText:known.title}).first().waitFor();
  const assertTimelineUnknown=async()=>{
   await timeline.getByRole('status').filter({hasText:unknown}).waitFor();
   assert.equal(await timeline.locator('.timeline-track,.timeline-available,.timeline-busy').count(),0,'Uncertain data never implies empty/free slots');
  };
  const assertSharedUnknown=async()=>{
   await shared.getByText(unknown).waitFor();assert.equal(await shared.locator('.free-slots button').count(),0);
   assert.doesNotMatch(await shared.innerText(),/بازه‌ای با این مدت پیدا نشد/);
  };
  if(todayHealthy){
   await page.locator('.together-bottom').getByText('بازهٔ بدون برنامهٔ ثبت‌شده پیدا شد',{exact:true}).waitFor();
   const track=timeline.getByRole('group',{name:'زمان‌بندی الف',exact:true});
   await track.getByRole('button',{name:new RegExp(known.title)}).waitFor();
   assert.equal(await timeline.getByText(unknown).count(),0);
  }else{
   await page.locator('.together-bottom').getByText('زمان آزاد این روز قابل بررسی نیست',{exact:true}).waitFor();
   await assertTimelineUnknown();
  }
  await nav.getByRole('button',{name:'زمان ما',exact:true}).click();
  await duration.selectOption('30');
  if(todayHealthy){
   await shared.locator('.free-slots button').first().waitFor();
   assert.deepEqual(await shared.locator('.free-slots bdi').allTextContents(),['09:00 — 10:00','11:00 — 18:00']);
   await duration.selectOption('120');
   assert.deepEqual(await shared.locator('.free-slots bdi').allTextContents(),['11:00 — 18:00']);
   await timeline.getByRole('group',{name:'زمان‌بندی الف',exact:true}).getByRole('button',{name:new RegExp(known.title)}).waitFor();
  }else{
   await assertSharedUnknown();await assertTimelineUnknown();await duration.selectOption('120');await assertSharedUnknown();
  }
  await page.locator('.event-card').filter({hasText:known.title}).first().waitFor();
  const plannerQuery=async text=>{await planner.getByLabel('درخواست زمان مشترک').fill(text);await planner.getByRole('button',{name:'پیدا کن'}).click()};
  await plannerQuery('این هفته ۲ ساعت');
  if(todayHealthy){
   await planner.locator('.free-slots button').first().waitFor();
   assert.match(await planner.locator('.free-slots button').first().innerText(),/11:00.*13:00/s);
  }else{
   await planner.getByRole('status').filter({hasText:unknown}).waitFor();assert.equal(await planner.locator('.free-slots button').count(),0);
  }
  await planner.getByLabel('درخواست زمان مشترک').fill('هفته آینده ۲ ساعت');
  assert.equal(await planner.locator('.free-slots button').count(),0,'Editing query must clear previous suggestions before search');
  await planner.getByRole('button',{name:'پیدا کن'}).click();await planner.getByRole('status').filter({hasText:unknown}).waitFor();assert.equal(await planner.locator('.free-slots button').count(),0);
  if(todayHealthy){
   // The future unsupported event may occur next week but does not poison today.
   await page.getByRole('button',{name:'هفته بعد',exact:true}).click();
   await assertSharedUnknown();await assertTimelineUnknown();
   await page.getByRole('button',{name:'هفته قبل',exact:true}).click();
   await shared.locator('.free-slots button').first().waitFor();
   assert.deepEqual(await shared.locator('.free-slots bdi').allTextContents(),['11:00 — 18:00']);
   await plannerQuery('این هفته ۲ ساعت');
   await planner.locator('.free-slots button').first().waitFor();
   // A calendar sync that introduces an unknown recurrence must withdraw
   // already-rendered suggestions even if the user has not resubmitted.
   calendar.events.push(unsupported('newly-synced',today));
   await page.getByRole('button',{name:'همگام‌سازی',exact:true}).click();
   await assertSharedUnknown();await assertTimelineUnknown();
   await planner.getByRole('status').filter({hasText:unknown}).waitFor();
   assert.equal(await planner.locator('.free-slots button').count(),0);
   calendar.events=calendar.events.filter(e=>e.id!=='newly-synced');
   await page.getByRole('button',{name:'همگام‌سازی',exact:true}).click();
   await shared.locator('.free-slots button').first().waitFor();
   await planner.locator('.free-slots button').first().waitFor();
   assert.deepEqual(await shared.locator('.free-slots bdi').allTextContents(),['11:00 — 18:00']);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 });
});
