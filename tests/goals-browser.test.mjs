import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
const engine=createRequire(import.meta.url)('playwright')[process.env.BROWSER||'chromium'];
const dir=mkdtempSync(tmpdir()+'/rooz-goals-ui-');
const screenshots='docs/ui-ux-stabilization-screenshots';mkdirSync(screenshots,{recursive:true});
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Goals from './app/goals';createRoot(document.getElementById('root')).render(<Goals me='a' couple={null} hasPartner={false}/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js'});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:{}),...(process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const width of [375,390,430]){
  const page=await browser.newPage({viewport:{width,height:812},isMobile:true,hasTouch:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let lostId;let goals=[],progress=[],sessions=[],suggestions=[];const deadline=new Date(Date.now()+20*86400000).toISOString().slice(0,10),suggestedDay=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
  await page.route('**/api/goals',async route=>{if(route.request().method()==='GET')return route.fulfill({json:{goals,sessions,progress,suggestions,impossible:[]}});const body=route.request().postDataJSON();if(body.action==='refresh_schedule')return route.fulfill({json:{goals,sessions,progress,suggestions,impossible:[]}});if(body.action==='save'){goals=[{...body,id:'goal-1',owner_id:'a',space_id:'a',status:'active',completed:0,scheduled:0,revision:1,weekdays:JSON.stringify(body.weekdays),excluded_dates:'[]',excluded_ranges:'[]',deadline}];suggestions=[{goal_id:'goal-1',date:suggestedDay,start:'15:00',end:'16:00'}];return route.fulfill({json:{ok:true,id:'goal-1'}})}if(body.action==='progress'){
   assert.equal(body.account,'a');
   if(body.entry_id===lostId)return route.fulfill({json:{ok:true,duplicate:true}});
   progress.push({id:body.entry_id,goal_id:'goal-1',amount:body.amount,occurred_at:Date.now()});goals[0].completed+=body.amount;
   if(width===375&&!lostId){lostId=body.entry_id;return route.abort('failed')}
   return route.fulfill({json:{ok:true}})}return route.fulfill({json:{ok:true}})});
  await page.goto('http://127.0.0.1:'+server.address().port);await page.getByRole('button',{name:'هدف جدید'}).click();await page.getByPlaceholder('مثلاً مطالعه').fill('مطالعه');await page.getByRole('textbox',{name:'ساعت هدف'}).fill('۱۲');await page.getByRole('textbox',{name:'دقیقه هدف'}).fill('۳۰');if(width===390)await page.screenshot({path:screenshots+'/goal-create-390.png'});await page.getByRole('button',{name:'ذخیره هدف'}).click();await page.getByText('مطالعه',{exact:true}).waitFor();assert.equal(goals[0].target,750,'Persian hour and minute fields convert to stored minutes');if(width===390)await page.screenshot({path:screenshots+'/goal-card-390.png'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`goals dashboard overflow at ${width}`);assert.equal(await page.locator('.goal-accept').count(),1,'suggested session has primary accept action');
  await page.getByRole('button',{name:'شروع تمرکز'}).click();await page.reload();await page.getByRole('button',{name:'پایان جلسه'}).waitFor();if(width===390)await page.screenshot({path:screenshots+'/focus-timer-390.png'});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`timer overflow at ${width}`);
  await page.getByRole('button',{name:'پایان جلسه'}).click();assert.equal(progress.length,0,'short focus adds no progress');
  await page.getByRole('button',{name:'شروع تمرکز'}).click();await page.evaluate(()=>{const timer=JSON.parse(localStorage.getItem('rooz-goal-timer:a'));localStorage.setItem('rooz-goal-timer:a',JSON.stringify({...timer,elapsed:60000,started:null}))});await page.reload();await page.getByRole('button',{name:'پایان جلسه'}).click();assert.equal(progress.length,1,'one active minute records once');
  if(width===375){
   await page.locator('.goal-toast.is-error').waitFor();
   await page.getByRole('button',{name:'پایان جلسه'}).click();
   await page.getByRole('button',{name:'پایان جلسه'}).waitFor({state:'hidden'});
   assert.equal(progress.length,1,'retry after lost response reuses focus entry');
  }
  await page.getByRole('button',{name:'ویرایش'}).click();await page.getByRole('button',{name:'تنظیمات پیشرفته'}).click();if(width===390)await page.screenshot({path:screenshots+'/goal-edit-390.png'});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`goal editor overflow at ${width}`);
  for(const theme of ['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light']){await page.locator('html').evaluate((el,theme)=>el.dataset.theme=theme,theme);for(const appearance of ['normal','glass']){await page.locator('html').evaluate((el,appearance)=>el.dataset.appearance=appearance,appearance);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${theme}/${appearance} overflow at ${width}`)}}
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS: goal creation, editor, timer persistence, themes and 375/390/430px overflow');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
