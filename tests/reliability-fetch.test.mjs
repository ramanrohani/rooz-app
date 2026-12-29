import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fetchWithTimeout} from '../lib/browser-fetch.ts';

function delayedBody(t){
 const saved=globalThis.fetch;
 let signal,bodyStarted,release,released=false;
 const started=new Promise(resolve=>bodyStarted=resolve);
 globalThis.fetch=async(_input,init)=>{
  signal=init.signal;
  return new Response(new ReadableStream({start(controller){
   release=()=>{if(!released&&!signal.aborted){released=true;controller.enqueue(new TextEncoder().encode('{"ok":true}'));controller.close()}};
   signal.addEventListener('abort',()=>controller.error(new DOMException('aborted','AbortError')),{once:true});
   bodyStarted();
  }}));
 };
 t.after(()=>{release?.();globalThis.fetch=saved});
 return {started,release:()=>release(),signal:()=>signal};
}
test('response-body read uses the same request deadline as headers',async t=>{
 const mock=delayedBody(t);
 const pending=fetchWithTimeout('/api/fixture',{},25,response=>response.json());
 await mock.started;
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(mock.signal().aborted,true);
});
test('caller cancellation continues to abort after headers arrived',async t=>{
 const mock=delayedBody(t),owner=new AbortController();
 const pending=fetchWithTimeout('/api/fixture',{signal:owner.signal},10000,response=>response.json());
 await mock.started;
 owner.abort();
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(mock.signal().aborted,true);
});
test('successful completion clears deadline and detaches cancellation',async t=>{
 const mock=delayedBody(t),owner=new AbortController();
 const pending=fetchWithTimeout('/api/fixture',{signal:owner.signal},10000,response=>response.json());
 await mock.started;
 mock.release();
 assert.deepEqual(await pending,{ok:true});
 owner.abort();
 assert.equal(mock.signal().aborted,false);
});
