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
 for(const width of [320,375,390,393,402,430]){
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
   const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
   const calendar={me:'a',cycleEligible:true,couple:null,members:[{id:'a',slot:1,name:'آزمایش',available_start:'09:00',available_end:'22:00'}],events:[{id:'glass-event',owner_id:'a',date,title:'کلاس',start:'18:00',end:'20:00',color:'#baa6da',category:'personal',shared:0,visibility:'details',invitation_status:'none',revision:1}],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:preference?[preference]:[],syncedAt:new Date().toISOString()};
   const cycle={gender:'female',sharing:false,days:[],settings:{enabled:false,show_dots:true,cycle_length:28,period_length:5},logs:[]};
   await route.fulfill({json:url.includes('/api/cycle')?cycle:url.includes('/api/telegram')?{configured:false,connected:false}:calendar});
  });
  await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.loading').waitFor({state:'hidden'});
  const geometry=()=>page.evaluate(()=>{const mainTop=document.querySelector('main').getBoundingClientRect().top;return Object.fromEntries(['main','.topbar','.bottom-nav','.fab','.day-timeline'].map(selector=>{const el=document.querySelector(selector),r=el?.getBoundingClientRect();return [selector,r&&{x:r.x,y:r.y-(getComputedStyle(el).position==='fixed'?0:mainTop),width:r.width,height:r.height}]}))});
  const before=await geometry();
  if(shots&&width===390)await page.screenshot({path:`${shots}/before-default-today-390.png`,fullPage:true});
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
  const ambient=await page.evaluate(()=>getComputedStyle(document.querySelector('.app-shell'),'::before').animationName);
  assert.ok(ambient.includes('glass-ambient'),`autonomous ambient light at ${width}`);
  const lightState=()=>page.evaluate(()=>{const el=document.querySelector('.bottom-nav'),style=getComputedStyle(el,'::before'),animation=el.getAnimations({subtree:true}).find(item=>item.animationName==='glass-nav-light');return {name:style.animationName,playState:style.animationPlayState,position:style.backgroundPositionX,time:animation?.currentTime}});
  const phase=await lightState();
  await page.waitForTimeout(190);
  const nextPhase=await lightState();
  assert.ok(phase.name.includes('glass-nav-light')&&phase.playState==='running',`autonomous nav reflection at ${width}: ${JSON.stringify(phase)}`);
  assert.ok(phase.position!==nextPhase.position||(typeof phase.time==='number'&&typeof nextPhase.time==='number'&&nextPhase.time>phase.time+50),`light moves without user input at ${width}: ${JSON.stringify([phase,nextPhase])}`);
  await motion.uncheck();
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'off');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.app-shell'),'::before').animationName),'none','motion off stops ambient light');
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
   assert.equal(await nav.locator('button.active').count(),1,`one active nav item on ${slug} ${width}`);
   if(slug==='today'||slug==='together'||slug==='calendar'){
    const fab=await page.locator('.fab').evaluate(el=>{const r=el.getBoundingClientRect();return {position:getComputedStyle(el).position,left:r.left,right:r.right,bottom:r.bottom,top:r.top}});
    assert.equal(fab.position,'fixed',`fixed + on ${slug} ${width}`);
    assert.ok(fab.left>=-1&&fab.left<width/2&&fab.right<=width+1&&fab.top>=-1&&fab.bottom<=844,`left + fully in viewport ${slug} ${width}: ${JSON.stringify(fab)}`);
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    const scrolled=await page.locator('.fab').boundingBox();
    assert.ok(scrolled.x>=-1&&scrolled.x+scrolled.width<=width+1&&Math.abs(scrolled.y-fab.top)<1,`+ fixed while scrolling ${slug} ${width}`);
   }
   if(slug==='calendar'){
    await page.waitForTimeout(370);
    const days=page.locator('.calendar-panel .week-strip>button');
    assert.equal(await days.count(),7,`seven calendar days at ${width}`);
    const labels=await days.evaluateAll(buttons=>buttons.map(el=>({weekday:el.querySelector('span')?.textContent,gregorian:el.querySelector('small')?.textContent,selected:el.classList.contains('selected'),textColor:getComputedStyle(el.querySelector('small')).color,background:getComputedStyle(el).backgroundImage})));
    assert.ok(labels.every(d=>d.weekday?.trim()&&d.gregorian?.trim()),`weekdays and Gregorian dates at ${width}: ${JSON.stringify(labels)}`);
    assert.equal(labels.filter(d=>d.selected).length,1,`selected day at ${width}`);
    assert.notEqual(labels.find(d=>d.selected).textColor,labels.find(d=>!d.selected).textColor,`selected day contrast at ${width}`);
    assert.notEqual(labels.find(d=>d.selected).background,labels.find(d=>!d.selected).background,`selected day material at ${width}`);
   }
   if(slug==='today'){
    const time=await page.locator('.timeline-busy small').first().evaluate(el=>({text:el.textContent,clipped:[...el.querySelectorAll('span')].some(s=>s.scrollWidth>s.clientWidth+1)}));
    assert.match(time.text,/18:00.*20:00/,`full event range at ${width}`);
    assert.equal(time.clipped,false,`event range visible at ${width}`);
   }
   if(shots&&(width===390||((width===320||width===430)&&(slug==='today'||slug==='calendar'))))await page.screenshot({path:`${shots}/liquid-${slug}-${width}.png`,fullPage:true});
  }
  await nav.getByRole('button',{name:'روز من',exact:true}).click();
  await page.locator('.fab').tap();
  assert.equal(await page.locator('.glass-touch-ripple').count(),0,`touch never creates decorative light at ${width}`);
  assert.equal(await page.locator('html').evaluate(el=>el.style.getPropertyValue('--glass-x')),'',`no pointer light state at ${width}`);
  assert.equal(await page.locator('dialog').getAttribute('open'),'','event dialog opens');
  if(shots&&width===390)await page.screenshot({path:`${shots}/liquid-dialog-390.png`});
  await page.getByRole('button',{name:'انصراف از رویداد'}).click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='off');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'off');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.documentElement.dataset.glassMotion==='on');
  assert.equal(await page.locator('html').getAttribute('data-glass-motion'),'on');
  await page.evaluate(()=>scrollTo(0,0));
  const after=await geometry();for(const selector of Object.keys(before))if(before[selector]&&after[selector])for(const dimension of ['x','y','width','height'])assert.ok(Math.abs(before[selector][dimension]-after[selector][dimension])<1,`${selector} ${dimension} geometry unchanged at ${width}: ${before[selector][dimension]} vs ${after[selector][dimension]}`);
  await page.reload();await page.locator('.loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'liquid-glass');
  await page.locator('.header-settings').click();
  assert.equal(await page.getByRole('slider',{name:'شدت جلوهٔ شیشه‌ای'}).inputValue(),'80');
  assert.equal(await page.getByRole('slider',{name:'شدت حرکت'}).inputValue(),'70');
  assert.equal(await page.getByRole('switch',{name:'افکت‌های حرکتی'}).isChecked(),true);
  if(shots)await page.screenshot({path:`${shots}/liquid-settings-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'سرمه‌ای'}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='navy');assert.equal(await page.locator('html').getAttribute('data-theme'),'navy');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.app-shell'),'::before').animationName),'none','other theme has no glass ambient animation');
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
 console.log('PASS: Liquid Glass at 320/375/390/393/402/430, all pages, fixed + while scrolling, weekday and Gregorian labels, event time, autonomous light, motion off, geometry parity, nav, reduced motion, account save, persistence, iOS 16 fallback');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
