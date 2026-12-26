import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {database} from './helpers/d1.mjs';
import {buildOffline} from '../scripts/build-offline.mjs';

const dir=mkdtempSync(tmpdir()+'/rooz-offline-');
const {sql,db}=database();
let browser,server;
try{
 await buildOffline();
 await build({stdin:{contents:"export * from './lib/multiuser-data';export * from './lib/multiuser-auth';export * from './lib/offline-key'; export * from './lib/multiuser-goals';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:dir+'/server.mjs'});
 const api=await import(pathToFileURL(dir+'/server.mjs'));
 const env={DB:db,APP_ENV:'staging',ROOZ_RELEASE_SHA:'a'.repeat(40)};
 for(const id of ['a','b']){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test','Test '+id,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(id.repeat(64)),id,Date.now()+600000);
 }
 const windowsSSL='C:/Program Files/Git/usr/bin/openssl.exe';
 execFileSync(existsSync(windowsSSL)?windowsSSL:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'pipe'});
 let disconnected=false,account='a',holdViewUplink=false;
 const heldViewReads=new Set();
 const files=['/sw.js','/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png'];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  const url=new URL(req.url,origin);
  if(disconnected&&(url.pathname==='/'||url.pathname.startsWith('/api/'))){
   if(holdViewUplink&&url.pathname==='/api/calendar'&&req.method==='GET'){
    heldViewReads.add(res);res.once('close',()=>heldViewReads.delete(res));return;
   }
   res.destroy();return;
  }
  res.setHeader('Cache-Control','private, no-store');
  const path=url.pathname==='/'?'/offline-app.html':url.pathname;
  if(files.includes(path)){
   res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html; charset=utf-8');
   if(url.pathname==='/'&&api.needsDevice(req.headers.cookie||''))res.setHeader('Set-Cookie',api.localCookie(new Response(),true).headers.get('Set-Cookie'));
   res.end(readFileSync('public'+path));return;
  }
  if(!['/api/calendar','/api/offline-key','/api/goals'].includes(path)){res.writeHead(404);res.end('{}');return}
  let body='';
  for await(const chunk of req)body+=chunk;
  const cookie=(req.headers.cookie||'')+'; '+api.sessionCookie+'='+account.repeat(64);
  const request=new Request(url,{method:req.method,headers:{...req.headers,cookie},body:body||undefined});
  const response=await (path==='/api/calendar'?api.dataRequest:path==='/api/goals'?api.goalsRequest:api.offlineKey)(request,env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='https://127.0.0.1:'+server.address().port;
 const isWebkit=process.env.BROWSER==='webkit';
 const cert=new X509Certificate(readFileSync(dir+'/cert.pem'));
 const fingerprint=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await (isWebkit?webkit:chromium).launch({args:isWebkit?[]:['--ignore-certificate-errors-spki-list='+fingerprint],executablePath:isWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
 const fixtureEvent=sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)");
 for(const [id,scope,owner,title,shared] of [['own-private','a','a','Own offline calendar',0],['partner-online','b','b','Partner authorized calendar',0],['own-shared','pair','a','Shared calendar only',1]]){
  fixtureEvent.run(id,scope,owner,JSON.stringify({title,date:today,start:'09:00',end:'10:00',category:'personal',color:'#baa6da',notes:owner==='b'?'Partner private note sentinel':'',visibility:'details',shared,invitation_status:'accepted',repeat_rule:'none'}),Date.now());
 }
 const fixtureGoal=sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at) VALUES(?,?,?,?,90,?,?,'daily',30,'manual',?,?)");
 fixtureGoal.run('secret-shared-goal','a','pair','Couple goal online only',today,today,Date.now(),Date.now());
 fixtureGoal.run('own-offline-goal','a','a','Own goal offline',today,today,Date.now(),Date.now());
 for(const opened of ['partner-record','own-new','own-new-two-faults','held-denial']){
 const heldDenial=opened==='held-denial';
 const calendarFaults=opened==='own-new-two-faults'?2:opened==='own-new'?1:0;
 disconnected=false;account='a';
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.setDefaultTimeout(9000);
 // Only the loopback fixture may receive HTTP requests in this scenario.
 const outsideFixture=new RegExp('^https?://(?!127\\.0\\.0\\.1:'+server.address().port+'/)');
 await context.route(outsideFixture,route=>route.abort());
 const page=await context.newPage();
 await page.goto(origin);
 await page.waitForFunction(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-')));
 const bottom=()=>page.locator('.bottom-nav');
 const visibleEvent=(title)=>page.getByText(title,{exact:true}).filter({visible:true}).first();
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).waitFor();
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).click();
 await visibleEvent('Partner authorized calendar').waitFor();
 await visibleEvent('Shared calendar only').waitFor();
 await bottom().getByRole('button',{name:'هدف‌های من',exact:true}).click();
 const sharedGoal=page.locator('.goal-card').filter({hasText:'Couple goal online only'});
 await sharedGoal.getByRole('button',{name:/شروع تمرکز/}).click();
 await page.locator('.goal-timer').getByText('Couple goal online only').waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('rooz-goal-timer:a')),null);
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).click();
 // Confirm the next negative assertions are not vacuous: this exact account
 // and the partner entry are present in the selected live workspace.
 await visibleEvent('Partner authorized calendar').waitFor();
 await page.waitForFunction(()=>document.querySelector('.sidebar-profile')?.textContent.includes('Test a'));
 const editor=page.locator('dialog.event-sheet');
 if(opened==='partner-record'){
  await page.locator('.event-card').filter({hasText:'Partner authorized calendar'}).click();
  await page.waitForFunction(()=>document.querySelector('#event-title')?.value==='Partner authorized calendar'&&document.querySelector('.event-sheet textarea')?.value==='Partner private note sentinel');
 }else{
  await page.locator('.slot-add').click();
  await page.locator('#event-title').fill('Private unsaved one');
  await editor.locator('.event-options textarea').waitFor({state:'visible'});
  await editor.locator('.event-options textarea').fill('Private unsaved note');
 }
 await page.waitForFunction(()=>document.querySelector('.event-sheet')?.open&&document.body.style.position==='fixed');
 let navigations=0;
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations++});
 await page.evaluate(({calendarFaults,heldDenial})=>{
  const native=window.cookieStore;
  if(!native?.get)throw Error('A native Cookie Store is required for this regression');
  let armed=false,awaitingProof=false,release;
  const proof=new Promise(done=>{release=done});
  window.releaseFixtureDeviceProof=()=>{
   if(calendarFaults||heldDenial){
    const nativeGet=IDBObjectStore.prototype.get;let remaining=calendarFaults;
    if(heldDenial){
     // Reject vault reads until the real upstream GET is started. Then suspend
     // the next native storage-lock request until the real server 401 is handled.
     const nativeFetch=window.fetch,nativeRequest=navigator.locks.request.bind(navigator.locks);
     const gate=new Promise(done=>window.releaseFixtureRetry=done);
     window.fetch=function(input,init){
      if(new URL(typeof input==='string'?input:input.url,location.href).pathname==='/api/calendar'&&(init?.method||'GET')==='GET')window.fixtureHeldGetStarted=true;
      return nativeFetch.call(this,input,init);
     };
     let blocked=false;
     Object.defineProperty(navigator.locks,'request',{configurable:true,value:async function(name,...args){
      if(name==='rooz-storage'&&window.fixtureHeldGetStarted&&!blocked){
       blocked=true;window.fixtureRetryBlocked=true;await gate;
       try{return await nativeRequest(name,...args)}finally{window.fixtureRetryCompleted=true}
      }
      return nativeRequest(name,...args);
     }});
    }
    IDBObjectStore.prototype.get=function(key){
     if(this.name==='vault'&&key==='calendar:a'){
      if(heldDenial){
       if(window.fixtureHeldGetStarted)return nativeGet.call(this,key);
       sessionStorage.setItem('rooz-failed-vault-read','blocked');
      }else{
       --remaining;if(!remaining)IDBObjectStore.prototype.get=nativeGet;
       sessionStorage.setItem('rooz-failed-vault-read',String(calendarFaults-remaining));
      }
      throw new DOMException('Synthetic local vault read failure','UnknownError');
     }
     return nativeGet.call(this,key);
    };
   }
   awaitingProof=false;release();
  };
  addEventListener('offline',()=>{armed=true},{capture:true,once:true});
  Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(name){
   if(armed&&name==='__Host-rooz_local'){
    armed=false;awaitingProof=true;sessionStorage.setItem('rooz-one-active-fault','consumed');
    throw new DOMException('One synthetic indeterminate read','UnknownError');
   }
   if(awaitingProof&&name==='__Host-rooz_local'){window.fixtureDeviceProofPending=true;await proof}
   return native.get(name);
  }}});
 },{calendarFaults,heldDenial});
 // Hold the post-fault native read pending. The page must quarantine even own
 // data before a second read completes, not merely redact after recovery.
 disconnected=true;holdViewUplink=isWebkit||heldDenial;
 if(!holdViewUplink)await context.setOffline(true);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 try{
  await page.waitForFunction(()=>window.fixtureDeviceProofPending===true);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('rooz-one-active-fault')),'consumed');
  await page.getByRole('status',{name:''}).filter({hasText:'در حال بررسی دسترسی…'}).waitFor();
  assert.equal(await page.locator('.app-shell').count(),0,'No private surface (including dialogs or queued drafts) is mounted');
  assert.equal(await page.getByText('Test a',{exact:true}).count(),0);
  await visibleEvent('Partner authorized calendar').waitFor({state:'hidden'});
  await visibleEvent('Shared calendar only').waitFor({state:'hidden'});
  await visibleEvent('Own offline calendar').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.body.style.position!=='fixed');
  assert.equal(navigations,0,'Quarantine in place before fresh proof completes');
 }finally{await page.evaluate(()=>window.releaseFixtureDeviceProof?.())}
 if(heldDenial){
  await page.waitForFunction(()=>window.fixtureRetryBlocked===true);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('rooz-failed-vault-read')),'blocked');
  const heldDeadline=Date.now()+9000;
  while(!heldViewReads.size&&Date.now()<heldDeadline)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(heldViewReads.size>0,'The retry runs independently of the serialized, unfulfilled calendar GET');
  assert.equal(await page.locator('.app-shell').count(),0,'An in-flight retry may not revive the held document');
  account='expired';disconnected=false;holdViewUplink=false;
  for(const response of heldViewReads)response.destroy();
  try{
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await page.getByText(/CALENDAR_401/).waitFor();
  }finally{await page.evaluate(()=>window.releaseFixtureRetry?.())}
  await page.waitForFunction(()=>window.fixtureRetryCompleted===true);
  assert.equal(await page.locator('.app-shell').count(),0);
  await visibleEvent('Own offline calendar').waitFor({state:'hidden'});
  await visibleEvent('Partner authorized calendar').waitFor({state:'hidden'});
  assert.equal(navigations,0);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input,textarea')].some(el=>['Private unsaved one','Private unsaved note','Partner authorized calendar','Partner private note sentinel'].includes(el.value))),false);
  await context.close();console.log('PASS: real server denial fences the already blocked independent retry; no stale view or draft');continue;
 }
 await page.getByRole('button',{name:/آفلاین/}).waitFor();
 await visibleEvent('Partner authorized calendar').waitFor({state:'hidden'});
 await visibleEvent('Shared calendar only').waitFor({state:'hidden'});
 await page.getByText('برای دیدن برنامه‌های مشترک و اطلاعات پارتنر به اینترنت وصل شو.',{exact:true}).waitFor();
 await bottom().getByRole('button',{name:'روز من',exact:true}).click();
 await visibleEvent('Own offline calendar').waitFor();
 if(calendarFaults)assert.equal(await page.evaluate(()=>sessionStorage.getItem('rooz-failed-vault-read')),String(calendarFaults),'All transient native vault read faults were consumed before recovering the same proven device');
 assert.equal(navigations,0,'Single temporary failure must not reload away from the selected workspace');
 if(isWebkit){
  assert.ok(heldViewReads.size>0,'The personal view was restored while the upstream GET was unfulfilled');
  holdViewUplink=false;for(const response of heldViewReads)response.destroy();
 }
 assert.equal(await editor.evaluate(el=>el.open),false,'Unverified drafts are closed, including own unsaved edits');
 assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input,textarea')].some(el=>['Partner authorized calendar','Partner private note sentinel','Private unsaved one','Private unsaved note'].includes(el.value))),false,'Closed controls must not contain data from a discarded editor');
 assert.equal(await page.evaluate(()=>document.body.style.position==='fixed'),false);
 await page.locator('.fab').click();
 await page.locator('#event-title').fill('New private draft');
 assert.equal(await editor.evaluate(el=>el.open),true,'The native dialog is functional after quarantine');
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>!document.querySelector('.event-sheet')?.open&&document.body.style.position!=='fixed');
 // Check a real post-recovery edit and focus/scroll cleanup, not just a button count.
 await page.locator('.event-card').filter({hasText:'Own offline calendar'}).click();
 assert.equal(await page.locator('#event-title').inputValue(),'Own offline calendar');
 await page.locator('#event-title').fill('Unsaved own edit');
 if(calendarFaults){
  account='expired';disconnected=false;
  if(!isWebkit)await context.setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.getByText(/CALENDAR_401/).waitFor();
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input,textarea')].some(el=>el.value==='Unsaved own edit')),false,'Genuine denied session must not reveal A draft');
 }else{await page.keyboard.press('Escape')}
 await page.waitForFunction(()=>!document.querySelector('.event-sheet')?.open&&document.body.style.position!=='fixed'&&!document.activeElement?.closest('dialog'));
 await context.close();
 console.log('PASS: '+opened+' discarded safely; no stale DOM, scroll lock or reload; fresh own editor usable.');
 }
}finally{
 await browser?.close();
 server?.close();
 sql.close();
 rmSync(dir,{recursive:true,force:true});
}
