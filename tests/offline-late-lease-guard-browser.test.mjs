import assert from 'node:assert/strict';
import {test} from 'node:test';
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

test('offline late native lease recovery keeps own data and rejects genuine 401',async()=>{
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
 const heldViewReads=new Set(),heldProofReads=new Set(),heldStats={accepted:0,closed:0,completed:0};
 const fixtureReadTag='late-lease-proof';let deniedCalendarResponses=0,offlineCalendarPosts=0;
 const files=['/sw.js','/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png'];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  const url=new URL(req.url,origin);
  if(disconnected&&(url.pathname==='/'||url.pathname.startsWith('/api/'))){
   if(url.pathname==='/api/calendar'&&req.method==='POST')offlineCalendarPosts++;
   if(holdViewUplink&&url.pathname==='/api/calendar'&&req.method==='GET'){
    // Capture this case's sets/counters so a late socket close cannot modify
    // another context's evidence. Only its post-proof native GET is evidence.
    const reads=heldViewReads,proofReads=heldProofReads,stats=heldStats;
    const marked=req.headers['x-rooz-fixture-view-read']===fixtureReadTag;
    reads.add(res);
    if(marked){proofReads.add(res);stats.accepted++;res.once('finish',()=>stats.completed++);}
    res.once('close',()=>{reads.delete(res);if(marked){proofReads.delete(res);stats.closed++;}});
    return;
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
  if(path==='/api/calendar'&&req.method==='GET'&&response.status===401)deniedCalendarResponses++;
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

 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'personal_tasks',?,?)").run('own-personal-task','a','a',JSON.stringify({title:'Private board fixture',done:0,remind_at:null,reminder_count:0,interval_minutes:15}),Date.now());
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.setDefaultTimeout(9000);
 // A RegExp constructor receives a string: literal-dot classes keep the
 // loopback hostname exact rather than losing backslashes in string escapes.
 const outsideFixture=new RegExp('^https?://(?!127[.]0[.]0[.]1:'+server.address().port+'/)');
 assert.equal(outsideFixture.test(origin+'/api/calendar'),false);
 assert.equal(outsideFixture.test('https://127x0x0x1:'+server.address().port+'/api/calendar'),true);
 assert.equal(outsideFixture.test('https://fixture-invalid.example.test:'+server.address().port+'/api/calendar'),true);
 await context.route(outsideFixture,route=>route.abort());
 // Count the completion of real startup native reads; no startup I/O is
 // suppressed or fabricated. This permits arming the later fault only after
 // the active account and its actual board have finished their initial work.
 await context.addInitScript(()=>{
  const native=window.cookieStore;
  if(!native?.get)return;
  const get=native.get.bind(native);
  const activity=window.fixtureCookieActivity={pending:0,completed:0};
  Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(name){
   if(name!=='__Host-rooz_local')return get(name);
   activity.pending++;
   try{return await get(name)}finally{activity.pending--;activity.completed++}
  }}});
 });
 const page=await context.newPage();
 await page.goto(origin+'/?page=board');
 let ready=false;const deadline=Date.now()+9000;
 while(!ready&&Date.now()<deadline){
  ready=await page.evaluate(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-')));
  if(!ready)await new Promise(resolve=>setTimeout(resolve,20));
 }
 assert.ok(ready,'The actual offline shell is service-worker controlled');
 const bottom=()=>page.locator('.bottom-nav');
 const own=page.getByText('Private board fixture',{exact:true}).filter({visible:true}).first();
 const field=page.getByLabel('کار شخصی جدید');
 const partner=page.getByText('Partner authorized calendar',{exact:true});
 const shared=page.getByText('Shared calendar only',{exact:true});
 await own.waitFor();
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).click();
 await partner.filter({visible:true}).first().waitFor();
 await shared.filter({visible:true}).first().waitFor();
 await bottom().getByRole('button',{name:'کارها',exact:true}).click();
 await own.waitFor();await field.waitFor();
 await page.waitForFunction(()=>{
  const a=window.fixtureCookieActivity;
  if(!a||a.pending||!a.completed){window.fixtureCookieQuiet=null;return false}
  const prior=window.fixtureCookieQuiet;
  const stable=prior?.completed===a.completed?prior.stable+1:0;
  window.fixtureCookieQuiet={completed:a.completed,stable};
  return stable>=2;
 },null,{polling:'raf',timeout:9000});
 let navigationRequests=0,navigationCommits=0;
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigationCommits++});
 page.on('request',req=>{if(req.isNavigationRequest()){try{if(req.frame()===page.mainFrame())navigationRequests++}catch{}}});
 const noNavigation=()=>{
  assert.equal(navigationRequests,0,'No real page reload/navigation request');
  assert.equal(navigationCommits,0,'No real page reload/navigation commit');
 };
 // Even though the local network status still reports online (a real WebKit
 // failure mode), the loopback API's next actual calendar request is held.
 // The same transport scenario is tested with the Chromium engine as well.
 disconnected=true;holdViewUplink=true;
 await page.evaluate(async tag=>{
  const native=window.cookieStore,realGet=native?.get?.bind(native);
  if(!realGet)throw Error('Native CookieStore required');
  const baseSecret=(await realGet('__Host-rooz_local'))?.value;
  if(!baseSecret)throw Error('Missing real device cookie');
  const nativeGet=IDBObjectStore.prototype.get;
  const read=async key=>{
   const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('rooz-local');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
   try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('vault'),request=nativeGet.call(tx.objectStore('vault'),key);
    tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error);
   })}finally{db.close()}
  };
  const active=await read('active'),calendar=await read('calendar:a');
  if(!active?.iv?.length||!active?.cipher?.byteLength||!calendar?.iv?.length||!calendar?.cipher?.byteLength)throw Error('Actual encrypted own wrapper and vault are required');
  const sameBytes=(one,two)=>one?.length===two?.length&&one.every((byte,index)=>byte===two[index]);
  const sameEnvelope=(one,two)=>!!one&&!!two&&sameBytes(one.iv,two.iv)&&sameBytes(new Uint8Array(one.cipher),new Uint8Array(two.cipher));
  const state=window.fixtureLateLease={calls:0,faults:0,forwarded:0,sequence:[],timerCaptured:0};
  window.fixtureLateDeviceProof=async()=>({
   cookieUnchanged:(await realGet('__Host-rooz_local'))?.value===baseSecret,
   wrapperUnchanged:sameEnvelope(await read('active'),active),
   calendarPresent:!!(await read('calendar:a'))?.cipher?.byteLength
  });
  IDBObjectStore.prototype.get=function(key){
   const request=nativeGet.call(this,key);
   // The two successful native cookie reads surrounding this actual active
   // wrapper transaction establish the precise pre-GET lease-check ordering.
   if(this.name==='vault'&&key==='active'&&!state.faults){
    state.sequence.push('wrapper-read');
    this.transaction.addEventListener('complete',()=>{
     state.sequence.push(sameEnvelope(request.result,active)?'wrapper-committed-same':'wrapper-committed-different');
    },{once:true});
   }
   return request;
  };
  Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(name){
   const value=await realGet(name);
   if(name==='__Host-rooz_local'&&!state.faults){
    const step=++state.calls;
    state.sequence.push('cookie-'+step+(value?.value===baseSecret?'-same':'-different'));
    if(step===3){
     state.faults++;
     // This is only a synthetic indeterminate *late* read: the actual
     // native value was still the same. Never expose or change the key.
     throw new DOMException('Controlled late native read error','UnknownError');
    }
   }
   return value;
  }}});
  let releaseTimer;
  const timerGate=new Promise(resolve=>{releaseTimer=resolve});
  window.releaseFixtureLateTimer=()=>releaseTimer();
  const nativeTimer=window.setTimeout;
  window.setTimeout=function(callback,delay,...args){
   const held=!!document.querySelector('main[role=status][aria-busy=true]');
   if(typeof callback!=='function'||delay!==250||!held||state.timerCaptured)return nativeTimer.call(this,callback,delay,...args);
   state.timerCaptured++;
   return nativeTimer.call(this,async function(...values){
    state.timerFired=true;await timerGate;state.timerResumed=true;
    try{return await callback.apply(this,values)}finally{state.timerCompleted=true}
   },delay,...args);
  };
  const nativeFetch=window.fetch;
  window.fetch=function(input,init){
   const url=new URL(input instanceof Request?input.url:String(input),location.href);
   const method=init?.method||(input instanceof Request?input.method:'GET');
   if(url.pathname!=='/api/calendar'||method!=='GET')return nativeFetch.call(this,input,init);
   const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
   headers.set('X-Rooz-Fixture-View-Read',tag);state.forwarded++;
   return nativeFetch.call(this,input,{...init,headers});
  };
  window.dispatchEvent(new Event('offline'));
 },fixtureReadTag);
 const evidence=async()=>({
  browser:await page.evaluate(()=>({state:window.fixtureLateLease,online:navigator.onLine,app:!!document.querySelector('.app-shell'),hold:!!document.querySelector('main[role=status][aria-busy=true]')})),
  held:{...heldStats,active:heldProofReads.size},navigationRequests,navigationCommits,offlineCalendarPosts
 });
 try{
  await page.waitForFunction(()=>window.fixtureLateLease.faults===1);
  const seen=await evidence();
  assert.deepEqual(seen.browser.state.sequence,['cookie-1-same','wrapper-read','wrapper-committed-same','cookie-2-same','cookie-3-same'],'The injected native read follows exactly the two matching wrapper-validation cookie reads');
  assert.equal(seen.browser.online,true);
  assert.deepEqual(await page.evaluate(()=>window.fixtureLateDeviceProof()),{cookieUnchanged:true,wrapperUnchanged:true,calendarPresent:true});
  // Keep the genuine native 250ms recovery timer callback pending while
  // inspecting the uncertain UI and actual transport. No alternate local
  // data surface, queued mutation, or network authorization during this hold.
  try{
   await page.waitForFunction(()=>window.fixtureLateLease.timerCaptured===1&&window.fixtureLateLease.timerFired===true);
   await page.getByRole('status',{name:''}).filter({hasText:'در حال بررسی دسترسی…'}).waitFor();
   assert.equal(await page.locator('.app-shell').count(),0);
   assert.equal(await own.count(),0);assert.equal(await field.count(),0);
   assert.equal(await partner.count(),0);assert.equal(await shared.count(),0);
   assert.equal((await evidence()).browser.state.forwarded,0);
   assert.equal(heldStats.accepted,0);assert.equal(offlineCalendarPosts,0);noNavigation();
  }finally{await page.evaluate(()=>window.releaseFixtureLateTimer())}
  await own.waitFor();await field.waitFor();
  await page.waitForFunction(()=>window.fixtureLateLease.timerResumed===true&&window.fixtureLateLease.timerCompleted===true);
  assert.equal(await partner.count(),0);assert.equal(await shared.count(),0);
  assert.equal((await evidence()).browser.state.forwarded,0,'The native-only recovery never initiated upstream authorization');
  assert.equal(heldStats.accepted,0);assert.equal(offlineCalendarPosts,0);noNavigation();
  assert.deepEqual(await page.evaluate(()=>window.fixtureLateDeviceProof()),{cookieUnchanged:true,wrapperUnchanged:true,calendarPresent:true});
  // A distinct later connectivity event may start independent authorization.
  // Verify the actual server has it, it remains unfulfilled, and own input is
  // still available before any response; no private partner/shared data mount.
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const holdDeadline=Date.now()+9000;
  while(!heldProofReads.size&&Date.now()<holdDeadline)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(heldProofReads.size>0,'A genuine independently authorized GET is pending: '+JSON.stringify(await evidence()));
  assert.equal(heldStats.completed,0);assert.equal(heldStats.closed,0);
  await own.waitFor();await field.waitFor();
  // Measure actual unobstructed input and let a real mobile touch focus it.
  // No programmatic click/focus, no forced action, no injected keystrokes to
  // an unverified control.
  await field.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});window.fixtureLateGeometry=null});
  const handle=await page.waitForFunction(()=>{
   const el=document.querySelector('input[aria-label="کار شخصی جدید"]');
   if(!el||el.disabled){window.fixtureLateGeometry=null;return false}
   const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   if(r.width<=0||r.height<=0||x<0||x>=innerWidth||y<0||y>=innerHeight||document.elementFromPoint(x,y)!==el){window.fixtureLateGeometry=null;return false}
   const p=window.fixtureLateGeometry,stable=p&&Math.abs(x-p.x)<1&&Math.abs(y-p.y)<1?p.stable+1:0;
   window.fixtureLateGeometry={x,y,stable};return stable>=2?{x,y}:false;
  },null,{polling:'raf',timeout:9000});
  const point=await handle.jsonValue();await handle.dispose();
  assert.ok(point&&Number.isFinite(point.x)&&Number.isFinite(point.y));
  await page.touchscreen.tap(point.x,point.y);
  assert.equal(await field.evaluate(el=>document.activeElement===el),true,'Real native input focus after fresh proof');
  await field.pressSequentially('Private unsaved board draft');
  assert.equal(await field.inputValue(),'Private unsaved board draft');
  assert.ok(heldProofReads.size>0,'Own input remains functional while the true GET is held');
  assert.equal(heldStats.completed,0);assert.equal(heldStats.closed,0);
  assert.equal(await partner.count(),0);assert.equal(await shared.count(),0);
  assert.equal(offlineCalendarPosts,0);noNavigation();
  console.log('PASS: exact matching wrapper late-native guard, local-only recovery, genuine held GET and usable own board',JSON.stringify(await evidence()));
  // A genuine later denial still wins over every prior local recovery.
  account='expired';disconnected=false;holdViewUplink=false;
  for(const response of heldViewReads)response.destroy();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.getByText(/CALENDAR_401/).waitFor();
  assert.ok(deniedCalendarResponses>0,'A real server-side denied calendar response occurred');
  assert.equal(await page.locator('.app-shell').count(),0);
  assert.equal(await own.count(),0);assert.equal(await field.count(),0);
  assert.equal(await partner.count(),0);assert.equal(await shared.count(),0);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input,textarea')].some(el=>el.value==='Private unsaved board draft')),false);
  assert.equal(offlineCalendarPosts,0);noNavigation();
  console.log('PASS: genuine 401 still fences all prior private board data and draft');
 }catch(error){console.log('LATE_LEASE_PROOF_FAILURE',JSON.stringify(await evidence().catch(()=>null)));throw error}
 finally{
  holdViewUplink=false;for(const response of heldViewReads)response.destroy();await context.close();
 }
}finally{
 await browser?.close();server?.close();sql.close();rmSync(dir,{recursive:true,force:true});
}
});
