import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {publicPage} from './helpers/public-pages.mjs';

const font='/fonts/vazirmatn-v33.003.woff2';
const sample='روزاما؛ شنبه، ۷ دی ۱۴۰۵، برنامهٔ مشترک — Roozama 123';
const revision='a'.repeat(40);
const styles=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
const fixture=(kind,css)=>`<!doctype html><html lang="fa" dir="rtl" data-theme="green"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${kind}</title><link rel="stylesheet" href="${css}"><main style="padding:20px"><h1>${sample}</h1><button>${sample}</button></main></html>`;
const files=new Map(['/sw.js','/rooz-pickers.css','/offline.html','/icons/icon-192.png','/icons/icon-512.png',font].map(path=>[path,readFileSync(new URL('../public'+path,import.meta.url))]));
const contentType=path=>path.endsWith('.woff2')?'font/woff2':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html; charset=utf-8';

test('self-hosted weights render online and after origin disconnect; unavailable font falls back safely',async()=>{
 let offline=false,missing=false,origin;
 const server=createServer(async(req,res)=>{
  if(offline){res.destroy();return}
  const url=new URL(req.url,origin),path=url.pathname;
  res.setHeader('Cache-Control','no-store');
  if(path==='/support'||path==='/welcome'){
   const route=path==='/welcome'?'/':path;
   const response=publicPage(new Request(origin+route+url.search),{APP_ENV:'staging',APP_ORIGIN:origin},route);
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());return;
  }
  if(path===font&&missing){res.writeHead(404);res.end();return}
  if(path==='/'||path==='/offline-app.html'){res.setHeader('Content-Type',contentType(path));res.end(fixture(path==='/'?'Online fixture':'Offline fixture',path==='/'?'/globals.css':'/offline-app.css'));return}
  if(path==='/globals.css'||path==='/offline-app.css'){res.setHeader('Content-Type','text/css');res.end(styles);return}
  if(path==='/offline-app.js'){res.setHeader('Content-Type','text/javascript');res.end('');return}
  if(files.has(path)){res.setHeader('Content-Type',contentType(path));res.end(files.get(path));return}
  res.writeHead(404);res.end();
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 origin='http://127.0.0.1:'+server.address().port;
 const browserType=process.env.BROWSER==='webkit'?webkit:chromium;
 const executablePath=process.env.BROWSER==='webkit'?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
 let browser;
 try{
  browser=await browserType.launch({headless:true,...(executablePath?{executablePath}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const external=[];
  // Abort only foreign requests; do not intercept the local service-worker-controlled resources.
  await context.route(url=>url.origin!==origin,route=>{external.push(route.request().url());return route.abort()});
  let page=await context.newPage();
  const checkWeights=()=>page.evaluate(async sample=>{
   const weights=[300,400,500,600,700,750,800],faces=[];
   for(const weight of weights){const loaded=await document.fonts.load(weight+' 16px Vazirmatn',sample);faces.push(loaded.length>0&&loaded.every(face=>face.status==='loaded'))}
   return {weights:faces,dir:document.documentElement.dir,font:getComputedStyle(document.body).fontFamily,overflow:document.documentElement.scrollWidth>window.innerWidth};
  },sample);
  await page.goto(origin+'/');
  const online=await checkWeights();
  assert.deepEqual(online.weights,Array(7).fill(true));
  assert.match(online.font,/^Vazirmatn|^"Vazirmatn"/);
  assert.equal(online.dir,'rtl');
  assert.equal(online.overflow,false);
  await page.goto(origin+'/welcome?lang=fa');
  assert.ok((await checkWeights()).weights.every(Boolean));
  assert.equal(await page.locator('h1').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  await page.goto(origin+'/support?lang=en');
  assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  await page.goto(origin+'/');
  await page.evaluate(revision=>navigator.serviceWorker.register('/sw.js?v='+revision),revision);
  const deadline=Date.now()+10000;
  let cached=false;
  while(Date.now()<deadline){
   cached=await page.evaluate(async font=>!!navigator.serviceWorker.controller&&!!await caches.match(font),font);
   if(cached)break;
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(cached,'a controlling service worker cached the actual bundled font');
  offline=true;
  // Force a fresh font face fetch after disconnect, in the real controlled
  // document, rather than depending on a previously decoded font.
  const offlineFace=await page.evaluate(async font=>{
   const fromCache=await caches.match(font);
   const storedBytes=(await fromCache.arrayBuffer()).byteLength;
   const fetched=await fetch(font,{cache:'reload',credentials:'omit'});
   const data=await fetched.arrayBuffer();
   const face=await new FontFace('OfflineFont',data,{weight:'100 900'}).load();
   document.fonts.add(face);
   return {storedBytes,bytes:data.byteLength,status:face.status};
  },font);
  assert.equal(offlineFace.status,'loaded');
  assert.equal(offlineFace.storedBytes,111152);
  assert.equal(offlineFace.bytes,111152);
  const cold=await context.newPage();
  await page.close();page=cold;
  await page.goto(origin+'/');
  assert.equal(await page.title(),'Offline fixture');
  assert.deepEqual(await checkWeights(),online);
  assert.deepEqual(external,[]);
  await context.close();
  offline=false;missing=true;
  const fallback=await browser.newContext({viewport:{width:390,height:844}});
  const fallbackPage=await fallback.newPage();
  await fallbackPage.goto(origin+'/');
  await fallbackPage.evaluate(()=>document.fonts.ready);
  assert.ok(await fallbackPage.getByRole('heading').isVisible());
  assert.match(await fallbackPage.evaluate(()=>getComputedStyle(document.body).fontFamily),/Tahoma/);
  const fallbackLoaded=await fallbackPage.evaluate(async sample=>{try{const loaded=await document.fonts.load('400 16px Vazirmatn',sample);return loaded.length>0&&loaded.every(f=>f.status==='loaded')}catch{return false}},sample);
  assert.equal(fallbackLoaded,false);
  assert.equal(await fallbackPage.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  await fallback.close();
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
