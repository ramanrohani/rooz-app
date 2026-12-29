import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

// Normal sign-in responses for fixture accounts set a different slot per
// session. The real browser cookie jar and encrypted IndexedDB are not mocked.
const accounts={a:{device:'a'.repeat(64),key:'1'.repeat(64)},b:{device:'b'.repeat(64),key:'2'.repeat(64)},
 aReturn:{device:'c'.repeat(64),key:'1'.repeat(64)},bReturn:{device:'d'.repeat(64),key:'2'.repeat(64)},bAgain:{device:'e'.repeat(64),key:'2'.repeat(64)}};
const dir=mkdtempSync(tmpdir()+'/rooz-lease-');
const windowsSSL='C:/Program Files/Git/usr/bin/openssl.exe';
let server,browser,origin;
try{
 execFileSync(existsSync(windowsSSL)?windowsSSL:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'pipe'});
 const source=await build({stdin:{contents:"export {captureDevice,connect,forgetDevice} from './lib/offline-store';export {operation,enqueue} from './lib/offline-operations';",resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
 const keyRequests=[];
 server=createServer({key:readFileSync(dir+'/key.pem'),cert:readFileSync(dir+'/cert.pem')},(req,res)=>{
  const path=new URL(req.url,origin).pathname;
  res.setHeader('Cache-Control','private, no-store');
  if(path==='/'){
   res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Synthetic offline lease</title>');
  }
  if(path==='/fixture.mjs'){
   res.setHeader('Content-Type','text/javascript');return res.end(source.outputFiles[0].contents);
  }
  if(path.startsWith('/session/')&&req.method==='POST'){
   const session=path.slice('/session/'.length),selected=accounts[session];
   if(!selected){res.writeHead(404);return res.end()}
   res.setHeader('Set-Cookie',[
    '__Host-rooz_local='+selected.device+'; Path=/; Secure; SameSite=Strict; Max-Age=86400',
    'offline_fixture='+session+'; Path=/; Secure; SameSite=Strict; HttpOnly',
   ]);
   res.writeHead(204);return res.end();
  }
  if(path==='/api/offline-key'&&req.method==='POST'){
   const cookies=new Map((req.headers.cookie||'').split(';').map(part=>part.trim().split('=')));
   const session=cookies.get('offline_fixture'),selected=accounts[session];
   const account=selected?session[0]:'';
   if(!selected||req.headers.origin!==origin||cookies.get('__Host-rooz_local')!==selected.device||
      req.headers['x-rooz-account']!==account||req.headers['x-rooz-device']!==selected.device){
    res.writeHead(401);return res.end('{}');
   }
   keyRequests.push(account);
   res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({account,key:selected.key}));
  }
  res.writeHead(404);res.end();
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'localhost',resolve)});
 origin='https://localhost:'+server.address().port;
 const isWebKit=process.env.BROWSER==='webkit';
 browser=await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 const context=await browser.newContext({ignoreHTTPSErrors:true});
 const external=[];
 context.on('request',req=>{if(new URL(req.url()).origin!==origin)external.push(req.url())});
 const left=await context.newPage(),right=await context.newPage();
 // The left tab exercises pre-Cookie-Store behavior (old Safari). On the
 // right, reproduce only stale synchronously exposed device-cookie data.
 await left.addInitScript(()=>Object.defineProperty(window,'cookieStore',{configurable:true,value:undefined}));
 await right.addInitScript(()=>{
  const original=Object.getOwnPropertyDescriptor(Document.prototype,'cookie');
  if(!original?.get||!original.set)throw Error('Missing native cookie property');
  Object.defineProperty(Document.prototype,'cookie',{
   ...original,
   get(){return original.get.call(this).split(';').filter(part=>!part.trim().startsWith('__Host-rooz_local=')).join(';')},
  });
 });
 await Promise.all([left.goto(origin),right.goto(origin)]);
 const login=(page,session)=>page.evaluate(async name=>await fetch('/session/'+name,{method:'POST'}).then(response=>response.status),session);
 const open=(page,account,queueLabel)=>page.evaluate(async({account,queueLabel})=>{
  const api=await import('/fixture.mjs');
  const connection=await api.connect(account);
  if(!connection)throw Error('Missing local device attachment');
  window.fixture={api,connection,lease:await api.captureDevice()};
  const initial={me:account,offlineRevision:'f'.repeat(40),couple:null,members:[{id:account}],events:[],personal_tasks:[],tasks:[],comments:[],milestones:[],preferences:[],goal_sessions:[]};
  if(queueLabel){
   const op=await api.operation(initial,{action:'personal_save',title:queueLabel},'pending-'+account);
   await connection.transaction(state=>api.enqueue(state,op),initial);
  }
  return (await connection.transaction()).queue.map(item=>item.body.title);
 },{account,queueLabel});
 const valid=page=>page.evaluate(()=>window.fixture.connection.valid());
 const revoke=page=>page.evaluate(()=>window.fixture.api.forgetDevice(window.fixture.lease));
 const queue=page=>page.evaluate(async()=> (await window.fixture.connection.transaction()).queue.map(item=>item.body.title));

 assert.equal(await login(left,'a'),204);
 assert.deepEqual(await open(left,'a','A unsent'),['A unsent']);
 assert.equal(await login(right,'b'),204);
 assert.deepEqual(await right.evaluate(async()=>({
  sync:document.cookie.includes('__Host-rooz_local='),
  async:/^[a-f0-9]{64}$/.test((await cookieStore.get('__Host-rooz_local'))?.value||''),
 })),{sync:false,async:true});
 assert.deepEqual(await open(right,'b','B unsent'),['B unsent']);
 assert.equal(await valid(left),false,'A must not remain attached after sign-in to B');
 assert.deepEqual(await left.evaluate(async()=>{
  let uncertain=0;const proof=await window.fixture.connection.validateView(()=>uncertain++);
  return {proof,uncertain};
 }),{proof:'changed',uncertain:0},'A confirmed replacement is not transient and never gets a retry');
 // Test the real view-validation method on a real wrapper. Only its source
 // for the first native cookie reading is faulted, never the envelope/key.
 const modes=await right.evaluate(async()=>{
  const native=window.cookieStore,conn=window.fixture.connection;
  async function run(mode){
   let reads=0,uncertain=0,checkedWhileQuarantined=false;
   Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(name){
    reads++;if(reads>1&&uncertain===1)checkedWhileQuarantined=true;
    if(mode==='missing')return null;
    if(mode==='other')return {value:'c'.repeat(64)};
    if(mode==='invalid')return {value:'bad'};
    if(mode==='always'||reads===1)throw new DOMException('synthetic native failure','UnknownError');
    if(mode==='replace-during-retry')return {value:'c'.repeat(64)};
    return native.get(name);
   }}});
   try{const proof=await conn.validateView(()=>{uncertain++});return {proof,reads,uncertain,checkedWhileQuarantined}}
   finally{Object.defineProperty(window,'cookieStore',{configurable:true,value:native})}
  }
  const result={};
  for(const mode of ['recover','always','missing','other','invalid','replace-during-retry'])result[mode]=await run(mode);
  return result;
 });
 assert.deepEqual(modes.recover,{proof:'current',reads:3,uncertain:1,checkedWhileQuarantined:true},'Recovery needs a fresh matching cookie, wrapper, then cookie again');
 for(const mode of ['always','invalid'])assert.deepEqual(modes[mode],{proof:'unknown',reads:2,uncertain:1,checkedWhileQuarantined:true},mode+' stays indeterminate and denied');
 assert.deepEqual(modes['replace-during-retry'],{proof:'changed',reads:2,uncertain:1,checkedWhileQuarantined:true},'Confirmed replacement during retry remains a hard denial');
 for(const mode of ['missing','other'])assert.deepEqual(modes[mode],{proof:'changed',reads:1,uncertain:0,checkedWhileQuarantined:false},mode+' denies immediately');
 // Persistent uncertainty is not permission to read or modify the vault.
 assert.deepEqual(await right.evaluate(async()=>{
  const native=window.cookieStore,connection=window.fixture.connection;
  Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(){throw new DOMException('synthetic persistent failure','UnknownError')}}});
  try{
   const proof=await connection.validateView(()=>{});
   const valid=await connection.valid();
   let read=false;
   try{await connection.transaction();read=true}catch{}
   return {proof,valid,read};
  }finally{Object.defineProperty(window,'cookieStore',{configurable:true,value:native})}
 }),{proof:'unknown',valid:false,read:false});
 // A late local expiration callback now observes B's replacement cookie and
 // wrapper. It may close A, but must not erase the active B attachment.
 await revoke(left);
 assert.equal(await valid(right),true,'Late revocation from A must not invalidate B');
 assert.deepEqual(await queue(right),['B unsent']);
 assert.equal(await left.evaluate(async()=>{try{await window.fixture.connection.transaction();return true}catch{return false}}),false);

 // Model a temporary native-cookie reader failure after this lease was
 // captured. Expiry cannot safely guess a browser cookie, but the verified
 // active wrapper must still be atomically revoked and future restores denied.
 await right.evaluate(()=>{
  const original=globalThis.cookieStore;
  window.restoreFixtureCookieReader=()=>Object.defineProperty(window,'cookieStore',{configurable:true,value:original});
  Object.defineProperty(window,'cookieStore',{configurable:true,value:{async get(){throw Error('synthetic native reader unavailable')}}});
 });
 await revoke(right);
 await right.evaluate(()=>window.restoreFixtureCookieReader());
 assert.equal((await context.cookies(origin)).some(cookie=>cookie.name==='__Host-rooz_local'),true,'Uncertain cookie identity must not be blindly expired');
 assert.equal(await valid(right),false,'The exact wrapper must still be revoked when reading the cookie fails');
 assert.equal(await right.evaluate(()=>window.fixture.connection.validateView(()=>{throw Error('Missing wrapper is not indeterminate')})),'changed','No viewport retry can revive the revoked wrapper');
 assert.equal(await right.evaluate(async()=>!!await (await import('/fixture.mjs')).connect()),false,'The recovered reader must not reopen an expired vault');
 assert.equal(await login(right,'bAgain'),204);
 assert.deepEqual(await open(right,'b'),['B unsent']);

 await revoke(right);
 assert.equal(await valid(right),false,'Revoking the same lease must immediately invalidate its handle');
 assert.equal(await right.evaluate(async()=>!!await (await import('/fixture.mjs')).connect()),false,'A new attachment cannot open the revoked wrapper');
 assert.equal((await context.cookies(origin)).some(cookie=>cookie.name==='__Host-rooz_local'),false,'The wrapping cookie is explicitly expired');

 assert.equal(await login(left,'aReturn'),204);
 assert.deepEqual(await open(left,'a'),['A unsent']);
 assert.equal(await login(right,'bReturn'),204);
 assert.deepEqual(await open(right,'b'),['B unsent']);
 assert.deepEqual(keyRequests,['a','b','b','a','b']);
 assert.deepEqual(external,[]);
 console.log('PASS: late A revocation does not erase B; current revocation locks, and encrypted drafts survive both account switches');
 await context.close();
}finally{
 await browser?.close();
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 rmSync(dir,{recursive:true,force:true});
}
