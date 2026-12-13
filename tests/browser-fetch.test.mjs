import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fetchWithTimeout,postJson} from '../lib/browser-fetch.ts';

test('browser fetch works without AbortSignal.any or AbortSignal.timeout',async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async(_input,init)=>{assert.ok(init.signal instanceof AbortSignal);return Response.json({ok:true})};
 try{assert.equal((await fetchWithTimeout('/api/calendar',{},100)).status,200)}finally{globalThis.fetch=oldFetch}
});

test('browser fetch respects caller cancellation',async()=>{
 const oldFetch=globalThis.fetch,controller=new AbortController();
 globalThis.fetch=async(_input,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true}));
 try{const pending=fetchWithTimeout('/api/cycle',{signal:controller.signal},1000);controller.abort();await assert.rejects(pending,{name:'AbortError'})}finally{globalThis.fetch=oldFetch}
});

test('unconfirmed and expired writes retain the request for explicit retry',async()=>{
 const original=globalThis.fetch;
 const body={action:'save',requestId:crypto.randomUUID()};
 const replies=[()=>{throw new TypeError('offline')},()=>Response.json({}, {status:401}),()=>new Response('unavailable',{status:503}),()=>Response.json({}),()=>Response.json({ok:true})];
 globalThis.fetch=async(_,init)=>{
  assert.deepEqual(JSON.parse(init.body),body);
  await new Promise(resolve=>setTimeout(resolve,5));
  return replies.shift()();
 };
 try{
  for(let i=0;i<4;i++)await assert.rejects(postJson('/api/calendar',body));
  assert.equal((await postJson('/api/calendar',body)).ok,true);
 }finally{globalThis.fetch=original}
});
