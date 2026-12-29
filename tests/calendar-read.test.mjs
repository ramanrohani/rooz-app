import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';

const {readCalendar,SessionEnded,Unavailable}=await importTestBundle("export * from './app/read-calendar';");
const account='synthetic-account';
const first='/api/calendar';
const next=first+'?before=1&beforeId=cursor';
const page=(couple,events=[],more=false,me=account)=>Response.json({
 me,couple,events,...(more&&{nextCursor:{updated:1,id:'cursor'}})
});

async function withResponses(responses,verify){
 const original=globalThis.fetch,trace=[];
 let count=0;
 globalThis.fetch=async (url,options)=>{
  assert.equal(options.credentials,'include');
  assert.equal(options.cache,'no-store');
  if(url.includes('goalAfter=')){assert.equal(options.headers['X-Rooz-Account'],account);assert.equal(typeof options.headers['X-Rooz-Space'],'string')}
  trace.push(url);
  assert.ok(count<responses.length,'too many calendar requests');
  return responses[count++];
 };
 try{await verify(trace);assert.equal(count,responses.length)}
 finally{globalThis.fetch=original}
}

test('same account: redact then restart on a clean first page, never return partner artifacts from discarded pages',async()=>{
 await withResponses([
  page('old-pair',['partner marker'],true),page(null,['discarded partial']),
  page(null,['personal draft'],true),page(null,['personal task'])
 ],async trace=>{
  const data=await readCalendar(()=>trace.push('redact'));
  assert.deepEqual(trace,[first,next,'redact',first,next]);
  assert.equal(data.me,account);
  assert.equal(data.couple,null);
  assert.deepEqual(data.events,['personal draft','personal task']);
 });
});

test('same account: a second partnership change is unavailable, not expired, with no second retry',async()=>{
 await withResponses([
  page('old-pair',['partner marker'],true),page(null),
  page(null,['own marker'],true),page('new-pair')
 ],async trace=>{
  await assert.rejects(readCalendar(()=>trace.push('redact')),Unavailable);
  assert.deepEqual(trace,[first,next,'redact',first,next]);
 });
});

test('account replacement between pages still ends the session without retry',async()=>{
 await withResponses([page(null,[],true),page(null,[],false,'other-synthetic-account')],async trace=>{
  await assert.rejects(readCalendar(()=>trace.push('redact')),SessionEnded);
  assert.deepEqual(trace,[first,next]);
 });
});

test('account replacement before the clean retry cannot authorize the other account',async()=>{
 await withResponses([
  page('old-pair',[],true),page(null),page(null,[],false,'other-synthetic-account')
 ],async trace=>{
  await assert.rejects(readCalendar(()=>trace.push('redact')),SessionEnded);
  assert.deepEqual(trace,[first,next,'redact',first]);
 });
});

for(const status of [401,403])test(`HTTP ${status} during retry still ends the session`,async()=>{
 await withResponses([
  page('old-pair',[],true),page(null),new Response(null,{status})
 ],async trace=>{
  await assert.rejects(readCalendar(()=>trace.push('redact')),SessionEnded);
  assert.deepEqual(trace,[first,next,'redact',first]);
 });
});

const row=(id,date='2026-12-26')=>({id,date,start:'09:00',end:'09:30',owner_id:account});
const cursor=r=>[r.date,r.start,r.end,r.owner_id];
const goalPage=(rows,nextGoalCursor=null,couple=null,me=account)=>Response.json({me,couple,goal_sessions:rows,nextGoalCursor});
const goalUrl=r=>first+'?goalAfter='+encodeURIComponent(JSON.stringify(cursor(r)));
const firstRow=row('first'),secondRow=row('second','2026-12-27');

test('goal continuation rejects transport errors instead of publishing partial calendar data',async()=>{
 await withResponses([goalPage([firstRow],cursor(firstRow)),new Response(null,{status:503})],async trace=>{
  await assert.rejects(readCalendar(),Unavailable);assert.deepEqual(trace,[first,goalUrl(firstRow)]);
 });
});
for(const [label,make] of [
 ['repeated cursor',()=>goalPage([secondRow],cursor(firstRow))],
 ['overlapping page',()=>goalPage([firstRow])],
 ['duplicate moved ID',()=>goalPage([{...secondRow,id:firstRow.id}])],
 ['absent continuation metadata',()=>Response.json({me:account,couple:null,goal_sessions:[secondRow]})],
 ['malformed cursor',()=>goalPage([secondRow],{bad:true})],
 ['empty nonterminal page',()=>goalPage([],cursor(secondRow))],
 ['out-of-order page',()=>goalPage([row('third','2026-12-28'),secondRow])],
 ['oversize page',()=>goalPage(Array.from({length:501},(_,i)=>row('row-'+i,'2026-12-27')))]
])test('goal continuation fails closed: '+label,async()=>{
 await withResponses([goalPage([firstRow],cursor(firstRow)),make()],async trace=>{
  await assert.rejects(readCalendar(),Unavailable);assert.deepEqual(trace,[first,goalUrl(firstRow)]);
 });
});
test('goal page count bounded at 100; explicit failure instead of accepting a partial snapshot',async()=>{
 const responses=Array.from({length:100},(_,i)=>{
  const r=row('r-'+i,new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10));return goalPage([r],cursor(r));
 });
 await withResponses(responses,async trace=>{await assert.rejects(readCalendar(),Unavailable);assert.equal(trace.length,100)});
});
