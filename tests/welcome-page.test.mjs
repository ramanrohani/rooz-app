import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync('lib/welcome-page.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {welcomePage,welcomePreviewScript}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const page=welcomePage(),html=await page.text();
assert.equal(page.status,200);
assert.match(page.headers.get('content-type'),/text\/html/);
assert.equal(page.headers.get('cache-control'),'private, no-store');
assert.ok(html.includes('href="/account?mode=login"'));
assert.ok(html.includes('href="/account?mode=register"'));
assert.ok(!html.includes('type="password"'));
assert.ok(html.includes('id="demo-add"'));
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

class Element{
 constructor(dataset={}){this.dataset=dataset;this.hidden=false;this.children=[];this.listeners={};this.value='';this.attributes={};this.textContent=''}
 addEventListener(type,handler){this.listeners[type]=handler}
 setAttribute(key,value){this.attributes[key]=value}
 append(...elements){this.children.push(...elements)}
 replaceChildren(){this.children=[]}
 get lastElementChild(){return {remove:()=>this.children.pop()}}
}
const tabs=['day','tasks','couple'].map(view=>new Element({view}));
const days=Array.from({length:7},(_,day)=>new Element({day:String(day)}));
const ids=Object.fromEntries(['demo-day','demo-tasks','demo-couple','demo-events','demo-title','demo-add','demo-status','day-title'].map(id=>[id,new Element()]));
const document={getElementById:id=>ids[id],querySelectorAll:selector=>selector==='[data-view]'?tabs:days,createElement:()=>new Element()};
vm.runInNewContext(welcomePreviewScript,{document});
tabs[2].listeners.click();
assert.equal(ids['demo-couple'].hidden,false);
assert.equal(ids['demo-day'].hidden,true);
assert.equal(tabs[2].attributes['aria-pressed'],'true');
days[0].listeners.click();
assert.equal(ids['day-title'].textContent,'برنامهٔ شنبه');
assert.equal(ids['demo-events'].children.length,2);
ids['demo-title'].value='<img src=x>';
ids['demo-add'].listeners.submit({preventDefault(){}});
assert.equal(ids['demo-events'].children.length,3);
assert.equal(ids['demo-events'].children[2].children[0].children[0].textContent,'<img src=x>');
assert.equal(ids['demo-title'].value,'');
assert.ok(!welcomePreviewScript.includes('fetch('));
assert.ok(!welcomePreviewScript.includes('innerHTML'));
console.log('PASS: introduction, guest/auth routing, demo tabs, days, safe local event entry, no network writes and responsive markup');
