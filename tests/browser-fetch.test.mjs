import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fetchWithTimeout} from '../lib/browser-fetch.ts';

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
