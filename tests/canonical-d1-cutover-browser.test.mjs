import assert from 'node:assert/strict';
import {createHash,X509Certificate,randomBytes} from 'node:crypto';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {database,wrapSqliteD1} from './helpers/d1.mjs';
import {DatabaseSync} from 'node:sqlite';
import {buildOffline} from '../scripts/build-offline.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const dir=mkdtempSync(tmpdir()+'/rooz-cutover-');
const old=database(),fresh=database(),records=new DatabaseSync(':memory:'),checkpoint=new DatabaseSync(':memory:');
let server,browser,origin;
try{
 await buildOffline();
 const shell=readFileSync('public/offline-app.html','utf8');
 const api=await importTestBundle("export {default as worker} from './worker/index';export {passwordHash,digest} from './lib/multiuser-auth';export {initializeDeletionLedger} from './lib/account-deletion-ledger';export {createD1LedgerStore} from './lib/deletion-ledger-d1'",{
  define:{'import.meta.env.DEV':'false'},
  plugins:[{name:'fixture-app-shell-only',setup(builder){
   builder.onResolve({filter:/^vinext\/server\/fetch-handler$/},()=>({path:'fixture-shell',namespace:'fixture'}));
   builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default {async fetch(){return new Response('+JSON.stringify(shell)+',{headers:{"Content-Type":"text/html; charset=utf-8"}})}}'}));
  }}],
 });
 const schema=readFileSync('deletion-ledger-migrations/0001_deletion_ledger.sql','utf8');records.exec(schema);checkpoint.exec(schema);
 const key=()=>randomBytes(32).toString('base64url'),ledger=wrapSqliteD1(records),authority=wrapSqliteD1(checkpoint),root=key(),data=key();await api.initializeDeletionLedger(api.createD1LedgerStore(ledger,authority),root,{dataKeys:data});
 const stagingOrigin='https://therealraman.shop',freshSha='b'.repeat(40),freshMode={APP_ORIGIN:stagingOrigin,APP_ENV:'staging',AUTH_MODE:'multiuser',ROOZ_RELEASE_SHA:freshSha,STAGING_GOOGLE_DISABLED:'true',STAGING_GOOGLE_DISABLED_APPROVED_SHA:freshSha,STAGING_TELEGRAM_DISABLED:'true',STAGING_TELEGRAM_DISABLED_APPROVED_SHA:freshSha,ACCOUNT_DELETION_ENABLED:'true',ACCOUNT_DELETION_DEDICATED_CRON:'true',DELETION_LEDGER_DB:ledger,DELETION_CHECKPOINT_DB:authority,DELETION_LEDGER_ENCRYPTION_KEY:root,DELETION_LEDGER_DATA_KEYS:data,GOOGLE_TOKEN_ENCRYPTION_KEY:key(),PUSH_ENCRYPTION_KEY:key(),ADMIN_TOTP_KEY:'a'.repeat(64),MAIL_API_KEY:'mock-only',MAIL_FROM:'Rooz <no-reply@therealraman.shop>',CAMPAIGN_TELEGRAM_ENABLED:'false'};
 const client=await build({stdin:{contents:"export {connect,notifyTabs} from './lib/offline-store'; export {operation,enqueue} from './lib/offline-operations'",resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
 const password='local-synthetic-cutover-pass',hash=await api.passwordHash(password);
 function seed(state,id,email,name){
  state.sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,email,name,hash);
  state.sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id+'-solo');
  state.sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id+'-solo');
 }
 seed(old,'old-a','owner@example.test','Old owner sentinel');
 seed(old,'old-b','partner@example.test','Old partner sentinel');
 old.sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('old-pair','couple'); INSERT INTO mu_members VALUES('old-a','old-pair','couple'),('old-b','old-pair','couple')");
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
 for(const [id,owner,title] of [['old-event','old-a','Old personal sentinel'],['old-partner-event','old-b','Old partner event sentinel']]){
  old.sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)").run(id,owner+'-solo',owner,JSON.stringify({title,date:today,start:'09:00',end:'10:00',category:'personal',color:'#baa6da',notes:'',visibility:'details',shared:0,invitation_status:'none',repeat_rule:'none'}),Date.now());
 }
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',dir+'/key.pem','-out',dir+'/cert.pem'],{stdio:'ignore'});
 const assets=new Set(['/sw.js','/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png']);
 const posts=[],landing=[];
 let state=old,unavailable=false;
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},async(req,res)=>{
  try{
   const {pathname}=new URL(req.url,origin);
   if(unavailable&&(pathname==='/'||pathname.startsWith('/api/'))){res.destroy();return}
   if(pathname==='/fixture.mjs'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(client.outputFiles[0].contents);return}
   if(assets.has(pathname)){
    res.writeHead(200,{'Content-Type':pathname.endsWith('.js')?'text/javascript':pathname.endsWith('.css')?'text/css':pathname.endsWith('.png')?'image/png':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(readFileSync('public'+pathname));return;
   }
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const body=Buffer.concat(chunks);
   const chosen=state,env=chosen===old?{DB:chosen.db,AUTH_MODE:'multiuser',APP_ENV:'staging',APP_ORIGIN:origin,ROOZ_RELEASE_SHA:'a'.repeat(40)}:{DB:chosen.db,...freshMode};
   // The local HTTPS test adapter maps the same browser origin to the exact
   // canonical Worker origin when the fresh version is selected; no internet requests.
   const headersIn=new Headers(req.headers);if(chosen===fresh&&headersIn.get('origin')===origin)headersIn.set('origin',stagingOrigin);
   const response=await api.worker.fetch(new Request((chosen===old?origin:stagingOrigin)+req.url,{method:req.method,headers:headersIn,...(body.length?{body}: {})}),env,{waitUntil(work){void Promise.resolve(work).catch(()=>{})}});
   if(pathname==='/api/calendar'&&req.method==='POST')posts.push({store:chosen===old?'old':'fresh',account:JSON.parse(body.toString()).account,status:response.status});
   if(pathname==='/'&&chosen===fresh)landing.push({status:response.status,cleared:response.headers.getSetCookie().some(cookie=>cookie.startsWith('__Host-rooz_local=;')&&cookie.includes('Max-Age=0'))});
   const headers=Object.fromEntries(response.headers);delete headers['set-cookie'];
   if(response.headers.getSetCookie().length)headers['Set-Cookie']=response.headers.getSetCookie();
   res.writeHead(response.status,headers);res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){res.writeHead(500);res.end('Synthetic fixture error');console.error(error.message)}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin='https://127.0.0.1:'+server.address().port;
 const isWebkit=process.env.BROWSER==='webkit';
 const cert=new X509Certificate(readFileSync(dir+'/cert.pem'));
 const fingerprint=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await (isWebkit?webkit:chromium).launch({args:isWebkit?[]:['--ignore-certificate-errors-spki-list='+fingerprint],executablePath:isWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.setDefaultTimeout(12000);
 await context.route(new RegExp('^https?://(?!127\\.0\\.0\\.1:'+server.address().port+'/)'),r=>r.abort());
 let page=await context.newPage();
 const login=async()=>{assert.equal(await page.evaluate(password=>fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'owner@example.test',password})}).then(r=>r.status),password),200)};
 const visible=(title)=>page.getByText(title,{exact:true}).filter({visible:true}).first();
 const queueName='Old unsent task sentinel';
 await page.goto(origin+'/account?mode=login');
 await login();await page.goto(origin);
 await visible('Old personal sentinel').waitFor();
 await page.waitForFunction(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-')));
 await page.locator('.bottom-nav').getByRole('button',{name:'زمان ما',exact:true}).click();
 await visible('Old partner event sentinel').waitFor();
 await page.evaluate(async()=>{window.cutoverFixture=await import('/fixture.mjs')});
 unavailable=true;
 if(!isWebkit)await context.setOffline(true);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await page.getByRole('button',{name:/آفلاین/}).waitFor();
 await visible('Old partner event sentinel').waitFor({state:'hidden'});
 await page.locator('.bottom-nav').getByRole('button',{name:'روز من',exact:true}).click();
 await visible('Old personal sentinel').waitFor();
 // Real encrypted IDB operation using production connect/operation/enqueue (no fixture storage substitute).
 const queued=await page.evaluate(async title=>{
  const m=window.cutoverFixture,c=await m.connect();
  if(!c||c.account!=='old-a')throw Error('Old device not proven');
  const before=await c.transaction(),op=await m.operation(before.calendar,{action:'personal_save',title,date:'2027-01-01',time:'09:00',reminder_count:0,interval_minutes:15},crypto.randomUUID());
  if(!op)throw Error('Private operation not available');
  await c.transaction(state=>m.enqueue(state,op));
  m.notifyTabs('changed');
  return {op:op.body,account:op.account};
 },queueName);
 const readCipher=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('rooz-local',3);open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('vault','readonly'),r=tx.objectStore('vault').get('calendar:old-a');r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result?Array.from(new Uint8Array(r.result.cipher)):null);tx.oncomplete=()=>db.close()}
 }));
 const oldCipher=await readCipher();assert.ok(oldCipher?.length>0);
 const oldKey=old.sql.prepare("SELECT body FROM mu_records WHERE kind='offline_key' AND owner_id='old-a'").get().body;
 assert.equal(posts.length,0,'No old unsent task sent while disconnected');
 // Fully disconnected client can see own cache only. Once same-origin server
 // responds on fresh D1, its old authenticated cookie must be denied.
 await page.close();state=fresh;unavailable=false;
 if(!isWebkit)await context.setOffline(false);
 page=await context.newPage();assert.equal(fresh.sql.prepare('SELECT count(*) AS n FROM mu_users').get().n,0);
 await page.goto(origin);
 assert.equal(landing.at(-1)?.cleared,true,'Real Worker public response expires the stale wrapping cookie');
 assert.equal((await context.cookies(origin)).some(c=>c.name==='__Host-rooz_local'),false,'SW-mediated network navigation applies the expiry');
 assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),true,'Old SW still controls same canonical origin');
 assert.equal(await page.evaluate(async()=>fetch('/api/calendar',{credentials:'include'}).then(r=>r.status)),401,'Old session absent in new physical D1');
 await visible('Old personal sentinel').waitFor({state:'hidden'});
 await visible('Old partner event sentinel').waitFor({state:'hidden'});
 assert.deepEqual(await readCipher(),oldCipher,'Cookie expiry must not erase old encrypted vault');
 console.log('PASS: fresh empty D1 rejects old session, network landing expires wrapping cookie via real cached SW, archive unchanged');
 // Now disconnect again: old service worker may still serve its fallback
 // shell, but missing wrapping cookie cannot decrypt the old vault.
 unavailable=true;
 if(!isWebkit)await context.setOffline(true);
 await page.goto(origin);
 await page.waitForFunction(()=>!!document.querySelector('.app-shell'));
 await page.locator('.connection-error').waitFor({timeout:20000});
 assert.equal((await context.cookies(origin)).some(c=>c.name==='__Host-rooz_local'),false);
 await visible('Old personal sentinel').waitFor({state:'hidden'});
 await visible('Old partner event sentinel').waitFor({state:'hidden'});
 assert.equal(await page.getByText(queueName,{exact:true}).count(),0);
 assert.deepEqual(await readCipher(),oldCipher);
 // Complete a synthetic verified fresh registration for the SAME email, with
 // a distinct user id; the actual login endpoint and key provision are real.
 unavailable=false;if(!isWebkit)await context.setOffline(false);
 seed(fresh,'fresh-a','owner@example.test','Fresh owner sentinel');
 await page.goto(origin+'/account?mode=login');await login();await page.goto(origin);
 await page.waitForFunction(()=>document.querySelector('.sidebar-profile')?.textContent.includes('Fresh owner sentinel'));
 await page.waitForFunction(async()=>(await caches.keys()).some(k=>k.endsWith('b'.repeat(40))));
 assert.equal(await page.evaluate(async()=>{const m=await import('/fixture.mjs'),c=await m.connect();return c?.account}), 'fresh-a');
 await visible('Old personal sentinel').waitFor({state:'hidden'});
 await visible('Old partner event sentinel').waitFor({state:'hidden'});
 assert.equal(await page.getByText(queueName,{exact:true}).count(),0);
 assert.deepEqual(await readCipher(),oldCipher,'New account must retain but not decrypt the archived data');
 assert.equal(fresh.sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind IN ('events','personal_tasks')").get().n,0);
 assert.equal(posts.filter(p=>p.store==='fresh').length,0,'No automatic replay of archived outbox into fresh D1');
 const replay=await page.evaluate(async queued=>fetch('/api/calendar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...queued.op,account:queued.account,space:null})}).then(r=>r.status),queued);
 assert.equal(replay,409,'Even an explicit old-account queued POST under the fresh session must be rejected');
 assert.equal(fresh.sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind IN ('events','personal_tasks')").get().n,0);
 console.log('PASS: same-email fresh account has different identity/key; old cache and pending mutation do not cross D1; stale explicit POST 409');
 // Roll back the D1 binding in the fixture and re-login. Old per-account
 // encryption key is returned by actual offlineKey and archive replay stays
 // old. This is a synthetic rollback rehearsal, not a remote operation.
 await page.close();state=old;page=await context.newPage();
 await page.goto(origin+'/account?mode=login');await login();await page.goto(origin);
 await visible('Old personal sentinel').waitFor();
 await page.waitForFunction(()=>document.querySelector('.sidebar-profile')?.textContent.includes('Old owner sentinel'));
 for(let i=0;i<100&&!old.sql.prepare("SELECT 1 FROM mu_records WHERE kind='personal_tasks' AND json_extract(body,'$.title')=?").get(queueName);i++)await new Promise(resolve=>setTimeout(resolve,150));
 assert.equal(old.sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind='personal_tasks' AND json_extract(body,'$.title')=?").get(queueName).n,1,'Old queued draft survives rotation and replays exactly once into old D1');
 assert.equal(old.sql.prepare("SELECT body FROM mu_records WHERE kind='offline_key' AND owner_id='old-a'").get().body,oldKey,'Old account encryption key unchanged through validated re-login');
 assert.equal(fresh.sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind IN ('events','personal_tasks')").get().n,0);
 console.log('PASS: synthetic rollback/re-login restores old encrypted queue using unchanged old D1 key; task replays exactly once into old D1 only');
}finally{
 await browser?.close();
 server?.closeAllConnections();server?.close();
 old.sql.close();fresh.sql.close();records.close();checkpoint.close();rmSync(dir,{recursive:true,force:true});
}
