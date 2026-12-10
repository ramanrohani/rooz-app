import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const engine=createRequire(import.meta.url)('playwright')[process.env.BROWSER||'chromium'];
test('campaign view analytics 429 does not block Add or Edit',async t=>{
 const fixture=await build({stdin:{contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';
 import CampaignCards from './app/campaign-cards';
 function Fixture(){
  const [saved,setSaved]=useState(false),[editing,setEditing]=useState(null);
  return <><CampaignCards account="u" accept={async card=>{
   const r=await fetch('/api/calendar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',suggestion:card.id,event:card.event})});
   if(!r.ok)throw Error();setSaved(true);
  }} edit={setEditing}/>{saved&&<p>Event saved</p>}{editing&&<dialog open aria-label="Edit event"><input aria-label="Title" defaultValue={editing.en.title}/></dialog>}</>;
 }
 createRoot(document.getElementById('root')).render(<Fixture/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(fixture.outputFiles[0].text)}
  res.setHeader('Content-Type','text/html');res.end('<html lang="en"><div id="root"></div><script src="/fixture.js"></script></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const browser=await engine.launch({headless:true,...(process.env.BROWSER==='webkit'&&process.env.WEBKIT_EXECUTABLE_PATH?{executablePath:process.env.WEBKIT_EXECUTABLE_PATH}:{}),...(process.env.BROWSER!=='webkit'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.addInitScript(()=>{window.IntersectionObserver=class{observe(){}disconnect(){}}});
 const card={id:'c',fa:{title:'پیشنهاد',message:'پیام'},en:{title:'Occasion',message:'Message'},event:{date:'2027-03-21',start:'09:00',end:'10:00',allDay:false,reminder:0,location:''},notice:'n',action:''};
 let views=0,saves=0;
 await page.route('**/api/suggestions',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{campaigns:[card]}});
  assert.deepEqual(route.request().postDataJSON(),{id:'c',action:'view'});views++;
  await route.fulfill({status:429,json:{code:'rate_limited'}});
 });
 await page.route('**/api/calendar',async route=>{
  assert.equal(route.request().postDataJSON().suggestion,'c');saves++;
  await route.fulfill({json:{ok:true}});
 });
 const viewResponse=()=>page.waitForResponse(r=>r.url().endsWith('/api/suggestions')&&r.request().method()==='POST'&&r.status()===429);
 await page.goto('http://127.0.0.1:'+server.address().port);
 await Promise.all([viewResponse(),page.getByRole('button',{name:'Add to My Calendar'}).click()]);
 await page.getByText('Event saved',{exact:true}).waitFor();assert.equal(saves,1);
 await Promise.all([viewResponse(),page.getByRole('button',{name:'Edit and Add'}).click()]);
 const dialog=page.getByRole('dialog',{name:'Edit event'});await dialog.waitFor();
 assert.equal(await dialog.getByRole('textbox',{name:'Title'}).inputValue(),'Occasion');
 assert.equal(views,2);assert.equal(await page.getByText('Could not load or save campaigns.').count(),0);
});
