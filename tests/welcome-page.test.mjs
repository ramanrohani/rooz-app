import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source=readFileSync('lib/welcome-page.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {welcomePage}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const page=welcomePage(),html=await page.text();
assert.equal(page.status,200);
assert.match(page.headers.get('content-type'),/text\/html/);
assert.equal(page.headers.get('cache-control'),'private, no-store');
assert.ok(html.includes('href="/account?mode=login"'));
assert.ok(html.includes('href="/account?mode=register"'));
assert.ok(!html.includes('<input'));
assert.ok(html.includes('lang="fa" dir="rtl"'));
assert.ok(html.includes('@media(max-width:760px)'));
assert.ok(html.includes('grid-template-columns:1fr'));
const worker=readFileSync('worker/index.ts','utf8');
const guard=worker.split('\n').find(line=>line.includes("if(path==='/'&&!await currentUser"));
assert.ok(guard);
async function route(path,user){
 return new Function('path','currentUser','request','multi','welcomePage','return (async()=>{'+guard+';return null;})()')(path,async()=>user,new Request('https://staging.test'+path),{},welcomePage);
}
assert.equal((await route('/',null)).status,200);
assert.equal(await route('/',{id:'test'}),null);
assert.equal(await route('/api/calendar',null),null);
console.log('PASS: guest landing, authenticated dashboard bypass, API path isolation, auth links, privacy headers and responsive markup');
