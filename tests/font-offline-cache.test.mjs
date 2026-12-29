import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const font='/fonts/vazirmatn-v33.003.woff2',origin='https://calendar.example.test';
const sw=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
const styles=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
test('main stylesheet uses existing variable display:swap font, not external fonts',()=>{
 assert.match(styles,/^@font-face\s*\{[\s\S]*?url\('\/fonts\/vazirmatn-v33\.003\.woff2'\)[\s\S]*?font-weight:100 900;font-display:swap\s*\}/);
 assert.doesNotMatch(styles,/fonts\.(googleapis|gstatic)\.com/i);
 assert.equal(readFileSync(new URL('../public'+font,import.meta.url)).subarray(0,4).toString(),'wOF2');
 assert.match(readFileSync(new URL('../public/fonts/vazirmatn-OFL.txt',import.meta.url),'utf8'),/SIL OPEN FONT LICENSE/i);
});
for(const missing of [false,true])test('font is an optional public asset, offline shell install stays intact ('+(missing?'missing':'present')+')',async()=>{
 const handlers=new Map(),core=[],fontCalls=[],network=[];
 let skipped=false;
 const self={location:new URL('/sw.js?v='+'a'.repeat(40),origin),addEventListener:(n,h)=>handlers.set(n,h),skipWaiting:async()=>{skipped=true}};
 const cache={
  async addAll(requests){core.push(...requests)},
  async add(request){fontCalls.push(request);if(missing)throw Error('font unavailable')},
  async match(request){return request.url===origin+font&&!missing?new Response('font'):undefined},
 };
 const BrowserRequest=class extends Request{constructor(path,options){super(new URL(path,origin),options)}};
 runInNewContext(sw,{self,URL,Request:BrowserRequest,Response,setTimeout,clearTimeout,caches:{open:async()=>cache},fetch:async request=>{network.push(request);throw Error('offline')}});
 let task;
 handlers.get('install')({waitUntil:t=>{task=t}});
 await task;
 assert.ok(skipped);
 assert.ok(core.some(r=>r.url===origin+'/offline-app.html'));
 assert.ok(core.every(r=>r.credentials==='omit'));
 assert.equal(fontCalls.length,1);
 assert.equal(fontCalls[0].credentials,'omit');
 assert.equal(fontCalls[0].url,origin+font);
 const fetch=url=>{let response;handlers.get('fetch')({request:{url,method:'GET',mode:'cors'},respondWith:r=>{response=r}});return response};
 assert.equal(fetch(origin+font+'?bust=1'),undefined);
 assert.equal(fetch('https://foreign.example'+font),undefined);
 if(missing){await assert.rejects(fetch(origin+font),/offline/);assert.equal(network.length,1)}
 else {assert.equal(await (await fetch(origin+font)).text(),'font');assert.equal(network.length,0)}
});
