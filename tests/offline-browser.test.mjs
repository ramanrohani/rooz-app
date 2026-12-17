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
 await build({stdin:{contents:"export * from './lib/multiuser-data';export * from './lib/multiuser-auth';export * from './lib/offline-key';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:dir+'/server.mjs'});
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
 let account='a',drop=true,disconnected=false;
 const posts=[];
 const files=['/sw.js','/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png'];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  const url=new URL(req.url,origin);
  res.setHeader('Cache-Control','private, no-store');
  // During the worker update only static files are available. A complete
  // response prevents WebKit from replaying a reset GET after reconnection.
  if(disconnected&&(url.pathname==='/'||url.pathname.startsWith('/api/'))){
   res.writeHead(503);res.end();return;
  }
  if(url.pathname==='/account'){
   const login=api.localCookie(new Response(null,{headers:{'Set-Cookie':'fixture=; Path=/; Secure; Max-Age=0'}}));
   res.setHeader('Set-Cookie',login.headers.getSetCookie());
   res.setHeader('Content-Type','text/html');
   res.end('<a href="/">Continue</a>');return;
  }
  const path=url.pathname==='/'?'/offline-app.html':url.pathname;
  if(files.includes(path)){
   res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html; charset=utf-8');
   if(path==='/offline-app.html'&&api.needsDevice(req.headers.cookie||''))res.setHeader('Set-Cookie',api.localCookie(new Response(),true).headers.get('Set-Cookie'));
   res.end(readFileSync('public'+path));return;
  }
  if(!['/api/calendar','/api/offline-key'].includes(path)){res.writeHead(404);res.end('{}');return}
  let body='';
  for await(const chunk of req)body+=chunk;
  const cookie=(req.headers.cookie||'')+'; '+api.sessionCookie+'='+account.repeat(64);
  const request=new Request(url,{method:req.method,headers:{...req.headers,cookie},body:body||undefined});
  const response=await (path==='/api/calendar'?api.dataRequest:api.offlineKey)(request,env);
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
 context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
 let page=await context.newPage();
 async function waitFor(check){
  for(let n=0;n<120;n++){if(await check())return;await new Promise(resolve=>setTimeout(resolve,100))}
  throw Error('Timed out. '+errors.join(',')+' '+(await page.locator('body').innerText()).slice(-700)+' '+JSON.stringify(posts));
 }
 const board=()=>page.locator('.bottom-nav').getByRole('button',{name:'کارها',exact:true}).click();
 // Short timeline tracks deliberately hide their text. Wait for the visible event card.
 const visibleEvent=(tab,title)=>tab.locator('.event-card').getByText(title,{exact:true}).filter({visible:true}).first();
 const save=async title=>{
  await page.getByLabel('عنوان رویداد').fill(title);
  await page.getByRole('button',{name:'ذخیره رویداد'}).click();
  await page.getByLabel('عنوان رویداد').waitFor({state:'hidden'});
  await visibleEvent(page,title).waitFor();
 };
 // WebKit offline emulation can block the navigation itself, while Chromium
 // can still fetch from a worker. Stop the origin for both engines.
 const port=server.address().port;
 async function network(available){
  if(available)await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  else await new Promise(resolve=>{
   server.close(resolve);
   server.closeAllConnections();
  });
  if(!isWebkit)await context.setOffline(!available);
 }
 const offline=async value=>{
  disconnected=value;
  await network(!value);
  for(const tab of context.pages())await tab.evaluate(on=>window.dispatchEvent(new Event(on?'online':'offline')),!value);
  if(value)await page.getByRole('button',{name:/آفلاین/}).waitFor();
 };
 await page.goto(origin);
 await waitFor(()=>sql.prepare("SELECT 1 FROM mu_records WHERE kind='offline_key'").get());
 await waitFor(()=>page.evaluate(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-'))));
 await offline(true);
 await page.locator('.fab').click();
 await save('Unsent event');
 await visibleEvent(page,'Unsent event').waitFor();
 await page.locator('.event-card').filter({hasText:'Unsent event'}).first().click();
 await save('Offline edited');
 await board();
 await page.getByLabel('کار شخصی جدید').fill('Local task');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).click();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 // Install a new shell while the API is unreachable. It must not clear the vault.
 await network(true);
 env.ROOZ_RELEASE_SHA='b'.repeat(40);
 await page.evaluate(async version=>{
  await navigator.serviceWorker.register('/sw.js?v='+version);
 },env.ROOZ_RELEASE_SHA);
 await waitFor(()=>page.evaluate(async version=>{
  const names=await caches.keys();
  return navigator.serviceWorker.controller?.scriptURL.endsWith(version)&&names.length===1&&names[0].endsWith(version);
 },env.ROOZ_RELEASE_SHA));
 await network(false);
 await page.close();
 page=await context.newPage();
 await page.goto(origin);
 await visibleEvent(page,'Offline edited').waitFor();
 await board();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 const second=await context.newPage();
 await second.goto(origin);
 await visibleEvent(second,'Offline edited').waitFor();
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
 await offline(true);
 await page.getByRole('button',{name:/آفلاین/}).waitFor();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).waitFor();
 await page.getByRole('button',{name:pending}).waitFor();
 const sent=posts.length;
 account='expired';
 await offline(false);
 await page.getByText(/CALENDAR_401/).waitFor();
 assert.equal(posts.length,sent);
 async function login(id){
  await page.goto(origin+'/account');
  await waitFor(async()=>api.needsDevice(await page.evaluate(()=>document.cookie)));
  account=id;
  await page.getByRole('link',{name:'Continue'}).click();
  await waitFor(async()=>!api.needsDevice(await page.evaluate(()=>document.cookie)));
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
 await visibleEvent(page,'Offline edited').waitFor();
 await page.getByRole('button',{name:pending}).waitFor({state:'hidden'});
 // Replacing a shell and recovering from expiry must retain an encrypted vault.
 assert.ok(await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('rooz-local');req.onsuccess=()=>resolve(req.result);req.onerror=reject});
  const rows=await new Promise((resolve,reject)=>{const req=db.transaction('vault').objectStore('vault').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=reject});
  db.close();
  return rows.length>=3&&rows.every(r=>r.iv.length===12&&r.cipher.byteLength>16&&Object.keys(r).length===2);
 }));
 await offline(true);
 await page.locator('.event-card').filter({hasText:'Offline edited'}).first().click();
 await save('My conflicting edit');
 const row=records('events')[0];
 sql.prepare('UPDATE mu_records SET revision=revision+1, body=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.body),title:'Other device'}),row.id);
 await offline(false);
 await visibleEvent(page,'Other device').waitFor();
 await page.getByRole('button',{name:/نیاز به بررسی/}).click();
 await page.getByText('My conflicting edit',{exact:true}).waitFor();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'استفاده از نسخهٔ سرور'}).click();
 await page.getByText('My conflicting edit',{exact:true}).waitFor({state:'hidden'});
 assert.equal(JSON.parse(records('events')[0].body).title,'Other device');
 await offline(true);
 await page.locator('.event-card').filter({hasText:'Other device'}).first().click();
 await save('Pending deletion conflict');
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
 // A fresh authorized pair view is online-only, including an event owned by A
 // that belongs to the shared space. A personal write remains replayable even
 // if the other member disconnects while A is offline.
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple'); INSERT INTO mu_members VALUES('a','pair','couple'),('b','pair','couple')");
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
 const fixtureEvent=sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)");
 for(const [id,scope,owner,title,shared] of [['own-private','a','a','Own offline calendar',0],['partner-online','b','b','Partner authorized calendar',0],['own-shared','pair','a','Shared calendar only',1]]){
  fixtureEvent.run(id,scope,owner,JSON.stringify({title,date:today,start:'09:00',end:'10:00',category:'personal',color:'#baa6da',notes:'',visibility:'details',shared,invitation_status:'accepted',repeat_rule:'none'}),Date.now());
 }
 const bottom=page.locator('.bottom-nav');
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await bottom.getByRole('button',{name:'زمان ما',exact:true}).click();
 await visibleEvent(page,'Partner authorized calendar').waitFor();
 await visibleEvent(page,'Shared calendar only').waitFor();
 await offline(true);
 await page.getByText('Partner authorized calendar',{exact:true}).waitFor({state:'hidden'});
 await page.getByText('Shared calendar only',{exact:true}).waitFor({state:'hidden'});
 await page.getByText(/برای دیدن برنامه‌های مشترک و اطلاعات پارتنر/).waitFor();
 await bottom.getByRole('button',{name:'روز من',exact:true}).click();
 await visibleEvent(page,'Own offline calendar').waitFor();
 await offline(false);
 await bottom.getByRole('button',{name:'زمان ما',exact:true}).click();
 await visibleEvent(page,'Partner authorized calendar').waitFor();
 await offline(true);
 await board();
 await page.getByLabel('کار شخصی جدید').fill('Personal across disconnect');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByRole('strong').filter({hasText:'Personal across disconnect'}).waitFor();
 const counterpart=new Request(origin+'/api/calendar',{method:'POST',headers:{Origin:origin,Cookie:api.sessionCookie+'='+'b'.repeat(64)},body:JSON.stringify({action:'disconnect',confirm:true,account:'b',space:'pair'})});
 assert.equal((await api.dataRequest(counterpart,env)).status,200);
 await offline(false);
 await waitFor(()=>records('personal_tasks').some(row=>JSON.parse(row.body).title==='Personal across disconnect'));
 assert.ok(posts.some(body=>body.title==='Personal across disconnect'&&body.account==='a'&&body.space===null));
 await bottom.getByRole('button',{name:'زمان من',exact:true}).click();
 await page.getByText('Partner authorized calendar',{exact:true}).waitFor({state:'hidden'});
 await page.getByText('Shared calendar only',{exact:true}).waitFor({state:'hidden'});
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
 console.log('PASS offline shell, encrypted restart, edits, dependent toggle, lost response, reminder projection, two tabs, repeated reconnects, expiry, account isolation, offline partner redaction and personal replay across a disconnect');
}catch(error){
 for(const tab of browser?.contexts()[0]?.pages()||[]){
  console.log('Offline fixture',await tab.evaluate(()=>({
   title:document.title,controlled:!!navigator.serviceWorker.controller,
   hasDevice:document.cookie.includes('__Host-rooz_local='),
   status:document.querySelector('[aria-live="polite"]')?.textContent,
   events:Array.from(document.querySelectorAll('.event-title'),e=>e.textContent),
   error:document.querySelector('.connection-error')?.textContent
  })).catch(()=>null));
 }
 throw error;
}finally{
 await browser?.close();
 server?.close();
 sql.close();
 rmSync(dir,{recursive:true,force:true});
}
