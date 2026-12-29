import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

const dir=mkdtempSync(tmpdir()+'/rooz-onboard-');
const shots=process.env.ROOZ_SCREENSHOT_DIR;
if(shots)mkdirSync(shots,{recursive:true});
await build({absWorkingDir:process.cwd(),stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/onboarding/page';createRoot(document.getElementById('root')).render(<App/>);",sourcefile:'onboarding-entry.tsx',resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js',plugins:[{name:'next-link',setup(build){build.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'stub'}));build.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:"import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}",loader:'js',resolveDir:process.cwd()}))}}]});
const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'')+readFileSync('app/onboarding/onboarding.css','utf8');
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'))}else{res.setHeader('Content-Type','text/html');res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>')}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 const engine=process.env.BROWSER==='webkit'?webkit:chromium;
 browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const width of [320,375,390,430,768,1440]){
  let state={step:0,mode:'solo',features:['calendar','tasks','goals'],completed:false},revision=1,failComplete=true;
  const context=await browser.newContext({viewport:{width,height:850},isMobile:width<768,hasTouch:width<768});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/onboarding',route=>{
   const request=route.request();
   if(request.method()==='GET')return route.fulfill({json:{ownerId:'fixture',state,revision,name:'آزمایشی',cycleEligible:width===390,cycleOptIn:false,appearance:null}});
   assert.equal(request.headers()['x-rooz-account'],'fixture');
   const body=request.postDataJSON();
   if(body.action==='complete'&&width===390)assert.deepEqual(body.processingConsent,{accepted:true,version:'cycle-v1'});
   if(body.action==='complete'&&failComplete){failComplete=false;return route.fulfill({status:503,json:{error:'ذخیره انجام نشد'}})}
   assert.equal(body.revision,revision);state=body.state;revision++;return route.fulfill({json:{ok:true,revision,next:body.action==='complete'?'/':undefined}});
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/onboarding');
  await page.getByRole('heading',{name:/به روزاما خوش اومدی/}).waitFor();
  const shot=async step=>{await page.waitForTimeout(350);if(shots&&(width===390||width===1440))await page.screenshot({path:`${shots}/${width}-${step}.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${step} overflow at ${width}`)};
  await shot('welcome');
  await page.getByRole('button',{name:/ادامه/}).click();await page.getByRole('heading',{name:/با چه ریتمی/}).waitFor();
  await page.getByRole('button',{name:/برای خودم و پارتنرم/}).click();assert.equal(await page.getByRole('button',{name:/برای خودم و پارتنرم/}).getAttribute('aria-pressed'),'true');await shot('mode');
  await page.getByRole('button',{name:/ادامه/}).click();await page.getByRole('heading',{name:/فضایت را/}).waitFor();
  assert.equal(await page.locator('.onboard-theme').count(),12);
  await page.getByRole('button',{name:'روشن'}).click();await page.getByRole('switch',{name:/Liquid Glass/}).check();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');assert.equal(await page.locator('html').getAttribute('data-appearance'),'glass');await shot('appearance');
  await page.getByRole('button',{name:/ادامه/}).click();await page.getByRole('heading',{name:/چه چیزهایی/}).waitFor();
  await page.reload();await page.getByRole('heading',{name:/چه چیزهایی/}).waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.getByRole('button',{name:'EN'}).click();assert.equal(await page.locator('html').getAttribute('dir'),'ltr');await page.getByRole('heading',{name:/What matters most/}).waitFor();await shot('features');
  assert.equal(await page.getByRole('button',{name:/Cycle Tracker/}).isDisabled(),width!==390);
  if(width===390){
   await page.getByRole('button',{name:/Cycle Tracker/}).click();
   const consent=page.getByRole('checkbox',{name:/I consent to Roozama processing/});
   assert.equal(await consent.isChecked(),false);
   await page.getByRole('button',{name:/Next/}).click();
   await page.getByRole('alert').filter({hasText:'Give separate consent'}).waitFor();
   await consent.check();await shot('cycle-consent');
  }
  if(width===320)await page.getByRole('button',{name:/Skip this step/}).click();
  else{await page.getByRole('button',{name:/Reminders/}).click();await page.getByRole('button',{name:/Next/}).click()}
  await page.getByRole('heading',{name:/Your Roozama is ready/}).waitFor();await shot('complete');
  await page.getByRole('button',{name:/Enter Roozama/}).click();await page.getByRole('alert').filter({hasText:'ذخیره انجام نشد'}).waitFor();assert.equal(state.completed,false);
  assert.deepEqual(errors,[]);
  await context.close();
 }
 console.log('PASS: onboarding 5 steps, Persian/English, theme/glass, resume, failed save, no overflow at 6 widths');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}
