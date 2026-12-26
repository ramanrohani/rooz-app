import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';

const {LocalCalendar,drain,operation,snapshot,device,captureDevice,forgetDevice}=await importTestBundle(`
 export {LocalCalendar} from './app/local-calendar';
 export {drain} from './lib/offline-sync';
 export {operation,snapshot} from './lib/offline-operations';
 export {device,captureDevice,forgetDevice} from './lib/offline-store';
`);
const now=()=>Date.now()+1000;
const pause=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){
 let resolve;
 const promise=new Promise(done=>{resolve=done});
 return {promise,resolve};
}
function calendar(me='a',couple=null){
 return {me,couple,offlineRevision:'a'.repeat(40),
  members:[{id:me},...(couple?[{id:'partner'}]:[])],
  events:[{id:me+'-own',owner_id:me,title:'Own '+me,shared:0,revision:1},
   ...(couple?[{id:couple,owner_id:'partner',title:'Partner '+couple,shared:0,revision:1}]:[])],
  personal_tasks:[],tasks:[],comments:[],milestones:[],preferences:[],goal_sessions:[]};
}
function fixture(t){
 const notices=[],timers=new Map();
 let serial=0,held=false,reloads=0;
 const navigator={onLine:true,locks:{async request(name,options,call){
  assert.equal(name,'rooz-sync');
  assert.equal(options.ifAvailable,true);
  if(held)return call(null);
  held=true;
  try{return await call({name})}finally{held=false}
 }}};
 const document={visibilityState:'visible',documentElement:{lang:'en'}};
 const values={window:{
  setTimeout(callback,wait){const id=++serial;timers.set(id,{callback,wait});return id},
  clearTimeout(id){timers.delete(id)}
 },navigator,document,location:{reload(){reloads++}},
 BroadcastChannel:class{postMessage(message){notices.push(message)}close(){}}};
 for(const [name,value] of Object.entries(values)){
  const previous=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>previous?Object.defineProperty(globalThis,name,previous):delete globalThis[name]);
 }
 return {navigator,document,notices,timers,get reloads(){return reloads}};
}
function vault(data,queue=[]){
 let state={calendar:snapshot(data),queue,generation:0};
 return {
  account:data.me,valid:async()=>true,lease:{current:async()=>true,revoke:async()=>{}},
  before:undefined,
  async transaction(update){
   const before=this.before;
   this.before=undefined;
   await before?.();
   const draft=structuredClone(state);
   if(update){update(draft);state=structuredClone(draft)}
   return draft;
  },
  state:()=>structuredClone(state)
 };
}
function controller(connection,io={}){
 const renders=[];
 const local=new LocalCalendar(view=>renders.push(view),()=>{},{
  connect:async ()=>connection,forgetDevice:async ()=>{},
  notifyTabs:()=>{},supported:()=>true,
  drain:async ()=>'idle',postJson:async ()=>({ok:true}),
  ...io
 });
 return {local,renders};
}
async function personal(data,id,title=id){
 return operation(data,{action:'personal_save',title},id);
}
function useFetch(t,fn){
 const saved=globalThis.fetch;
 globalThis.fetch=fn;
 t.after(()=>globalThis.fetch=saved);
}

test('replay coalesces foreground reads and never transmits under a revoked partnership lease',async t=>{
 fixture(t);
 const old=calendar('a','old'),fresh=calendar('a','new');
 const connection=vault(old,[await personal(old,'queued')]);
 const first=deferred(),release=deferred(),second=deferred();
 const seen=[];
 const {local}=controller(connection,{async drain(device,space,allowed,attached){
  assert.equal(device,connection);
  seen.push(space);
  assert.equal(allowed(),true);
  if(space==='old'){
   first.resolve();
   await release.promise;
   assert.equal(attached(),true,'the encrypted device stays attached');
   assert.equal(allowed(),false,'the old partnership may no longer send');
  }else second.resolve();
  return 'idle';
 }});
 await local.accept(old,now());
 await first.promise;
 local.hidePartner();
 await local.accept(fresh,now());
 await local.accept(fresh,now());
 assert.deepEqual(seen,['old']);
 release.resolve();
 await second.promise;
 await pause();
 assert.deepEqual(seen,['old','new']);
 assert.equal(local.status.syncing,false);
});

test('old partner content is redacted before a fresh or hidden snapshot can finish IndexedDB work',async t=>{
 const globals=fixture(t);
 const old=calendar('a','old'),connection=vault(old);
 const {local,renders}=controller(connection);
 await local.accept(old,now());
 assert.deepEqual(renders.at(-1).events.map(event=>event.title),['Own a','Partner old']);
 const release=deferred();
 connection.before=()=>release.promise;
 const accepting=local.accept(calendar('a','new'),now());
 assert.deepEqual(renders.at(-1).events.map(event=>event.title),['Own a']);
 assert.equal(local.status.offline,true);
 release.resolve();
 await accepting;
 assert.deepEqual(renders.at(-1).events.map(event=>event.title),['Own a','Partner new']);
 const unhide=deferred();
 connection.before=()=>unhide.promise;
 globals.document.visibilityState='hidden';
 const hiding=local.accept(calendar('a','new'),now());
 assert.deepEqual(renders.at(-1).events.map(event=>event.title),['Own a']);
 unhide.resolve();
 await hiding;
 assert.deepEqual(renders.at(-1).events.map(event=>event.title),['Own a']);
});

test('logout while a local save is waiting cannot reattach or write the detached vault',async t=>{
 const globals=fixture(t);
 const own=calendar(),connection=vault(own);
 const {local,renders}=controller(connection);
 await local.accept(own,now());
 globals.navigator.onLine=false;
 local.hidePartner();
 const entered=deferred(),release=deferred();
 connection.before=()=>{entered.resolve();return release.promise};
 const writing=local.write(own,{action:'personal_save',title:'stale local edit'},'old-save');
 await entered.promise;
 await local.lock();
 release.resolve();
 await assert.rejects(writing,/Could not save/);
 assert.equal(renders.at(-1),null);
 assert.deepEqual(connection.state().queue,[]);
});

test('logout while a review decision is waiting does not discard the old account draft',async t=>{
 fixture(t);
 const own=calendar(),op=await personal(own,'pending-review'),connection=vault(own,[op]);
 let notifications=0,refreshes=0;
 const {local}=controller(connection,{notifyTabs(){notifications++}});
 local.refresh=()=>{refreshes++};
 await local.accept(own,now());
 await pause();
 const entered=deferred(),release=deferred();
 connection.before=()=>{entered.resolve();return release.promise};
 const resolving=local.resolve(op.record);
 await entered.promise;
 await local.lock();
 release.resolve();
 await resolving;
 assert.equal(connection.state().queue[0].id,op.id);
 assert.equal(local.status.queue.length,0);
 assert.equal(notifications,0);
 assert.equal(refreshes,0);
});

test('old-couple POSTs do not start after re-pair; a delayed old receipt cannot reach the caller after account change',async t=>{
 fixture(t);
 const old=calendar('a','old'),fresh=calendar('a','new'),other=calendar('b');
 const own=vault(old),replacement=vault(other);
 const entered=deferred(),release=deferred();
 let posts=0;
 const {local,renders}=controller(own,{
  connect:async me=>me==='b'?replacement:own,
  async postJson(path,body){
   assert.equal(path,'/api/calendar');
   assert.equal(body.space,'new');
   posts++;
   entered.resolve();
   await release.promise;
   return {ok:true};
  }
 });
 await local.accept(old,now());
 await local.accept(fresh,now());
 await assert.rejects(local.write(old,{action:'mood',mood:'old-pair'}),/Reconnect/);
 assert.equal(posts,0);
 const writing=local.write(fresh,{action:'mood',mood:'authorized'});
 await entered.promise;
 await local.accept(other,now());
 release.resolve();
 await assert.rejects(writing,/Reconnect/);
 assert.equal(posts,1);
 assert.equal(renders.at(-1).me,'b');
});

test('a late goals cache update must not persist across erased partnership context',async t=>{
 fixture(t);
 const old=calendar('a','old'),connection=vault(old);
 const {local}=controller(connection);
 await local.accept(old,now());
 const entered=deferred(),release=deferred();
 connection.before=()=>{entered.resolve();return release.promise};
 const caching=local.rememberGoals({goals:[{id:'g',owner_id:'a',space_id:'solo'}],sessions:[],progress:[]},'a','old');
 await entered.promise;
 local.hidePartner();
 release.resolve();
 await caching;
 assert.equal(connection.state().goals,undefined);
 assert.equal(local.status.goals,undefined);
});

test('if device detaches during a POST, leave its original operation pending and do not broadcast an ack',async t=>{
 const globals=fixture(t);
 const own=calendar(),op=await personal(own,'entry'),connection=vault(own,[op]);
 const entered=deferred(),release=deferred();
 let attached=true;
 useFetch(t,async(path,request)=>{
  assert.equal(path,'/api/calendar');
  assert.equal(JSON.parse(request.body).requestId,op.id);
  entered.resolve();
  await release.promise;
  return Response.json({ok:true,id:op.record});
 });
 const replay=drain(connection,null,()=>true,()=>attached);
 await entered.promise;
 attached=false;
 release.resolve();
 assert.equal(await replay,'idle');
 assert.equal(connection.state().queue[0].id,op.id);
 assert.deepEqual(globals.notices,[]);
});

test('two tabs share replay lock; committed ack is signaled even if later operation gets 401',async t=>{
 const globals=fixture(t);
 const own=calendar(),first=await personal(own,'first'),second=await personal(own,'second');
 const connection=vault(own,[first,second]),requests=[];
 const entered=deferred(),release=deferred();
 useFetch(t,async (_path,request)=>{
  const body=JSON.parse(request.body);
  requests.push(body.requestId);
  if(body.requestId!==first.id)return new Response(null,{status:401});
  entered.resolve();
  await release.promise;
  return Response.json({ok:true,id:first.record});
 });
 const winning=drain(connection,null,()=>true);
 await entered.promise;
 assert.equal(await drain(connection,null,()=>true),'busy');
 release.resolve();
 assert.equal(await winning,'expired');
 assert.deepEqual(requests,[first.id,second.id]);
 assert.deepEqual(connection.state().queue.map(item=>item.id),[second.id]);
 assert.equal(connection.state().calendar.personal_tasks[0].title,'first');
 assert.deepEqual(globals.notices,['changed']);
});


test('native device reads never fall back to a stale document value; old browsers use the document only without the API',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'cookieStore');
 const current=fixture(t);
 const stale='a'.repeat(64),live='b'.repeat(64);
 current.document.cookie='__Host-rooz_local='+stale;
 let calls=0,next={value:live};
 Object.defineProperty(globalThis,'cookieStore',{configurable:true,value:{async get(name){
  assert.equal(name,'__Host-rooz_local');calls++;
  if(next instanceof Error)throw next;
  return next;
 }}});
 t.after(()=>previous?Object.defineProperty(globalThis,'cookieStore',previous):delete globalThis.cookieStore);
 assert.equal(await device(),live);
 next=null;
 assert.equal(await device(),undefined);
 next=new Error('restricted');
 assert.equal(await device(),undefined);
 next={value:'malformed'};
 assert.equal(await device(),undefined);
 assert.equal(calls,4);
 delete globalThis.cookieStore;
 assert.equal(await device(),stale);
});


test('disconnect while checking the device cannot re-authorize an older partner snapshot',async t=>{
 fixture(t);
 const old=calendar('a','old'),connection=vault(old);
 const {local,renders}=controller(connection);
 await local.accept(old,now());
 assert.equal(renders.at(-1).events.some(event=>event.title==='Partner old'),true);
 const entered=deferred(),release=deferred();
 const stale=local.accept(old,now(),{
  async current(){entered.resolve();await release.promise;return true},
  async revoke(){},
 });
 await entered.promise;
 await local.disconnected();
 const redacted=renders.length;
 assert.equal(renders.at(-1).events.some(event=>event.title==='Partner old'),false);
 release.resolve();
 await stale;
 assert.equal(local.live,undefined,'The older response must not become an active foreground authorization');
 assert.equal(renders.length,redacted,'The older response must not render or publish');
});

test('confirmed missing device and a failed identity read are not the same lease',async t=>{
 fixture(t);
 const previous=Object.getOwnPropertyDescriptor(globalThis,'cookieStore');
 let failure=false;
 Object.defineProperty(globalThis,'cookieStore',{configurable:true,value:{async get(){
  if(failure)throw Error('cookie IPC temporarily failed');
  return null;
 }}});
 t.after(()=>previous?Object.defineProperty(globalThis,'cookieStore',previous):delete globalThis.cookieStore);
 const absent=await captureDevice();
 assert.equal(await absent.current(),true,'This is a confirmed absence for the authenticated online-only path');
 failure=true;
 assert.equal(await absent.current(),false,'A failed current read does not prove the device remains absent');
 const unknown=await captureDevice();
 assert.equal(await unknown.current(),false,'Repeated read errors never prove an unchanged device');
 failure=false;
 assert.equal(await unknown.current(),false,'A lease whose starting identity was unknown cannot be retroactively granted');
});


test('initial capture retries one indeterminate native read, without reviving stale or missing device state',async t=>{
 const globals=fixture(t);
 globals.document.cookie='__Host-rooz_local='+'a'.repeat(64);
 const previous=Object.getOwnPropertyDescriptor(globalThis,'cookieStore');
 const active={value:'b'.repeat(64)},other={value:'c'.repeat(64)};
 const unknown=new Error('Brief synthetic native reader failure');
 const next=[unknown,active,active,other,null,null,unknown,unknown,unknown,active];
 let calls=0;
 Object.defineProperty(globalThis,'cookieStore',{configurable:true,value:{async get(name){
  assert.equal(name,'__Host-rooz_local');calls++;
  const value=next.shift();
  if(value instanceof Error)throw value;
  return value;
 }}});
 t.after(()=>previous?Object.defineProperty(globalThis,'cookieStore',previous):delete globalThis.cookieStore);
 const recovered=await captureDevice({retryIndeterminate:true});
 assert.equal(calls,2,'Capture tried one fresh read');
 assert.equal(recovered.readable,true);
 assert.equal(await recovered.current(),true,'The fresh current identity is required');
 assert.equal(await recovered.current(),false,'Account/device changes never reuse that grant');
 const absent=await captureDevice({retryIndeterminate:true});
 assert.equal(calls,5,'Confirmed absence was never re-read during capture');
 assert.equal(await absent.current(),true,'Confirmed absence still supports authenticated online-only behavior');
 const unavailable=await captureDevice({retryIndeterminate:true});
 assert.equal(calls,8,'Persistent errors consumed only one re-read');
 assert.equal(unavailable.readable,false);
 assert.equal(await unavailable.current(),false,'The stale document cookie was not used');
 assert.equal(calls,8);
 const defaultLease=await captureDevice();
 assert.equal(defaultLease.readable,false);
 assert.equal(calls,9,'Callers such as sign-out still take exactly one initial reading');
 assert.equal(next.length,1);
});

test('an observed denial fences offline restore in the current controller even when persistent cleanup cannot be confirmed',async t=>{
 const globals=fixture(t);
 const own=calendar(),connection=vault(own,[await personal(own,'pending-before-denial')]);
 let revocations=0;
 const {local,renders}=controller(connection,{async forgetDevice(){revocations++;/* Both browser-backed cleanup operations failed. */}});
 await local.accept(own,now());
 assert.ok(local.connection);
 await local.lock(connection.lease);
 assert.equal(revocations,1);
 assert.equal(renders.at(-1),null);
 globals.navigator.onLine=false;
 assert.equal(await local.restore(),undefined,'A browser failure must not undo the authenticated denial');
 assert.equal(local.connection,undefined);
 assert.equal(connection.state().queue.length,1);
 globals.navigator.onLine=true;
 await local.accept(own,now());
 assert.equal(local.connection,connection,'A fresh authenticated online read may reopen the original account');
});


test('a replay denial still locks its captured device when the cookie reader becomes unavailable',async t=>{
 const globals=fixture(t);
 const own=calendar(),pending=await personal(own,'pending-after-401');
 const connection=vault(own,[pending]);
 const posted=deferred(),response=deferred(),revoked=deferred();
 let valid=true;
 connection.valid=async()=>valid;
 useFetch(t,async(path,request)=>{
  assert.equal(path,'/api/calendar');
  assert.equal(JSON.parse(request.body).requestId,pending.id);
  posted.resolve();
  await response.promise;
  return new Response(null,{status:401});
 });
 const {local,renders}=controller(connection,{drain,async forgetDevice(lease){
  assert.equal(lease,connection.lease);
  revoked.resolve(); // Even if the persistence layer then cannot remove it.
 }});
 await local.accept(own,now());
 let deadline;
 try{
  await Promise.race([posted.promise,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('Expected replay was not sent')),3000)})]);
  clearTimeout(deadline);
  valid=false;
  response.resolve();
  await Promise.race([revoked.promise,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('Observed 401 did not revoke the captured lease')),3000)})]);
 }finally{clearTimeout(deadline);response.resolve()}
 await pause();
 assert.equal(local.status.sessionExpired,true);
 assert.equal(renders.at(-1),null);
 assert.equal(globals.reloads,0,'A browser reload would discard the controller fence');
 valid=true;globals.navigator.onLine=false;
 assert.equal(await local.restore(),undefined);
 assert.equal(connection.state().queue[0].id,pending.id);
});


test('forgetting an absent or already-revoked lease does not rebroadcast a new lock',async t=>{
 const globals=fixture(t);
 globals.document.cookie='';
 await forgetDevice(await captureDevice());
 assert.deepEqual(globals.notices,[]);
 globals.document.cookie='__Host-rooz_local='+'a'.repeat(64);
 const lease=await captureDevice();
 await forgetDevice(lease);
 await forgetDevice(lease);
 assert.deepEqual(globals.notices,['lock']);
});

test('fresh verified personal rehydration is local-only and cannot replay an operation or republish the partner',async t=>{
 fixture(t);
 const paired=calendar('a','old'),connection=vault(paired);
 let connects=0,replays=0;
 const {local,renders}=controller(connection,{connect:async()=>{connects++;return connection},drain:async()=>{replays++;return 'idle'}});
 await local.accept(paired,now());local.hidePartner();
 const before=connects;
 const queued=await personal(paired,'existing-draft','Pending private task');
 await connection.transaction(state=>state.queue.push(queued));
 assert.equal(await local.restoreVerifiedPersonal(connection),true);
 assert.equal(connects,before,'never attach/provision a different device');assert.equal(replays,0);
 assert.equal(connection.state().queue.length,1,'rendering must not submit or acknowledge the pending operation');
 assert.equal(renders.at(-1).personal_tasks[0].title,'Pending private task');
 assert.deepEqual(renders.at(-1).events.map(item=>item.id),['a-own']);
 assert.equal(renders.at(-1).couple,null);
});

test('a superseded external held-view proof cannot publish even if the same encrypted device remains attached',async t=>{
 fixture(t);
 const paired=calendar('a','old'),connection=vault(paired);
 const {local,renders}=controller(connection);
 await local.accept(paired,now());local.hidePartner();
 const entered=deferred(),release=deferred();
 connection.before=async()=>{entered.resolve();await release.promise};
 let held=true;
 const before=renders.length,pending=local.restoreVerifiedPersonal(connection,()=>held);
 await entered.promise;held=false;release.resolve();
 assert.equal(await pending,false);
 assert.equal(renders.length,before,'A background read may not publish after its document proof is superseded');
 assert.equal(local.connection,connection);
 assert.equal(await local.restoreVerifiedPersonal(connection,()=>held),false);
});

test('an in-flight personal rehydration loses to fresh online scope, expiry, or detached device',async t=>{
 fixture(t);
 const old=calendar('a','old'),fresh=calendar('a','new'),connection=vault(old);
 const {local,renders}=controller(connection);
 await local.accept(old,now());local.hidePartner();
 const hold=()=>{const entered=deferred(),release=deferred();connection.before=async()=>{entered.resolve();await release.promise};return {entered,release}};
 let gate=hold(),pending=local.restoreVerifiedPersonal(connection);await gate.entered.promise;
 await local.accept(fresh,now());
 gate.release.resolve();assert.equal(await pending,false);assert.equal(renders.at(-1).couple,'new');
 local.hidePartner();gate=hold();pending=local.restoreVerifiedPersonal(connection);await gate.entered.promise;
 await local.lock(connection.lease);gate.release.resolve();assert.equal(await pending,false);assert.equal(renders.at(-1),null);
 assert.equal(await local.restoreVerifiedPersonal(connection),false);
});
