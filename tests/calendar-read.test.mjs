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
