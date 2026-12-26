import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';

const {LocalCalendar,migrateVault,operation,drain,snapshot}=await importTestBundle(`
 export {LocalCalendar} from './app/local-calendar';
 export {migrateVault,operation,snapshot} from './lib/offline-operations';
 export {drain} from './lib/offline-sync';
`);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function data(me,couple=null,revision=1){
 return {me,couple,offlineRevision:'a'.repeat(40),members:[{id:me},...(couple?[{id:'peer',name:'Private peer marker'}]:[])],
  events:[{id:'own-'+me,title:'Own server '+me,owner_id:me,shared:0,revision},
   ...(couple?[{id:'peer-record',title:'Private peer event',owner_id:'peer',shared:0,revision:1}]:[])],
  tasks:[],personal_tasks:[],comments:[],milestones:[],preferences:[],goal_sessions:[]};
}
test('serialized legacy vault scrub, conflict and pending personal edit survive account switch and two fresh controllers, with no cross-account sends',async t=>{
 const nav={onLine:false,locks:{request:async(_name,_options,fn)=>fn({})}};
 const doc={visibilityState:'visible',documentElement:{lang:'en'}};
 const requests=[];
 const globals={navigator:nav,document:doc,window:{setTimeout(){return 1},clearTimeout(){}},BroadcastChannel:class{postMessage(){}close(){}},
  fetch:async(path,req)=>{
   assert.equal(path,'/api/calendar');
   const body=JSON.parse(req.body);
   requests.push(body);
   return Response.json({ok:true});
  }};
 for(const [name,value] of Object.entries(globals)){
  const old=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name]);
 }
 // A deliberately old mixed vault. The real sanitizer operates on every
 // newly decoded snapshot; storage/leases below are a synthetic serializing
 // adapter, not a browser, IndexedDB implementation or provider connection.
 const initial=data('a','old-pair');
 const edit=await operation(initial,{action:'save',event:{...initial.events[0],title:'Private pending edit a'}},'personal-a');
 const stale={id:'stale-peer-toggle',record:'stale-peer-task',account:'a',space:'old-pair',
  created:1,attempts:0,next:0,body:{action:'task_toggle',id:'stale-peer-task',title:'Private stale text',done:true}};
 const wrong={...edit,id:'wrong-account-draft',account:'b',body:{...edit.body,event:{...edit.body.event,title:'Other account draft'}}};
 const serialized=new Map([['a',JSON.stringify({calendar:initial,queue:[stale,edit,wrong],generation:0})],
  ['b',JSON.stringify({calendar:snapshot(data('b')),queue:[],generation:0})]]);
 let active='a';
 function connection(account){
  return {account,valid:async()=>active===account,lease:{current:async()=>active===account,revoke:async()=>{}},
   async transaction(update){
    assert.equal(active,account);
    const state=JSON.parse(serialized.get(account));
    migrateVault(state);
    update?.(state);
    migrateVault(state);
    serialized.set(account,JSON.stringify(state));
    return state;
   }};
 }
 function boot(){
  const renders=[];
  const local=new LocalCalendar(view=>renders.push(view),()=>{},{
   connect:async(account=active)=>account===active?connection(account):undefined,
   forgetDevice:async()=>{},notifyTabs:()=>{},supported:()=>true,drain,
   async postJson(){throw Error('foreground writes are not expected during this test')}
  });
  return {local,renders};
 }
 const first=boot();
 assert.equal(await first.local.restore(),'a');
 assert.equal(first.renders.at(-1).events[0].title,'Private pending edit a');
 assert.doesNotMatch(serialized.get('a'),/Private peer|stale-peer|Private stale text|wrong-account|Other account draft|old-pair/);
 assert.deepEqual(requests,[]);
 // Changing device/account invalidates the old connection. The previous
 // account's personal draft remains separately serialized for its owner.
 active='b';nav.onLine=true;
 await first.local.accept(data('b'),Date.now()+1000);
 assert.equal(first.renders.at(-1).me,'b');
 assert.doesNotMatch(JSON.stringify(first.renders.at(-1)),/Private pending edit a|Private peer/);
 assert.deepEqual(requests,[]);
 const second=boot();
 nav.onLine=false;
 assert.equal(await second.local.restore(),'b');
 assert.deepEqual(second.local.status.queue,[]);
 active='a';
 const reopened=boot();
 assert.equal(await reopened.local.restore(),'a');
 assert.equal(reopened.renders.at(-1).events[0].title,'Private pending edit a');
 // A revision changed while offline. A foreground read must not send
 // either that conflict or a previous shared operation to the new pair.
 nav.onLine=true;
 await reopened.local.accept(data('a','new-pair',2),Date.now()+1000);
 for(let i=0;i<12;i++)await flush();
 assert.deepEqual(requests,[]);
 const saved=JSON.parse(serialized.get('a'));
 assert.equal(saved.queue.find(op=>op.id===edit.id)?.conflict,true);
 assert.equal(saved.queue.find(op=>op.id===edit.id)?.body.event.title,'Private pending edit a');
 assert.equal(reopened.renders.at(-1).events.find(event=>event.id==='own-a').title,'Own server a');
 assert.ok(!serialized.get('a').includes('new-pair'));
 // The newly conflicted personal draft must survive another cold controller.
 nav.onLine=false;
 const afterConflict=boot();
 assert.equal(await afterConflict.local.restore(),'a');
 const queue=afterConflict.local.status.queue;
 assert.equal(queue.find(op=>op.id===edit.id).conflict,true);
 assert.equal(queue.find(op=>op.id===edit.id).body.event.title,'Private pending edit a');
 assert.equal(afterConflict.renders.at(-1).couple,null);
 assert.doesNotMatch(JSON.stringify(afterConflict.renders.at(-1)),/Private peer|Other account draft/);
 assert.ok(queue.some(op=>op.reviewOnly&&op.body.action==='review_only'));
 assert.deepEqual(requests,[]);
});
