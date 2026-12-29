import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

test('calendar membership, month-day semantics and shared modal keyboard boundaries',async t=>{
 const bundle=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import App from './app/calendar-app';createRoot(document.querySelector('#root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 const server=createServer((req,res)=>{
  if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
  const en=req.url==='/?en',lang=en?'en':'fa',dir=en?'ltr':'rtl';
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<!doctype html><html lang="${lang}" dir="${dir}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script></html>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port,wk=process.env.BROWSER==='webkit';
 const browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});t.after(()=>browser.close());
 const person=(id,name,slot)=>({id,name,slot,available_start:'09:00',available_end:'18:00'});
 const calendar={me:'a',couple:'pair',features:['goals','calendar','couple','tasks'],members:[person('a','عضو یک',1),person('b','عضو دو',2)],events:[],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[{theme:'green',calendar:'persian',glassEnabled:false}],goal_sessions:[],syncedAt:new Date().toISOString()};
 for(const [width,en] of [[320,false],[390,false],[1366,true]])await t.test(width+'px '+(en?'English':'Persian'),async v=>{
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tehran',isMobile:width<700,hasTouch:width<700});v.after(()=>context.close());
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(!u.pathname.startsWith('/api/'))return r.continue();
   const result=u.pathname==='/api/calendar'?calendar:u.pathname==='/api/goals'?{goals:[],sessions:[],entries:[],progress:[],suggestions:[],impossible:[]}:u.pathname==='/api/cycle'?null:u.pathname==='/api/notifications'?{history:[],unread:0,preferences:{}}:{ok:true};
   return r.fulfill({json:result});
  });
  const page=await context.newPage();page.setDefaultTimeout(6500);
  await page.goto(origin+(en?'/?en':'/'));await page.waitForFunction(()=>document.querySelector('.sidebar-profile')?.textContent.includes('عضو یک'));
  const nav=page.locator(width<700?'.bottom-nav':'.sidebar nav');
  await v.test('changing member keeps focused button and exposes selected state',async()=>{
   for(const name of ['هردومون','عضو دو','من']){
    const b=page.locator('.person-filters').getByRole('button',{name,exact:true});await b.focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.person-filters button.active')===document.activeElement,{},{timeout:1200});
    assert.equal(await b.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.person-filters [aria-pressed=true]').count(),1);
   }
  });
  await v.test('accessible month dates name both calendars and distinguish today from selection',async()=>{
   await nav.getByRole('button',{name:'تقویم',exact:true}).click();await page.getByRole('button',{name:'ماه',exact:true}).click();
   const cells=page.locator('.month-grid'),date=page.locator('.month-day.is-today');
   for(const mode of ['persian','gregory']){
    await page.locator('.calendar-system').selectOption(mode);
    assert.equal(await date.getAttribute('aria-current'),'date');
    const name=await date.ariaSnapshot();
    assert.match(name,en?/Persian calendar:/:/شمسی:/);assert.match(name,en?/Gregorian calendar:/:/میلادی:/);
    assert.match(name,en?/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/:/شنبه|یکشنبه|دوشنبه|سه‌شنبه|چهارشنبه|پنجشنبه|جمعه/);
   }
   const other=cells.locator('button:not(.is-today):not(.outside)').first();await other.click();
   assert.equal(await other.getAttribute('aria-pressed'),'true');assert.equal(await date.getAttribute('aria-pressed'),'false');assert.equal(await date.getAttribute('aria-current'),'date');assert.equal(await other.getAttribute('aria-current'),null);
   assert.equal(await cells.locator('[aria-pressed=true]').count(),1);
  });
  await v.test('Tab wraps in both directions; nested picker closes alone; Escape restores opener',async()=>{
   await nav.getByRole('button',{name:'هدف‌های من',exact:true}).click();const trigger=page.getByRole('button',{name:'هدف جدید',exact:true});await trigger.focus();await page.keyboard.press('Enter');
   const modal=page.locator('.goal-dialog[role=dialog]');await modal.waitFor();const first=modal.locator('button').first(),last=modal.getByRole('button',{name:'ذخیره هدف',exact:true});
   assert.equal(await nav.evaluate(el=>!!el.closest('[inert]')),true);
   await first.focus();await page.keyboard.press('Shift+Tab');assert.equal(await last.evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('Tab');assert.equal(await first.evaluate(el=>el===document.activeElement),true);
   await nav.locator('button').first().evaluate(el=>el.focus());assert.equal(await first.evaluate(el=>el===document.activeElement),true);
   const picker=modal.locator('.rooz-picker-trigger').first();await picker.click();await page.locator('dialog.rooz-picker[open]').waitFor();
   await page.keyboard.press('Escape');await page.locator('dialog.rooz-picker[open]').waitFor({state:'detached'});assert.equal(await modal.isVisible(),true);assert.equal(await picker.evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
   assert.equal(await nav.evaluate(el=>!!el.closest('[inert]')),false);
   // The existing backdrop action is discoverable by name, yet stays out of
   // the keyboard tab order. A genuine click dismisses and restores focus.
   await trigger.press('Enter');await modal.waitFor();
   const dismiss=page.getByRole('button',{name:'بستن پنجره',exact:true});
   assert.equal(await dismiss.getAttribute('tabindex'),'-1');
   await dismiss.click({position:{x:4,y:4}});await modal.waitFor({state:'detached'});
   assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
   assert.equal(await nav.evaluate(el=>!!el.closest('[inert]')),false);
  });
 });
});
