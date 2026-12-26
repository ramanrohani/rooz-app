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
 let account='a',drop=true,disconnected=false,holdBoardUplink=false;
 const heldBoardReads=new Set();
 const posts=[];
 let holdDeniedRead,expiredCalendarReads=0;
 const files=['/sw.js','/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png'];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  const url=new URL(req.url,origin);
  if(disconnected&&(url.pathname==='/'||url.pathname.startsWith('/api/'))){
   if(holdBoardUplink&&url.pathname==='/api/calendar'&&req.method==='GET'){
    heldBoardReads.add(res);res.once('close',()=>heldBoardReads.delete(res));return;
   }
   res.destroy();return;
  }
  res.setHeader('Cache-Control','private, no-store');
  if(url.pathname==='/account'){
   const login=api.localCookie(new Response(null,{headers:{'Set-Cookie':'fixture=; Path=/; Secure; Max-Age=0'}}));
   res.setHeader('Set-Cookie',login.headers.getSetCookie());
   res.setHeader('Content-Type','text/html');
   res.end('<a href="/">Continue</a>');return;
  }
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
  if(path==='/api/calendar'&&req.method==='GET'&&response.status===401){
   if(account==='expired')expiredCalendarReads++;
   if(holdDeniedRead){const pending=holdDeniedRead;holdDeniedRead=undefined;pending.entered();await pending.release}
  }
  if(path==='/api/calendar'&&body){
   posts.push(JSON.parse(body));
   if(drop&&response.ok){drop=false;res.writeHead(200,{'Content-Type':'application/json','Content-Length':'180'});res.write('{');setTimeout(()=>res.destroy(),30);return}
  }
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='https://127.0.0.1:'+server.address().port;
 const isWebkit=process.env.BROWSER==='webkit';
 const cert=new X509Certificate(readFileSync(dir+'/cert.pem'));
 const fingerprint=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await (isWebkit?webkit:chromium).launch({args:isWebkit?[]:['--ignore-certificate-errors-spki-list='+fingerprint],executablePath:isWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.setDefaultTimeout(9000);
 const errors=[];
 const navigationByPage=new WeakMap();
 const navigationState=tab=>{let state=navigationByPage.get(tab);if(!state){state={requested:0,committed:0,pending:new Set()};navigationByPage.set(tab,state)}return state};
 context.on('page',tab=>{
  const nav=navigationState(tab);
  tab.on('pageerror',e=>errors.push(e.message));
  tab.on('request',req=>{if(req.isNavigationRequest()){try{if(req.frame()===tab.mainFrame()){nav.requested++;nav.pending.add(req)}}catch{}}});
  tab.on('requestfinished',req=>nav.pending.delete(req));
  tab.on('requestfailed',req=>nav.pending.delete(req));
  tab.on('framenavigated',frame=>{if(frame===tab.mainFrame())nav.committed++});
 });
 // Capture timing only if a required transition fails; do not log cookies or payloads.
 const calendarTrace=[];
 context.on('request',req=>{
  if(!req.url().startsWith(origin+'/api/calendar'))return;
  calendarTrace.push({at:Date.now(),method:req.method(),state:'requested'});
 });
 context.on('response',res=>{
  const req=res.request();
  if(!req.url().startsWith(origin+'/api/calendar'))return;
  calendarTrace.push({at:Date.now(),method:req.method(),state:'response',status:res.status()});
 });
 context.on('requestfailed',req=>{
  if(!req.url().startsWith(origin+'/api/calendar'))return;
  calendarTrace.push({at:Date.now(),method:req.method(),state:'failed'});
 });
 // Record only synthetic UI event categories, without logging text, cookies,
 // event payloads or HTML. The assertion and its timeout are unchanged.
 await context.addInitScript(()=>{
  const recent=[],proof={documentId:Math.random().toString(36).slice(2),unloads:0,clicks:0,submits:0,prevented:0,invalid:0,writes:0};
  Object.defineProperty(window,'__roozOfflineSaveTrace',{value:recent});
  Object.defineProperty(window,'__roozOfflineSaveProof',{value:proof});
  // A real navigation/use of another document must not masquerade as a
  // completed save. Count trusted native input and the final bubble-phase
  // cancellation after React's root submit listener has handled the event.
  for(const name of ['beforeunload','pagehide'])window.addEventListener(name,()=>proof.unloads++,{passive:true});
  window.addEventListener('submit',event=>{
   if(event.target?.id==='event-editor'&&event.isTrusted&&event.submitter?.matches('button.event-save')){
    proof.submits++;if(event.defaultPrevented)proof.prevented++;
   }
  },{passive:true});
  const nativePut=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,key){
   const request=nativePut.call(this,value,key);
   if(this.name==='vault'&&key==='calendar:a'&&value?.iv?.length===12&&value?.cipher?.byteLength>16){
    this.transaction.addEventListener('complete',()=>proof.writes++,{once:true});
   }
   return request;
  };
  const targetKind=target=>{
   if(!(target instanceof Element))return 'other';
   if(target.id==='event-editor')return 'form';
   if(target.closest('button.event-save'))return 'save';
   return target.closest('.event-sheet')?'sheet':'outside';
  };
  for(const kind of ['pointerdown','pointerup','click','submit','invalid'])document.addEventListener(kind,event=>{
   const target=targetKind(event.target);
   if(target==='other'||(target==='outside'&&(['submit','invalid'].includes(kind)||!document.querySelector('.event-sheet[open]'))))return;
   recent.push({kind,target,at:Math.round(performance.now())});
   if(event.isTrusted&&target==='save'&&kind==='click')proof.clicks++;
   if(event.isTrusted&&kind==='invalid'&&event.target?.form?.id==='event-editor')proof.invalid++;
   if(recent.length>24)recent.shift();
  },{capture:true,passive:true});
 });
 let page=await context.newPage();
 async function waitFor(check){
  for(let n=0;n<120;n++){if(await check())return;await new Promise(resolve=>setTimeout(resolve,100))}
  throw Error('Timed out. '+errors.join(',')+' '+(await page.locator('body').innerText()).slice(-700)+' '+JSON.stringify(posts));
 }
 const board=()=>page.locator('.bottom-nav').getByRole('button',{name:'کارها',exact:true}).click();
 let saveAttempt=0;
 const saveSnapshot=()=>page.evaluate(()=>({...window.__roozOfflineSaveProof}));
 const navigationSnapshot=()=>{const nav=navigationState(page);return {requested:nav.requested,committed:nav.committed,pending:nav.pending.size}};
 const saveOpeningBaseline=async()=>{
  // Establish the baseline after the last intentional page transition but
  // BEFORE opening the editor (or triggering offline mode). In particular,
  // a real navigation already pending before the save click is not harmless.
  const navigation=navigationSnapshot();
  assert.equal(navigation.pending,0,'The editor flow starts without a pending document navigation');
  const proof=await saveSnapshot();
  assert.deepEqual(navigationSnapshot(),navigation,'No document navigation during editor-flow baseline');
  assert.ok(proof.documentId,'Real document identity is available');
  return {navigation,documentId:proof.documentId,unloads:proof.unloads};
 };
 const readDurableSave=async(title,expectedKey)=>page.evaluate(async ({title,expectedKey})=>{
  // Read the actual synthetic account's encrypted IDB envelope with its
  // independently known fixture key; never expose key, notes or payloads.
  const db=await new Promise((resolve,reject)=>{const read=indexedDB.open('rooz-local');read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error)});
  try{
   const saved=await new Promise((resolve,reject)=>{
    const tx=db.transaction('vault','readonly'),request=tx.objectStore('vault').get('calendar:a');
    tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error||Error('Vault proof failed'));tx.onerror=tx.onabort;
   });
   const encrypted=saved?.iv?.length===12&&saved?.cipher instanceof ArrayBuffer&&saved.cipher.byteLength>16&&Object.keys(saved).length===2;
   if(!encrypted)return {encrypted:false,owner:false,matching:0,private:false};
   const key=await crypto.subtle.importKey('raw',Uint8Array.from(expectedKey.match(/../g),h=>parseInt(h,16)),{name:'AES-GCM'},false,['decrypt']);
   const state=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},key,saved.cipher)));
   const matched=state.queue.filter(op=>op.body.action==='save'&&op.body.event?.title===title);
   return {encrypted:true,owner:state.calendar.me==='a',matching:matched.length,private:matched.length===1&&matched[0].account==='a'&&matched[0].space===null&&matched[0].personal===true&&!matched[0].body.event.shared&&!matched[0].body.event.google_sync};
  }finally{db.close()}
 },{title,expectedKey});
 const save=async(title,opening)=>{
  const attempt=++saveAttempt;
  const beforeNav=opening.navigation,before=await saveSnapshot();
  const beforePosts=posts.length,beforePostRequests=calendarTrace.filter(row=>row.method==='POST'&&row.state==='requested').length;
  const assertNoNavigation=async()=>{
   assert.deepEqual(navigationSnapshot(),beforeNav,'Opening and saving must not initiate, commit or leave pending any main-frame navigation');
   const after=await saveSnapshot();
   assert.equal(after.documentId,opening.documentId,'Opening and saving must stay in the same real document');
   assert.equal(after.unloads,opening.unloads,'Opening and saving must not unload the original document');
   return after;
  };
  try{
   await assertNoNavigation();
   await page.getByLabel('عنوان رویداد').fill(title);
   await assertNoNavigation();
   const button=page.getByRole('button',{name:'ذخیره رویداد'});
   if(isWebkit){
    // Playwright can wait on a pending navigation before locator actions.
    // Test real mobile input, never a DOM-triggered click or forced submit.
    // The explicit navigation assertions below still reject any real reload.
    await button.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});window.__roozSaveGeometry=null});
    const handle=await page.waitForFunction(()=>{
     const el=document.querySelector('button.event-save[aria-label="ذخیره رویداد"]');
     if(!el||el.disabled||!el.form){window.__roozSaveGeometry=null;return false}
     const rect=el.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
     if(rect.width<=0||rect.height<=0||x<0||y<0||x>=innerWidth||y>=innerHeight||!el.contains(document.elementFromPoint(x,y))){window.__roozSaveGeometry=null;return false}
     const prior=window.__roozSaveGeometry,count=prior&&Math.abs(prior.x-x)<1&&Math.abs(prior.y-y)<1?prior.count+1:0;
     window.__roozSaveGeometry={x,y,count};
     return count>=2?{x,y}:false;
    },null,{polling:'raf',timeout:9000});
    const point=await handle.jsonValue();await handle.dispose();
    assert.ok(point&&Number.isFinite(point.x)&&Number.isFinite(point.y),'Actual mobile save reaches an enabled stable hit target');
    await assertNoNavigation();
    await page.touchscreen.tap(point.x,point.y);
   }else await button.click();
   await page.getByLabel('عنوان رویداد').waitFor({state:'hidden'});
   const after=await assertNoNavigation();
   assert.equal(after.clicks-before.clicks,1,'Actual native save button received exactly one trusted click');
   assert.equal(after.submits-before.submits,1,'Actual form received exactly one trusted native submit');
   assert.equal(after.prevented-before.prevented,1,'The app prevented native form submission (checked after its submit listener)');
   assert.equal(after.invalid-before.invalid,0);
   assert.ok(after.writes>before.writes,'Encrypted calendar write completed before closing the editor');
   const expectedKey=JSON.parse(sql.prepare("SELECT body FROM mu_records WHERE kind='offline_key' AND owner_id='a'").get().body).key;
   assert.deepEqual(await readDurableSave(title,expectedKey),{encrypted:true,owner:true,matching:1,private:true},'Exactly one own private pending edit persists in the actual encrypted vault');
   assert.equal(posts.length,beforePosts,'Offline save must not be transmitted');
   assert.equal(calendarTrace.filter(row=>row.method==='POST'&&row.state==='requested').length,beforePostRequests,'Offline save must not even request a network mutation');
   await assertNoNavigation();
   console.log('PASS: trusted native offline save, durably encrypted own draft, no POST or navigation',attempt);
  }catch(error){
   const state=await page.evaluate(()=>{
    const dialog=document.querySelector('.event-sheet');
    const button=dialog?.querySelector('button.event-save');
    const form=dialog?.querySelector('#event-editor');
    const alert=form?.querySelector('.form-error');
    const message=alert?.textContent??'';
    const failure=!alert?'none':alert.id==='event-title-error'?'title-validation':
     alert.id==='event-visibility-error'?'visibility-validation':
     /روی دستگاه ذخیره نشد|Could not save on this device/.test(message)?'vault-write':
     /برای این تغییر به اینترنت وصل شو|Reconnect to make this change/.test(message)?'needs-internet':'other-form-error';
    return {dialogOpen:!!dialog?.open,saveDisabled:button?.disabled??null,formAssociated:!!form&&button?.form===form,
     failure,networkOnline:navigator.onLine,focusedOnTitle:document.activeElement?.id==='event-title',
     visible:document.visibilityState==='visible',recent:window.__roozOfflineSaveTrace};
   }).catch(()=>null);
   console.error('OFFLINE_SAVE_UI_DIAGNOSTIC',JSON.stringify({attempt,state,navigation:{before:beforeNav,after:navigationSnapshot()},proof:await saveSnapshot().catch(()=>null)}));
   throw error;
  }
 };
 const offline=async value=>{
  disconnected=value;
  if(!isWebkit)await context.setOffline(value);
  for(const tab of context.pages())await tab.evaluate(on=>window.dispatchEvent(new Event(on?'online':'offline')),!value);
  if(value)await page.getByRole('button',{name:/آفلاین/}).waitFor();
 };
 await page.goto(origin);
 await waitFor(()=>sql.prepare("SELECT 1 FROM mu_records WHERE kind='offline_key'").get());
 await waitFor(()=>page.evaluate(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-'))));
 const firstSaveOpening=await saveOpeningBaseline();
 await offline(true);
 await page.locator('.fab').click();
 await save('Unsent event',firstSaveOpening);
 await page.getByText('Unsent event',{exact:true}).filter({visible:true}).first().waitFor();
 const secondSaveOpening=await saveOpeningBaseline();
 await page.locator('.event-card').filter({hasText:'Unsent event'}).first().click();
 await save('Offline edited',secondSaveOpening);
 await board();
 await page.getByLabel('کار شخصی جدید').fill('Local task');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).click();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 // Install a new shell while the API is unreachable. It must not clear the vault.
 if(!isWebkit)await context.setOffline(false);
 env.ROOZ_RELEASE_SHA='b'.repeat(40);
 await page.evaluate(async version=>{
  await navigator.serviceWorker.register('/sw.js?v='+version);
 },env.ROOZ_RELEASE_SHA);
 await waitFor(()=>page.evaluate(async version=>{
  const names=await caches.keys();
  return navigator.serviceWorker.controller?.scriptURL.endsWith(version)&&names.length===1&&names[0].endsWith(version);
 },env.ROOZ_RELEASE_SHA));
 if(!isWebkit)await context.setOffline(true);
 // Keep the automation context alive in WebKit while closing the only app tab.
 // The replacement is still blank until after the old app has been closed.
 const coldPage=await context.newPage();
 if(process.env.ROOZ_TEST_COLD_INDETERMINATE==='1')await coldPage.addInitScript(()=>{
  const marker='rooz-fixture-one-indeterminate-cold-read';
  if(sessionStorage.getItem(marker))return;
  const store=window.cookieStore;
  const get=store?.get;
  if(typeof get!=='function')return;
  const shim={get(name){
   if(name==='__Host-rooz_local'&&!sessionStorage.getItem(marker)){
    sessionStorage.setItem(marker,'1');
    return Promise.reject(new DOMException('Transient synthetic startup read failure','UnknownError'));
   }
   return get.call(store,name);
  }};
  Object.defineProperty(window,'cookieStore',{configurable:true,value:shim});
 });
 await page.close();
 page=coldPage;
 await page.goto(origin);
 if(process.env.ROOZ_TEST_COLD_INDETERMINATE==='1'){
  await waitFor(()=>page.evaluate(()=>sessionStorage.getItem('rooz-fixture-one-indeterminate-cold-read')==='1'));
  console.log('SYNTHETIC_COLD_READ_INDETERMINATE_ONCE');
 }
 await page.getByText('Offline edited',{exact:true}).filter({visible:true}).first().waitFor({timeout:22000});
 if(process.env.ROOZ_TEST_COLD_INDETERMINATE==='1')console.log('SYNTHETIC_COLD_DRAFT_VISIBLE');
 await board();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 const second=await context.newPage();
 await second.goto(origin);
 await second.getByText('Offline edited',{exact:true}).filter({visible:true}).first().waitFor();
 assert.equal(posts.length,0);
 await offline(false);
 await waitFor(()=>posts.length>0);
 for(let i=0;i<3;i++)await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 const records=kind=>sql.prepare('SELECT * FROM mu_records WHERE kind=?').all(kind);
 await waitFor(()=>records('personal_tasks').some(t=>JSON.parse(t.body).done===1));
 assert.equal(records('events').length,1);
 assert.equal(JSON.parse(records('events')[0].body).title,'Offline edited');
 assert.equal(records('personal_tasks').length,1);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM mu_notice_schedule').get().n,2);
 assert.equal(posts.filter(p=>p.action==='save'&&!p.event.id).length,1,JSON.stringify(posts));
 assert.ok(posts.every(p=>p.account==='a'));
 // A database write can be observed before the winning tab persists its
 // acknowledgement. Keep both tabs alive until the queue is confirmed clear.
 const pending=/ذخیره روی دستگاه|در حال همگام‌سازی/;
 for(const tab of [page,second]){
  await tab.getByRole('button',{name:pending}).waitFor({state:'hidden'});
 }
 await second.close();
 const boardFault=process.env.ROOZ_TEST_OFFLINE_BOARD_UPLINK==='1';
 if(boardFault){
  if(!isWebkit)throw Error('This test exercises the WebKit online-reported, unusable uplink');
  holdBoardUplink=true;
  await page.evaluate(()=>{
   const native=window.cookieStore;let armed=false;
   if(!native?.get)throw Error('Native Cookie Store required');
   addEventListener('offline',()=>{armed=true},{capture:true,once:true});
   Object.defineProperty(window,'cookieStore',{configurable:true,value:{get(name){
    if(armed&&name==='__Host-rooz_local'){armed=false;sessionStorage.setItem('rooz-board-view-proof','consumed');return Promise.reject(new DOMException('One synthetic native read failure','UnknownError'))}
    return native.get(name);
   }}});
  });
 }
 await offline(true);
 await page.getByRole('button',{name:/آفلاین/}).waitFor();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).waitFor();
 await page.getByRole('button',{name:pending}).waitFor();
 if(boardFault){
  await waitFor(()=>heldBoardReads.size>0);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('rooz-board-view-proof')),'consumed');
  // The real offline toggle succeeded before any network response was released.
  holdBoardUplink=false;for(const response of heldBoardReads)response.destroy();
 }
 const sent=posts.length;
 const expiryFault=process.env.ROOZ_TEST_COOKIESTORE_DENY_FAULT==='1';
 let releaseDenial,denialEntered;
 if(expiryFault){
  denialEntered=new Promise(entered=>{holdDeniedRead={entered,release:new Promise(release=>{releaseDenial=release})}});
 }
 account='expired';
 await offline(false);
 if(expiryFault){
  let deadline;
  try{
   await Promise.race([denialEntered,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('Expected denied calendar request did not reach the fixture')),9000)})]);
   await page.evaluate(()=>{
    const original=globalThis.cookieStore;
    if(!original?.get)throw Error('This regression needs a native Cookie Store');
    window.restoreFixtureCookieReader=()=>Object.defineProperty(window,'cookieStore',{configurable:true,value:original});
    Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(){throw Error('synthetic native reader unavailable after real denial')}}});
   });
  }finally{clearTimeout(deadline);releaseDenial()}
 }
 await page.getByText(/CALENDAR_401/).waitFor();
 if(expiryFault){
  await waitFor(()=>page.evaluate(async()=>{
   const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('rooz-local');request.onsuccess=()=>resolve(request.result);request.onerror=reject});
   try{
    const active=await new Promise((resolve,reject)=>{const request=db.transaction('vault').objectStore('vault').get('active');request.onsuccess=()=>resolve(request.result);request.onerror=reject});
    return active===undefined;
   }finally{db.close()}
  }));
  assert.equal((await context.cookies(origin)).some(cookie=>cookie.name==='__Host-rooz_local'),true,'Uncertain cookie identity did not blindly expire the existing browser cookie');
  await page.evaluate(()=>window.restoreFixtureCookieReader());
 }
 const observedDenials=expiredCalendarReads;
 assert.ok(observedDenials>0,'An actual 401 must have been observed');
 // The ordinary refresh interval is a minute. During this brief idle window
 // a lock echo would cause unprompted denied requests without user action.
 await new Promise(resolve=>setTimeout(resolve,450));
 assert.equal(expiredCalendarReads,observedDenials,'Lock broadcasts must not create another denied read');
 assert.equal(posts.length,sent);
 async function browserDevice(expected){
  // Require the real Secure host cookie and its readable browser lease, not
  // the occasionally stale DOM cache. Subsequent assertions still require B's
  // real offline key and completed app/replay behavior.
  const inJar=(await context.cookies(origin)).some(cookie=>cookie.name==='__Host-rooz_local'&&
   cookie.secure&&!cookie.httpOnly&&cookie.path==='/'&&/^[a-f0-9]{64}$/.test(cookie.value));
  const visible=await page.evaluate(async()=>{
   const cookie=globalThis.cookieStore? (await cookieStore.get('__Host-rooz_local'))?.value:
    document.cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith('__Host-rooz_local='))?.split('=')[1];
   return /^[a-f0-9]{64}$/.test(cookie||'');
  });
  return inJar===expected&&visible===expected;
 }
 async function login(id){
  await page.goto(origin+'/account');
  await waitFor(()=>browserDevice(false));
  account=id;
  await page.getByRole('link',{name:'Continue'}).click();
  await waitFor(()=>browserDevice(true));
 }
 await login('b');
 await waitFor(()=>records('offline_key').length===2);
 await board();
 await page.getByLabel('کار شخصی جدید').waitFor();
 assert.equal(await page.getByText('Local task',{exact:true}).count(),0);
 assert.equal(posts.length,sent);
 await login('a');
 await waitFor(()=>JSON.parse(records('personal_tasks')[0].body).done===0);
 assert.equal(posts.at(-1).account,'a');
 await page.getByText('Offline edited',{exact:true}).filter({visible:true}).first().waitFor();
 await page.getByRole('button',{name:pending}).waitFor({state:'hidden'});
 // Replacing a shell and recovering from expiry must retain an encrypted vault.
 assert.ok(await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('rooz-local');req.onsuccess=()=>resolve(req.result);req.onerror=reject});
  const rows=await new Promise((resolve,reject)=>{const req=db.transaction('vault').objectStore('vault').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=reject});
  db.close();
  return rows.length>=3&&rows.every(r=>r.iv.length===12&&r.cipher.byteLength>16&&Object.keys(r).length===2);
 }));
 // In this isolated synthetic browser only, verify its own durable encrypted
 // draft and active wrapper agree with the synthetic test service.
 const conflictState=async(record,title,expectedKey)=>page.evaluate(async ({record,title,expectedKey})=>{
  const decode=new TextDecoder();
  const key=hex=>crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g),h=>parseInt(h,16)),{name:'AES-GCM'},false,['decrypt']);
  const open=async(hex,value)=>JSON.parse(decode.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:value.iv},await key(hex),value.cipher)));
  const secret=globalThis.cookieStore?(await cookieStore.get('__Host-rooz_local'))?.value:
   document.cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith('__Host-rooz_local='))?.split('=')[1];
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('rooz-local');r.onsuccess=()=>resolve(r.result);r.onerror=reject});
  try{
   const [entry,own]=await new Promise((resolve,reject)=>{
    const tx=db.transaction('vault'),store=tx.objectStore('vault'),active=store.get('active'),vault=store.get('calendar:a');
    tx.oncomplete=()=>resolve([active.result,vault.result]);tx.onerror=()=>reject(Error('Synthetic vault read failed'));tx.onabort=tx.onerror;
   });
   if(!/^[a-f0-9]{64}$/.test(secret||'')||!entry||!own)return {owner:false,keyMatches:false,queued:0};
   const access=await open(secret,entry);
   if(access.account!=='a'||access.key!==expectedKey)return {owner:access.account==='a',keyMatches:false,queued:0};
   const state=await open(access.key,own);
   const pending=state.queue.filter(op=>op.record===record&&op.body.event?.title===title);
   const saved=state.calendar.events.find(event=>event.id===record);
   return {owner:state.calendar.me==='a',keyMatches:true,queued:pending.length,
    flags:pending.map(op=>({personal:op.personal===true,own:op.account==='a'&&op.space===null,
     conflict:op.conflict===true,reviewOnly:op.reviewOnly===true,revision:op.body.event.revision,attempts:op.attempts})),
    queueTotal:state.queue.length,serverRevision:saved?.revision??null,draftInSnapshot:saved?.title===title};
  }finally{db.close()}
 },{record,title,expectedKey}).catch(()=>({readability:'unavailable'}));
 const pendingTitle='My conflicting edit';
 const expectedOfflineKey=JSON.parse(records('offline_key').find(r=>r.id==='offline:a').body).key;
 const row=records('events')[0];
 const beforeConflictPosts=posts.length;
 const conflictSaveOpening=await saveOpeningBaseline();
 await offline(true);
 await page.locator('.event-card').filter({hasText:'Offline edited'}).first().click();
 await save(pendingTitle,conflictSaveOpening);
 const beforeConflict=await conflictState(row.id,pendingTitle,expectedOfflineKey);
 console.log('SYNTHETIC_CONFLICT_BEFORE_SERVER',JSON.stringify(beforeConflict));
 assert.equal(beforeConflict.owner,true,'Offline draft is owned by the current synthetic account');
 assert.equal(beforeConflict.keyMatches,true,'Offline wrapper key matches the synthetic current account key');
 assert.equal(beforeConflict.queued,1,'Closing the editor must follow persisting exactly one own draft');
 assert.equal(beforeConflict.flags[0].personal&&beforeConflict.flags[0].own,true);
 assert.equal(beforeConflict.flags[0].revision,row.revision,'Durable draft preserves the edited server revision');
 assert.equal(posts.length,beforeConflictPosts,'No conflict draft POST acknowledges before reconnect');
 await page.getByText(pendingTitle,{exact:true}).filter({visible:true}).first().waitFor();
 sql.prepare('UPDATE mu_records SET revision=revision+1, body=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.body),title:'Other device'}),row.id);
 await offline(false);
 try{
  await page.getByText('Other device',{exact:true}).filter({visible:true}).first().waitFor();
  await page.getByRole('button',{name:/نیاز به بررسی/}).click({timeout:22000});
  const after=await conflictState(row.id,pendingTitle,expectedOfflineKey);
  console.log('SYNTHETIC_CONFLICT_AFTER_SERVER',JSON.stringify(after));
  assert.equal(after.keyMatches,true);assert.equal(after.queued,1);assert.equal(after.flags[0].conflict,true);
 }catch(error){
  console.log('SYNTHETIC_CONFLICT_FAILURE',JSON.stringify({vault:await conflictState(row.id,pendingTitle,expectedOfflineKey),posts:posts.slice(beforeConflictPosts).map(p=>({action:p.action,forEditedEvent:p.event?.id===row.id,own:p.account==='a'}))}));
  const observed=await page.evaluate(()=>({
   onLine:navigator.onLine,
   appHasLocalDevice:document.cookie.split(';').some(x=>x.trim().startsWith('__Host-rooz_local=')),
   calendarNotifications:[...document.querySelectorAll('button')].map(x=>x.textContent?.trim()).filter(x=>/آفلاین|همگام‌سازی|نیاز به بررسی|روی دستگاه/.test(x||'')).slice(0,5),
   eventTitles:[...document.querySelectorAll('.event-card')].slice(0,3).map(x=>x.innerText.split('\n')[0]),
  })).catch(()=>null);
  console.error('Offline conflict transition diagnostics',JSON.stringify({engine:isWebkit?'webkit':'chromium',observed,calendarTrace:calendarTrace.slice(-16)}));
  throw error;
 }
 await page.getByText('My conflicting edit',{exact:true}).waitFor();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'استفاده از نسخهٔ سرور'}).click();
 await page.getByText('My conflicting edit',{exact:true}).waitFor({state:'hidden'});
 assert.equal(JSON.parse(records('events')[0].body).title,'Other device');
 const deletionSaveOpening=await saveOpeningBaseline();
 await offline(true);
 await page.locator('.event-card').filter({hasText:'Other device'}).first().click();
 await save('Pending deletion conflict',deletionSaveOpening);
 sql.prepare('DELETE FROM mu_records WHERE id=?').run(row.id);
 await offline(false);
 await page.getByRole('button',{name:/نیاز به بررسی/}).waitFor();
 assert.equal(records('events').length,0);
 const restricted=await context.newPage();
 await restricted.addInitScript(()=>Object.defineProperty(window,'indexedDB',{get(){throw new DOMException('Denied','SecurityError')}}));
 await restricted.goto(origin+'/?page=board');
 await restricted.getByText('Local task',{exact:true}).waitFor();
 await restricted.getByText(/ذخیره روی دستگاه در دسترس نیست/).waitFor();
 await restricted.close();
 // Seed authorized online data in the test DB plus a legacy encrypted
 // snapshot from a previously cached shell. No real or remote accounts.
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
 const fixtureEvent=sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)");
 for(const [id,scope,owner,title,shared] of [['own-private','a','a','Own offline calendar',0],['partner-online','b','b','Partner authorized calendar',0],['own-shared','pair','a','Shared calendar only',1]]){
  fixtureEvent.run(id,scope,owner,JSON.stringify({title,date:today,start:'09:00',end:'10:00',category:'personal',color:'#baa6da',notes:'',visibility:'details',shared,invitation_status:'accepted',repeat_rule:'none'}),Date.now());
 }
 const fixtureGoal=sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at) VALUES(?,?,?,?,90,?,?,'daily',30,'manual',?,?)");
 fixtureGoal.run('secret-shared-goal','a','pair','Couple goal online only',today,today,Date.now(),Date.now());
 fixtureGoal.run('own-offline-goal','a','a','Own goal offline',today,today,Date.now(),Date.now());
 const bottom=()=>page.locator('.bottom-nav');
 const visibleEvent=(title)=>page.getByText(title,{exact:true}).filter({visible:true}).first();
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).waitFor();
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).click();
 await visibleEvent('Partner authorized calendar').waitFor();
 await visibleEvent('Shared calendar only').waitFor();
 await bottom().getByRole('button',{name:'هدف‌های من',exact:true}).click();
 const ownGoal=page.locator('.goal-card').filter({hasText:'Own goal offline'});
 const sharedGoal=page.locator('.goal-card').filter({hasText:'Couple goal online only'});
 await sharedGoal.getByRole('button',{name:/شروع تمرکز/}).click();
 await page.locator('.goal-timer').getByText('Couple goal online only').waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('rooz-goal-timer:a')),null);
 await bottom().getByRole('button',{name:'زمان ما',exact:true}).click();
 await offline(true);
 await visibleEvent('Partner authorized calendar').waitFor({state:'hidden'});
 await visibleEvent('Shared calendar only').waitFor({state:'hidden'});
 await page.getByText('برای دیدن برنامه‌های مشترک و اطلاعات پارتنر به اینترنت وصل شو.',{exact:true}).waitFor();
 await bottom().getByRole('button',{name:'روز من',exact:true}).click();
 await visibleEvent('Own offline calendar').waitFor();
 // A legacy shared focus timer can be stored on disk by the old shell; the
 // new shell must not show it, and starting an own goal still works offline.
 await page.evaluate(()=>localStorage.setItem('rooz-goal-timer:a',JSON.stringify({goal_id:'secret-shared-goal',elapsed:61000,started:null})));
 await bottom().getByRole('button',{name:'هدف‌های من',exact:true}).click();
 await ownGoal.waitFor();
 await sharedGoal.waitFor({state:'hidden'});
 await page.locator('.goal-timer').waitFor({state:'hidden'});
 await ownGoal.getByRole('button',{name:/شروع تمرکز/}).click();
 await page.locator('.goal-timer').getByText('Own goal offline').waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rooz-goal-timer:a')).goal_id),'own-offline-goal');
 const testVault=async mutate=>page.evaluate(async ({mutate,today})=>{
  const enc=new TextEncoder(),dec=new TextDecoder();
  function key(hex){return crypto.subtle.importKey('raw',Uint8Array.from(hex.match(/../g),v=>parseInt(v,16)),{name:'AES-GCM'},false,['encrypt','decrypt'])}
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('rooz-local');req.onsuccess=()=>resolve(req.result);req.onerror=reject});
  function get(id){return new Promise((resolve,reject)=>{const req=db.transaction('vault').objectStore('vault').get(id);req.onsuccess=()=>resolve(req.result);req.onerror=reject})}
  async function open(k,entry){return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv},k,entry.cipher)))}
  const secret=document.cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith('__Host-rooz_local=')).split('=')[1];
  const access=await open(await key(secret),await get('active'));
  if(access.account!=='a')throw Error('Synthetic fixture account mismatch');
  const id='calendar:a',k=await key(access.key),state=await open(k,await get(id));
  if(mutate){
   // Keep the current version marker to emulate an old tab unaware of it.
   state.calendar.couple='legacy-pair';
   state.calendar.members.push({id:'legacy-peer',name:'Legacy private partner name'});
   state.calendar.events.push({id:'legacy-event',owner_id:'legacy-peer',title:'Legacy private partner event',date:today,shared:0});
   state.calendar.tasks.push({id:'legacy-task',title:'Legacy shared task'});
   state.queue.push({id:'legacy-edit',created:1,account:'a',space:'legacy-pair',record:'legacy-task',attempts:0,next:0,body:{action:'task_toggle',id:'legacy-task',done:true,title:'Legacy shared draft body'}});
   const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(state)));
   await new Promise((resolve,reject)=>{const tx=db.transaction('vault','readwrite');tx.objectStore('vault').put({iv,cipher},id);tx.oncomplete=resolve;tx.onerror=reject;});
  }
  db.close();
  return {hasLegacy:JSON.stringify(state).includes('Legacy '),review:state.queue.some(op=>op.body.action==='review_only'),hasOwn:state.calendar.events.some(event=>event.title==='Own offline calendar')};
 },{mutate,today});
 await testVault(true);
 await page.close();
 page=await context.newPage();
 await page.goto(origin);
 await visibleEvent('Own offline calendar').waitFor();
 assert.deepEqual(await testVault(false),{hasLegacy:false,review:true,hasOwn:true});
 await board();
 await page.getByLabel('کار شخصی جدید').fill('Personal across disconnect');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByText('Personal across disconnect',{exact:true}).filter({visible:true}).first().waitFor();
 const counterpart=new Request(origin+'/api/calendar',{method:'POST',headers:{Origin:origin,Cookie:api.sessionCookie+'='+'b'.repeat(64)},body:JSON.stringify({action:'disconnect',confirm:true,account:'b',space:'pair'})});
 assert.equal((await api.dataRequest(counterpart,env)).status,200);
 await offline(false);
 await waitFor(()=>records('personal_tasks').some(row=>JSON.parse(row.body).title==='Personal across disconnect'));
 assert.ok(posts.some(body=>body.title==='Personal across disconnect'&&body.account==='a'&&body.space===null));
 assert.ok(posts.every(body=>body.id!=='legacy-task'&&body.space!=='legacy-pair'));
 await bottom().getByRole('button',{name:'زمان من',exact:true}).click();
 await visibleEvent('Partner authorized calendar').waitFor({state:'hidden'});
 await visibleEvent('Shared calendar only').waitFor({state:'hidden'});

 await board();
 await offline(true);
 await page.evaluate(()=>{
  IDBObjectStore.prototype.put=()=>{throw new DOMException('Full','QuotaExceededError')};
 });
 const draft=page.getByLabel('کار شخصی جدید');
 await draft.click();
 await draft.pressSequentially('Keep this draft');
 assert.equal(await draft.inputValue(),'Keep this draft');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByText(/روی دستگاه ذخیره نشد/).waitFor();
 assert.equal(await page.getByLabel('کار شخصی جدید').inputValue(),'Keep this draft');
 assert.equal(records('personal_tasks').length,2);
 assert.deepEqual(errors,[]);
 console.log('PASS offline shell, encrypted restart, edits, dependent toggle, lost response, reminder projection, two tabs, repeated reconnects, expiry account isolation, legacy-vault privacy scrub, online-only shared goal focus and personal replay across disconnect');
}finally{
 await browser?.close();
 server?.close();
 sql.close();
 rmSync(dir,{recursive:true,force:true});
}
