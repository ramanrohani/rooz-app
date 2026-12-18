import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
const origin='https://calendar.example.test';
function setup(fetch){
 const handlers=new Map(), reads=[];
 const self={location:new URL('/sw.js?v='+'a'.repeat(40),origin),addEventListener:(name,fn)=>handlers.set(name,fn)};
 const cache={match:async path=>{reads.push(path);return new Response(path==='/offline-app.html'?'public app shell':'public fallback')}};
 runInNewContext(source,{self,URL,Response,AbortController,fetch,caches:{open:async()=>cache},setTimeout,clearTimeout});
 return {reads,visit(path){
  const request={method:'GET',mode:'navigate',url:new URL(path,origin).href};
  let handled;
  handlers.get('fetch')({request,respondWith(result){handled=result}});
  return {request,handled};
 }};
}
test('forward the original navigation without rebuilding it; do not replace authorization errors with a saved page',async()=>{
 const calls=[];
 const {visit,reads}=setup(async(...args)=>{calls.push(args);return new Response(null,{status:401})});
 const {request,handled}=visit('/');
 assert.equal((await handled).status,401);
 assert.deepEqual(calls,[[request]]);
 assert.deepEqual(reads,[]);
});
test('account transitions stay native; network failure opens only the public navigation shell',async()=>{
 const {visit}=setup(async()=>{throw new TypeError('network unavailable')});
 for(const path of ['/account?mode=login','/account/deletion','/auth/continue','/login','/register','/onboarding']){
  assert.equal(visit(path).handled,undefined,path);
 }
 const response=await visit('/').handled;
 assert.equal(await response.text(),'public app shell');
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const fallback=await visit('/not-the-calendar').handled;
 assert.equal(await fallback.text(),'public fallback');
});
