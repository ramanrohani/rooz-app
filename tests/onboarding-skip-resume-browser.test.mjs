import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {readFileSync} from 'node:fs';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle("export * from './lib/onboarding';export * from './lib/multiuser-auth';export * from './lib/cycle-processing';");
const origin='https://onboarding.test',account='fixture',token='5'.repeat(64);
const defaults=['calendar','tasks','goals'];
let browser,js,css;
before(async()=>{
 const pkg=await build({stdin:{contents:"import React from 'react'; import {createRoot} from 'react-dom/client'; import Onboarding from './app/onboarding/page'; createRoot(document.querySelector('main')).render(<Onboarding/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',plugins:[{name:'fixture-link',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:"import React from 'react';export default function Link(props){return React.createElement('a',props)}",resolveDir:process.cwd()}))}}]});
 js=pkg.outputFiles.find(f=>f.path.endsWith('.js')).text;
 css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'')+readFileSync('app/onboarding/onboarding.css','utf8');
 const wk=process.env.BROWSER==='webkit';
 browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
});
after(async()=>browser?.close());

async function fixture(t,state={},width=390){
 const {sql,db}=database();t.after(()=>sql.close());
 const env={APP_ENV:'staging',DB:db,AUTH_MODE:'multiuser'};
 sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'synthetic',1)").run(account,'fixture@example.test','آزمایشی');
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(account);
 sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(account,account);
 sql.prepare("INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES(?,'female',0)").run(account);
 sql.prepare("INSERT INTO mu_sessions VALUES(?,?,?)").run(await api.digest(token),account,Date.now()+3600000);
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'onboarding',?,0)").run('onboarding:'+account,account,account,JSON.stringify({step:0,mode:'solo',features:defaults,completed:false,...state}));
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});t.after(()=>context.close());
 const page=await context.newPage();page.setDefaultTimeout(5000);
 let activeToken=token;
 const routeReq=(method='GET',body,ownerHint)=>new Request(origin+'/api/onboarding',{method,headers:{Origin:origin,Cookie:api.sessionCookie+'='+activeToken,'Content-Type':'application/json',...(ownerHint?{'X-Rooz-Account':ownerHint}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const post=body=>api.onboardingRequest(routeReq('POST',body),env);
 const read=async()=>await (await api.onboardingRequest(routeReq(),env)).json();
 const counter=async()=>sql.prepare("SELECT count(*) n FROM mu_records WHERE kind='cycle_processing'").get().n;
 const calls=[];
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)throw Error('Unexpected non-fixture request: '+url.origin);
  if(url.pathname==='/api/onboarding'){
   if(req.method()==='POST')calls.push(req.postDataJSON());
   const result=await api.onboardingRequest(routeReq(req.method(),req.postDataJSON(),req.headers()['x-rooz-account']),env);
   return route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
  }
  if(url.pathname==='/client.js')return route.fulfill({contentType:'text/javascript',body:js});
  if(url.pathname==='/onboarding')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><main></main><script src="/client.js"></script></html>'});
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<p>Dashboard fixture</p>'});
  return route.fulfill({status:404,body:''});
 });
 async function switchAccount(){
  const other='second-fixture';
  activeToken='6'.repeat(64);
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'synthetic',1)").run(other,'second@example.test','Other fixture');
  sql.prepare("INSERT INTO mu_sessions VALUES(?,?,?)").run(await api.digest(activeToken),other,Date.now()+3600000);
 }
 return {page,read,post,counter,calls,sql,switchAccount};
}
// Bring tall layouts into view as a user would. Do not force clicks or
// dispatch DOM events; retain the normal actionability and consent assertions.
async function reach(page,control){
 await control.waitFor({state:'attached'});
 const element=await control.elementHandle();
 try{
  const delta=await element.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight?0:r.top+r.height/2-innerHeight/2});
  if(delta){
   // Playwright's wheel API is not supported on an emulated touch WebKit
   // page. This only positions the viewport; it never triggers the control.
   await element.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   await page.waitForFunction(el=>{const b=el.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight},element,{timeout:5000});
  }
 }finally{await element.dispose()}
 return control;
}
async function press(page,control){
 await reach(page,control);
 assert.equal(await control.isVisible(),true);assert.equal(await control.isEnabled(),true);
 const el=await control.elementHandle();
 try{
  // Exercise an actual touchscreen gesture. The centre must be on-screen,
  // unobstructed, and owned by this control; never dispatch or force a click.
  const point=await page.waitForFunction(target=>{
   const r=target.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
   return r.width>0&&r.height>0&&target.contains(document.elementFromPoint(x,y))?{x,y}:false;
  },el,{timeout:5000});
  try{const {x,y}=await point.jsonValue();await page.touchscreen.tap(x,y)}finally{await point.dispose()}
 }finally{await el.dispose()}
}
async function check(page,control){
 assert.equal(await control.isChecked(),false);
 await press(page,control);assert.equal(await control.isChecked(),true);
}

test('fresh account can skip directly from welcome, no optional capability or consent, no repeat after completion',async t=>{
 const f=await fixture(t,{},320),{page}=f;
 await page.goto(origin+'/onboarding');await page.getByRole('heading',{name:/به روزاما خوش اومدی/}).waitFor();
 const skip=page.getByRole('button',{name:'رد کردن راه‌اندازی'});
 assert.equal(await skip.count(),1,'Welcome must have a one-action skip');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'320px layout');
 await press(page,skip);await page.waitForURL(origin+'/');
 const saved=await f.read();
 assert.equal(saved.state.completed,true);assert.equal(saved.state.mode,'solo');assert.deepEqual(saved.state.features,defaults);
 assert.equal(saved.state.appearance.theme,'green');assert.equal(await f.counter(),0);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].processingConsent,undefined);
 await page.reload();assert.equal(new URL(page.url()).pathname,'/');
});
for(const grant of [false,true])test('reloading final step with pending Cycle consent does not silently drop it or grant consent: '+(grant?'reaffirm':'skip'),async t=>{
 const {page,read,counter,calls}=await fixture(t,{step:3});
 const cycle=page.getByRole('button',{name:/Cycle Tracker/}),consent=page.getByRole('checkbox',{name:/I consent to Roozama processing/});
 await page.goto(origin+'/onboarding?lang=en');await press(page,cycle);assert.equal(await consent.isChecked(),false);await check(page,consent);
 await press(page,page.getByRole('button',{name:'Next'}));await page.getByRole('heading',{name:/Your Roozama is ready/}).waitFor();assert.equal(await counter(),0);
 assert.equal(calls[0].processingConsent,undefined,'progress is not a processing receipt');
 await page.reload();await page.locator('h1').waitFor();
 assert.equal(await page.getByRole('heading',{name:/What matters most/}).count(),1,'return safely to features to reaffirm, not silently to Ready');
 await page.getByText(/Cycle Tracker is still off/).waitFor();
 assert.equal(await cycle.getAttribute('aria-pressed'),'false');assert.equal(await consent.count(),0);assert.equal(await counter(),0);
 if(grant){
  await press(page,cycle);assert.equal(await consent.isChecked(),false);
  await press(page,page.getByRole('button',{name:'Next'}));await page.getByRole('alert').filter({hasText:'Give separate consent'}).waitFor();
  await check(page,consent);await press(page,page.getByRole('button',{name:'Next'}));
 }else await press(page,page.getByRole('button',{name:'Skip this step'}));
 await press(page,page.getByRole('button',{name:/Enter Roozama/}));await page.waitForURL(origin+'/');
 assert.equal((await read()).cycleOptIn,grant);assert.equal(await counter(),+grant);
 assert.equal(calls.at(-1).processingConsent?.accepted,grant||undefined);
});
test('revisiting setup never offers the fresh-account shortcut or re-grants active Cycle consent',async t=>{
 const {page,read,post,sql}=await fixture(t,{step:4,completed:true});
 const state=await read();assert.equal((await post({action:'cycle',revision:state.revision,enabled:true,processingConsent:{accepted:true,version:'cycle-v1'}})).status,200);
 const snapshot=()=>sql.prepare("SELECT body,revision FROM mu_records WHERE kind='cycle_processing'").get();
 const original=snapshot();
 await page.goto(origin+'/onboarding?revisit=1&lang=en');await page.getByRole('heading',{name:/Welcome to Roozama/}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Skip setup'}).count(),0);
 await press(page,page.getByRole('button',{name:'Next'}));await press(page,page.getByRole('button',{name:'Next'}));
 await press(page,page.getByRole('button',{name:'Next'}));
 assert.equal(await page.getByRole('button',{name:/Cycle Tracker/}).getAttribute('aria-pressed'),'true');
 await press(page,page.getByRole('button',{name:'Skip this step'}));await press(page,page.getByRole('button',{name:/Enter Roozama/}));await page.waitForURL(origin+'/');
 assert.equal((await read()).cycleOptIn,true);assert.deepEqual(snapshot(),original);
});

test('when the signed-in account changes in another tab the old onboarding page cannot save either account’s preferences',async t=>{
 const {page,sql,switchAccount}=await fixture(t);
 await page.goto(origin+'/onboarding');await page.getByRole('heading',{name:/به روزاما خوش اومدی/}).waitFor();
 const records=()=>sql.prepare('SELECT owner_id,kind,revision,body FROM mu_records ORDER BY id').all();
 const before=records();
 await switchAccount();
 const next=page.waitForResponse(r=>r.url()===origin+'/api/onboarding'&&r.request().method()==='POST');
 await press(page,page.getByRole('button',{name:'رد کردن راه‌اندازی'}));const response=await next;
 assert.equal(response.status(),409);assert.equal(response.request().headers()['x-rooz-account'],account);
 await page.getByRole('alert').filter({hasText:'حساب تغییر کرده'}).waitFor();
 assert.deepEqual(records(),before);assert.equal(new URL(page.url()).pathname,'/onboarding');
});
