import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

const dir=mkdtempSync(tmpdir()+'/rooz-glass-');
const shots=process.env.ROOZ_SCREENSHOT_DIR;
const videos=process.env.ROOZ_VIDEO_DIR;
if(shots)mkdirSync(shots,{recursive:true});
if(videos)mkdirSync(videos,{recursive:true});
await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js'});
const css=readFileSync('app/globals.css','utf8').replace(/@import[^;]+;/g,'');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else{res.setHeader('Content-Type','text/html');res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 const engine=process.env.BROWSER==='webkit'?webkit:chromium;
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const width of [375,390,430]){
  let preference=null;
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,...(videos&&width===390?{recordVideo:{dir:videos,size:{width,height:844}}}:{})});
  const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,get:()=>8}));
  await page.route('**/api/**',async route=>{
   const url=route.request().url();
   if(url.includes('/api/calendar')&&route.request().method()==='POST'){
    const body=route.request().postDataJSON();if(body.action==='preferences')preference={...body};
    return route.fulfill({json:{ok:true}});
   }
   const calendar={me:'a',cycleEligible:true,couple:null,members:[{id:'a',slot:1,name:'آزمایش',available_start:'09:00',available_end:'22:00'}],events:[],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:preference?[preference]:[],syncedAt:new Date().toISOString()};
   const cycle={gender:'female',sharing:false,days:[],settings:{enabled:false,show_dots:true,cycle_length:28,period_length:5},logs:[]};
   await route.fulfill({json:url.includes('/api/cycle')?cycle:url.includes('/api/telegram')?{configured:false,connected:false}:calendar});
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.loading').waitFor({state:'hidden'});
  const metrics=()=>page.locator('.day-timeline').boundingBox();
  const before=await metrics();
  await page.locator('.header-settings').click();await page.getByRole('button',{name:'شیشه‌ای'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='liquid-glass');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'liquid-glass');
  assert.ok(await page.locator('.glass-preview').isVisible());
  await page.getByRole('slider',{name:'شدت جلوهٔ شیشه‌ای'}).fill('80');
  assert.equal(await page.evaluate(()=>localStorage.getItem('rooz-glass-intensity')),'80');
  const motion=page.getByRole('switch',{name:'افکت‌های حرکتی'});
  assert.equal(await motion.isChecked(),true);
  await page.getByRole('slider',{name:'شدت حرکت'}).fill('70');
  assert.notEqual(await page.locator('html').getAttribute('data-glass-lite'),'true');
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='on');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'on');
  await motion.uncheck();
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'off');
  assert.equal(await page.getByRole('slider',{name:'شدت حرکت'}).isDisabled(),true);
  await motion.check();
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='on');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'on');
  await page.getByRole('button',{name:'ذخیره ظاهر در حساب'}).click();
  assert.equal(preference.theme,'liquid-glass');assert.equal(preference.glassIntensity,80);assert.equal(preference.motionEffects,true);assert.equal(preference.motionIntensity,70);
  await page.locator('.toast').waitFor({state:'hidden',timeout:6000});
  const nav=page.locator('.bottom-nav');
  await nav.getByRole('button',{name:'روز من',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.bottom-nav')?.dataset.glassIndicator==='ready');
  const center=()=>nav.evaluate(el=>({marker:parseFloat(el.style.getPropertyValue('--glass-nav-x'))+10,button:(el.querySelector('button.active').getBoundingClientRect().left+el.querySelector('button.active').getBoundingClientRect().right)/2-el.getBoundingClientRect().left}));
  let indicator=await center();assert.ok(Math.abs(indicator.marker-indicator.button)<1,`fluid nav aligned at ${width}`);
  for(const [label,slug] of [['روز من','today'],['تقویم','calendar'],['زمان من','together'],['کارها','tasks'],['چرخه من','cycle']]){
   await nav.getByRole('button',{name:label,exact:true}).click();
   await page.waitForFunction(()=>{const el=document.querySelector('.bottom-nav'),button=el?.querySelector('button.active');return !!button&&Math.abs(parseFloat(el.style.getPropertyValue('--glass-nav-x'))+10-(button.getBoundingClientRect().left+button.getBoundingClientRect().right)/2+el.getBoundingClientRect().left)<1});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`no overflow ${slug} at ${width}`);
   if(shots)await page.screenshot({path:`${shots}/liquid-${slug}-${width}.png`,fullPage:true});
  }
  await nav.getByRole('button',{name:'روز من',exact:true}).click();
  await nav.getByRole('button',{name:'روز من',exact:true}).tap();
  assert.ok(await page.locator('.glass-touch-ripple').count()>0,`touch ripple at ${width}`);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'off');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='on');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'on');
  const after=await metrics();assert.ok(before&&after&&Math.abs(before.width-after.width)<1,`timeline width unchanged at ${width}`);
  await page.reload();await page.locator('.loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'liquid-glass');
  await page.locator('.header-settings').click();
  assert.equal(await page.getByRole('slider',{name:'شدت جلوهٔ شیشه‌ای'}).inputValue(),'80');
  assert.equal(await page.getByRole('slider',{name:'شدت حرکت'}).inputValue(),'70');
  assert.equal(await page.getByRole('switch',{name:'افکت‌های حرکتی'}).isChecked(),true);
  if(shots)await page.screenshot({path:`${shots}/liquid-settings-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'سرمه‌ای'}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='navy');assert.equal(await page.locator('html').getAttribute('data-theme'),'navy');
  await page.waitForFunction(()=>!document.querySelector('.glass-touch-ripple'));
  await page.getByRole('button',{name:'سرمه‌ای'}).tap();
  assert.equal(await page.locator('.glass-touch-ripple').count(),0,'non-glass theme has no ripple');
  assert.deepEqual(errors,[]);
  await context.close();
  if(videos&&width===390){const path=await page.video()?.path();if(path)console.log('Motion recording: '+path)}
 }
 const legacy=await browser.newContext({viewport:{width:375,height:812},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'});
 const oldPage=await legacy.newPage();await oldPage.addInitScript(()=>localStorage.setItem('rooz-theme','liquid-glass'));
 await oldPage.route('**/api/**',route=>route.fulfill({json:{error:'No login'},status:401}));
 await oldPage.goto('http://127.0.0.1:'+server.address().port);
 assert.equal(await oldPage.locator('html').getAttribute('data-glass-lite'),'true');
 await legacy.close();
 console.log('PASS: Liquid Glass layout at 375/390/430, tabs, motion and intensity, ripple, nav, reduced motion, account save, reload persistence, iOS 16 fallback');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
