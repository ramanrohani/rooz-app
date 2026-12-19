import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';

const {LocalCalendar,drain,operation,snapshot}=await importTestBundle(`
 export {LocalCalendar} from './app/local-calendar';
 export {drain} from './lib/offline-sync';
 export {operation,snapshot} from './lib/offline-operations';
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
  account:data.me,valid:()=>true,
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
