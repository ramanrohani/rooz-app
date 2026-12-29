import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';

const {operation,enqueue,head,delay,drain,retry}=await importTestBundle(`
 export {operation,enqueue} from './lib/offline-operations';
 export {head,delay,drain,retry} from './lib/offline-sync';
`);

function fixture(t){
 const state={calendar:{me:'owner',couple:null,members:[{id:'owner'}],events:[],tasks:[],personal_tasks:[]},queue:[],generation:0};
 let valid=true;
 const sent=[];
 const restore=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
  onLine:true,locks:{request:async(_name,_options,fn)=>fn({})}
 }});
 const original=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{
  const body=JSON.parse(init.body);
  sent.push(body);
  const op=state.queue.find(item=>item.body.requestId===body.requestId&&body.requestId||item.body.id===body.id&&body.id);
  return Response.json({ok:true,id:op?.record});
 };
 t.after(()=>{globalThis.fetch=original;Object.defineProperty(globalThis,'navigator',restore)});
 const connection={valid:async()=>valid,transaction:async update=>{if(update)update(state);return structuredClone(state)}};
 const add=async(title,requestId=title)=>{
  const op=await operation(state.calendar,{action:'personal_save',title,date:'2026-12-30',time:'10:00',reminder_count:0,interval_minutes:15},requestId);
  enqueue(state,op);return op;
 };
 return {state,sent,connection,add,advance:()=>{valid=false}};
}
test('exhausted task pauses dependent edit/creation chain but replay continues with a proven independent task',async t=>{
 const {state,sent,connection,add}=fixture(t);
 const first=await add('one');first.attempts=6;
 const dependent=await operation(state.calendar,{action:'personal_toggle',id:first.record,revision:1,done:true});
 enqueue(state,dependent);
 const second=await add('two');
 assert.equal(head(state.queue)?.id,second.id);
 assert.equal(delay(state.queue),0);
 assert.equal(await drain(connection,null,()=>true),'changed');
 assert.deepEqual(sent.map(x=>x.title),['two']);
 assert.deepEqual(state.queue.map(x=>x.id),[first.id,dependent.id]);
 assert.equal(state.calendar.personal_tasks[0].title,'two');
 assert.equal(state.queue[0].attempts,6);
 assert.equal(delay(state.queue),undefined);
 retry(state);
 assert.equal(head(state.queue)?.id,first.id);
});
test('cannot reorder through a related entity, unidentified dependency or other owner',async t=>{
 const {add}=fixture(t);
 const first=await add('first');first.attempts=6;
 const next=await add('next');
 assert.equal(head([first,{...next,record:first.record}]),undefined);
 assert.equal(head([first,{...next,body:{...next.body,parent_id:first.record}}]),undefined);
 assert.equal(head([first,{...next,account:'other-owner'}]),undefined);
 assert.equal(head([first,{...next,space:'old-space'}]),undefined);
 assert.equal(head([first,{...next,body:{...next.body,requestId:first.body.requestId}}]),undefined);
});
test('ordinary backoff and terminal owner/session checks are not weakened',async t=>{
 const {state,sent,connection,add,advance}=fixture(t);
 const first=await add('first');first.attempts=1;first.next=Date.now()+60000;
 await add('next');
 assert.equal(head(state.queue)?.id,first.id);assert.ok(delay(state.queue)>0);
 assert.equal(await drain(connection,null,()=>true),'idle');assert.equal(sent.length,0);
 first.attempts=6;
 assert.equal(await drain(connection,null,()=>false),'idle');assert.equal(sent.length,0);
 advance();
 assert.equal(await drain(connection,null,()=>true),'idle');assert.equal(sent.length,0);
});
test('the sixth failure schedules independent work without consuming its retry allowance',async t=>{
 const {state,connection,add,sent}=fixture(t);
 const first=await add('first');first.attempts=5;
 const second=await add('next');
 const ok=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  const body=JSON.parse(init.body);
  if(body.title==='first'){sent.push(body);return new Response(null,{status:503})}
  return ok(input,init);
 };
 assert.equal(await drain(connection,null,()=>true),'changed');
 assert.equal(state.queue[0].attempts,6);
 assert.ok(state.queue[0].next>Date.now());
 assert.equal(state.queue[1].attempts,0);
 assert.equal(head(state.queue)?.id,second.id);
 assert.equal(delay(state.queue),0);
 assert.equal(await drain(connection,null,()=>true),'changed');
 assert.deepEqual(sent.map(x=>x.title),['first','next']);
 assert.deepEqual(state.queue.map(x=>x.id),[first.id]);
});
test('event and goal ordering is conservative while a standalone task remains independent',async t=>{
 const {state,add}=fixture(t);
 const first=await add('first');
 first.attempts=6;
 const event=await operation(state.calendar,{action:'save',event:{title:'ordinary',shared:false,google_sync:false}});
 const goal=await operation(state.calendar,{action:'progress',goal_id:'goal-1',entry_id:'progress-1',revision:1,amount:2},undefined,true);
 assert.equal(head([first,event])?.id,event.id);
 const unknown={...event,body:{...event.body,event:{...event.body.event,unknown_reference:first.record}}};
 assert.equal(head([first,unknown]),undefined);
 event.attempts=6;
 assert.equal(head([event,goal]),undefined);
 assert.equal(head([event,{...first,attempts:0}])?.id,first.id);
});
