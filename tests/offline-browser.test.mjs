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
  if(disconnected){res.destroy();return}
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
 const save=async title=>{
  await page.getByLabel('عنوان رویداد').fill(title);
  await page.getByRole('button',{name:'ذخیره رویداد'}).click();
  await page.getByLabel('عنوان رویداد').waitFor({state:'hidden'});
 };
 const offline=async value=>{
  disconnected=value;
  if(!isWebkit)await context.setOffline(value);
  for(const tab of context.pages())await tab.evaluate(on=>window.dispatchEvent(new Event(on?'online':'offline')),!value);
 };
 await page.goto(origin);
 await waitFor(()=>sql.prepare("SELECT 1 FROM mu_records WHERE kind='offline_key'").get());
 await waitFor(()=>page.evaluate(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).some(k=>k.startsWith('rooz-static-v4-'))));
 await offline(true);
 await page.locator('.fab').click();
 await save('Unsent event');
 await page.getByText('Unsent event',{exact:true}).first().waitFor();
 await page.locator('.event-card').filter({hasText:'Unsent event'}).first().click();
 await save('Offline edited');
 await board();
 await page.getByLabel('کار شخصی جدید').fill('Local task');
 await page.getByRole('button',{name:'ذخیره کار شخصی'}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).click();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 await page.close();
 page=await context.newPage();
 await page.goto(origin);
 await page.getByText('Offline edited',{exact:true}).first().waitFor();
 await board();
 await page.getByRole('button',{name:'انجام نشده',exact:true}).waitFor();
 const second=await context.newPage();
 await second.goto(origin);
 await second.getByText('Offline edited',{exact:true}).first().waitFor();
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
 await second.close();
 await offline(true);
 await page.getByRole('button',{name:'انجام نشده',exact:true}).click();
 await page.getByRole('button',{name:'انجام شد',exact:true}).waitFor();
 const sent=posts.length;
 account='expired';
 await offline(false);
 await page.getByText(/CALENDAR_401/).waitFor();
 assert.equal(posts.length,sent);
 account='b';
 await page.reload();
 await waitFor(()=>records('offline_key').length===2);
 await board();
 await page.getByLabel('کار شخصی جدید').waitFor();
 assert.equal(await page.getByText('Local task',{exact:true}).count(),0);
 assert.equal(posts.length,sent);
 await context.clearCookies();
 account='a';
 await page.reload();
 await waitFor(()=>JSON.parse(records('personal_tasks')[0].body).done===0);
 assert.equal(posts.at(-1).account,'a');
 assert.deepEqual(errors,[]);
 console.log('PASS offline shell, encrypted restart, edits, dependent toggle, lost response, reminder projection, two tabs, repeated reconnects, expiry and account isolation');
}finally{
 await browser?.close();
 server?.close();
 sql.close();
 rmSync(dir,{recursive:true,force:true});
}
