import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

test('private marker hook discards old online scope and late responses across offline, reauthorization and account switch',async t=>{
 const engine=process.env.BROWSER==='webkit'?webkit:chromium;
 const browser=await engine.launch({executablePath:process.env.BROWSER==='webkit'?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 page.setDefaultTimeout(8000);
 await page.route('**/*',route=>route.abort());
 const result=await build({stdin:{contents:`
  import {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {useDayMarks,DayBadges} from './app/day-marks';
  window.markerRequests=[];
  window.fetch=(url,init)=>new Promise(resolve=>window.markerRequests.push({url,account:init.headers['X-Rooz-Account'],cache:init.cache,signal:init.signal,resolve}));
  window.replyMarker=(i,title)=>window.markerRequests[i].resolve(new Response(JSON.stringify({marks:[{date:'2027-03-21',kind:'holiday',fa:title,en:title}]}),{status:200}));
  const App=()=>{
   const [scope,setScope]=useState({account:'a',epoch:0});
   const info=useDayMarks(scope.account,'2027-03-01',scope.epoch);
   const change=account=>setScope(old=>({account,epoch:old.epoch+1}));
   return <><button onClick={()=>change(undefined)}>Suspend owner</button><button onClick={()=>change('a')}>Account A</button><button onClick={()=>change('b')}>Account B</button><DayBadges marks={info.days['2027-03-21']} en={true}/></>;
  };
  createRoot(document.getElementById('root')).render(<App/>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 await page.setContent('<div id="root"></div>');
 await page.addScriptTag({content:result.outputFiles[0].text});
 async function request(i,account){
  await page.waitForFunction(i=>window.markerRequests.length===i+1,i);
  assert.equal(await page.evaluate(i=>window.markerRequests[i].account,i),account);
  assert.equal(await page.evaluate(i=>window.markerRequests[i].cache,i),'no-store');
 }
 const badge=title=>page.getByLabel('Holiday · '+title,{exact:true});
 const reply=(i,title)=>page.evaluate(([i,title])=>window.replyMarker(i,title),[i,title]);
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 await request(0,'a');await reply(0,'A original');await badge('A original').waitFor();
 await click('Suspend owner');await badge('A original').waitFor({state:'detached'});
 await click('Account A');await request(1,'a');
 assert.equal(await page.locator('.date-badge').count(),0,'same-account new epoch receives no old result before fresh response');
 await click('Account B');await request(2,'b');
 assert.equal(await page.evaluate(()=>window.markerRequests[1].signal.aborted),true);
 await reply(2,'B fresh');await badge('B fresh').waitFor();
 // Intentionally deliver the canceled A request anyway, after B is rendered.
 // This emulates a transport that does not honor cancellation.
 await reply(1,'A late');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await badge('A late').count(),0);
 assert.equal(await badge('B fresh').count(),1);
 await click('Account A');await request(3,'a');assert.equal(await page.locator('.date-badge').count(),0);
 await reply(3,'A current');await badge('A current').waitFor();
 await page.evaluate(()=>dispatchEvent(new Event('offline')));
 await badge('A current').waitFor({state:'detached'});
 await page.evaluate(()=>dispatchEvent(new Event('online')));
 await request(4,'a');
 assert.equal(await page.locator('.date-badge').count(),0);
 await reply(4,'A reauthorized');await badge('A reauthorized').waitFor();
});
