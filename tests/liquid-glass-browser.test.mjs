import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

const dir=mkdtempSync(tmpdir()+'/rooz-glass-');
const shots=process.env.ROOZ_SCREENSHOT_DIR;
if(shots)mkdirSync(shots,{recursive:true});
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js'});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else{res.setHeader('Content-Type','text/html');res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 const engine=process.env.BROWSER==='webkit'?webkit:chromium;
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 const themes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'];
 for(const width of [320,375,390,393,402,430,768,1024,1440]){
  let preference=null;
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:width<768});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,get:()=>8}));
  await page.route('**/api/**',async route=>{
   const url=route.request().url();
   if(url.includes('/api/calendar')&&route.request().method()==='POST'){const body=route.request().postDataJSON();if(body.action==='preferences')preference={...body};return route.fulfill({json:{ok:true}})}
   const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
   const calendar={me:'a',cycleEligible:true,couple:null,members:[{id:'a',slot:1,name:'آزمایش',available_start:'09:00',available_end:'22:00'}],events:[{id:'glass-event',owner_id:'a',date,title:'کلاس',start:'18:00',end:'20:00',color:'#baa6da',category:'personal',shared:0,visibility:'details',invitation_status:'none',revision:1}],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:preference?[preference]:[],syncedAt:new Date().toISOString()};
   await route.fulfill({json:url.includes('/api/cycle')?{gender:'female',sharing:false,days:[],settings:{enabled:false,show_dots:true,cycle_length:28,period_length:5},logs:[]}:url.includes('/api/telegram')?{configured:false,connected:false}:calendar});
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.loading').waitFor({state:'hidden'});
  const measure=()=>page.evaluate(()=>Object.fromEntries(['main','.topbar','.bottom-nav','.fab','.day-timeline'].map(selector=>{const el=document.querySelector(selector),r=el?.getBoundingClientRect();return [selector,r&&{x:r.x,y:r.y,width:r.width,height:r.height}]})));
  const geometry=await measure();
  for(const theme of themes){
   await page.locator('html').evaluate((el,theme)=>el.dataset.theme=theme,theme);
   for(const mode of ['normal','glass']){
    await page.locator('html').evaluate((el,mode)=>el.dataset.appearance=mode,mode);
    await page.waitForTimeout(30);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${theme}/${mode} overflow at ${width}`);
    const now=await measure();for(const selector of Object.keys(geometry))if(geometry[selector]&&now[selector])for(const dimension of ['x','y','width','height'])assert.ok(Math.abs(geometry[selector][dimension]-now[selector][dimension])<1,`${theme}/${mode} ${selector} ${dimension} at ${width}`);
    if(shots&&width===390)await page.screenshot({path:`${shots}/${theme}-${mode}-today.png`,fullPage:true});
   }
  }
  await page.locator('.header-settings').click();
  await page.getByRole('button',{name:/ظاهر و تم/}).click();
  await page.getByRole('button',{name:'روشن'}).click();
  const toggle=page.getByRole('switch',{name:'حالت شیشه‌ای'});await toggle.check();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light'&&document.documentElement.dataset.appearance==='glass');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'glass');
  await page.getByRole('slider',{name:'شدت جلوه شیشه‌ای'}).fill('80');
  await page.getByRole('slider',{name:'محوشدگی پس‌زمینه'}).fill('70');
  await page.getByRole('slider',{name:'شدت انعکاس نور'}).fill('65');
  await page.getByRole('slider',{name:'سرعت حرکت نور'}).fill('75');
  assert.equal(await page.evaluate(()=>localStorage.getItem('rooz-glass-blur')),'70');
  assert.equal(await page.evaluate(()=>localStorage.getItem('rooz-glass-reflection')),'65');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='on');
  await page.getByRole('button',{name:'ذخیره ظاهر در حساب'}).click();
  await page.getByText('تنظیمات ذخیره شد.',{exact:true}).waitFor();
  assert.equal(preference.theme,'light');assert.equal(preference.glassEnabled,true);assert.equal(preference.glassIntensity,80);assert.equal(preference.glassBlur,70);assert.equal(preference.reflectionIntensity,65);assert.equal(preference.motionIntensity,75);
  await page.reload();await page.locator('.loading').waitFor({state:'hidden'});await page.waitForFunction(()=>document.documentElement.dataset.appearance==='glass');assert.equal(await page.locator('html').getAttribute('data-appearance'),'glass');
  await page.locator('.header-settings').click();
  await page.getByRole('button',{name:/ظاهر و تم/}).click();
  assert.equal(await page.getByRole('slider',{name:'محوشدگی پس‌زمینه'}).inputValue(),'70');
  await page.getByRole('switch',{name:'حرکت خودکار نور'}).uncheck();
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  await page.getByRole('button',{name:'بازنشانی تنظیمات ظاهر'}).click();
  await page.getByText('تنظیمات ظاهر بازنشانی شد.',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.documentElement.dataset.appearance==='normal'&&document.documentElement.dataset.theme==='green');
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'normal');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'green');
  assert.deepEqual(errors,[]);
  await context.close();
 }
 const legacy=await browser.newContext({viewport:{width:375,height:812},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'});
 const oldPage=await legacy.newPage();await oldPage.addInitScript(()=>localStorage.setItem('rooz-theme','liquid-glass'));
 await oldPage.route('**/api/**',route=>route.fulfill({json:{error:'No login'},status:401}));
 await oldPage.goto('http://127.0.0.1:'+server.address().port);
 await oldPage.waitForFunction(()=>document.documentElement.dataset.theme==='navy');
 await oldPage.waitForFunction(()=>document.documentElement.dataset.appearance==='glass');
 assert.equal(await oldPage.locator('html').getAttribute('data-appearance'),'glass');
 assert.equal(await oldPage.locator('html').getAttribute('data-glass-lite'),'true');
 await legacy.close();
 console.log('PASS: 12 themes x 2 appearances x 9 viewports, geometry, overflow, controls, persistence, legacy migration');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
