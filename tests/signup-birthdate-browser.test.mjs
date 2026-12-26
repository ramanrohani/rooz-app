import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium,webkit} from 'playwright';
import {accountPage,accountScript} from '../lib/multiuser-pages.ts';

let browser,server;
try{
 const completed=[],nativeSubmissions=[];
 server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname;
  let response;
  if(path==='/account'){if(req.method!=='GET')nativeSubmissions.push(req.method);response=accountPage(url.searchParams.get('mode')||'register');if(url.searchParams.get('fixtureLocale')==='en')response=new Response((await response.text()).replace('<html lang="fa" dir="rtl">','<html lang="en" dir="ltr">'),{headers:response.headers})}
  else if(path==='/multiuser-account.js')response=new Response(accountScript,{headers:{'Content-Type':'text/javascript'}});
  else if(path.startsWith('/api/auth/signup-')){
   let body='';for await(const chunk of req)body+=chunk;
   if(path.endsWith('start'))response=Response.json({ok:true});
   else if(path.endsWith('verify'))response=Response.json({ok:true,ticket:'1'.repeat(64)});
   else if(path.endsWith('complete')){completed.push(JSON.parse(body));response=Response.json({error:'synthetic only; no account created'},{status:409});}
   else response=Response.json({error:'fixture route'},{status:404});
  }else response=new Response('',{status:404});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const wk=process.env.BROWSER==='webkit';
 const executablePath=wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH;
 browser=await (wk?webkit:chromium).launch({headless:true,executablePath});
 for(const width of [320,375,390,430]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
  context.setDefaultTimeout(9000);
  await context.route(new RegExp('^https?://(?!127\\.0\\.0\\.1:'+server.address().port+'/)'),route=>route.abort());
  const page=await context.newPage();
  console.log('START mobile signup width',width);
  await page.goto(origin+'/account?mode=register');
  assert.equal(await page.locator('#wizard').getAttribute('method'),'post');
  await page.locator('#signup-email').fill('synthetic@example.test');await page.locator('#wizard-submit').click();
  await page.locator('#code').fill('123456');await page.locator('#wizard-submit').click();
  await page.locator('#signup-name').fill('Synthetic');
  await page.locator('#signup-password').fill('Synthetic long password');await page.locator('#signup-confirm').fill('Synthetic long password');
  const before=completed.length;
  // On the small mobile viewport the true scroll/focus target must be tangible,
  // stable and hit-testable. Use genuine touch rather than forced clicks.
  // Only synthetic booleans/geometry; never print form values or credentials.
  const diagnostic=()=>page.evaluate(()=>{
   const button=document.querySelector('#wizard-submit'),r=button.getBoundingClientRect();
   const viewport=window.visualViewport,status=document.querySelector('#status');
   return {width:innerWidth,height:innerHeight,scrollY,visualViewport:viewport&&{width:viewport.width,height:viewport.height,offsetLeft:viewport.offsetLeft,offsetTop:viewport.offsetTop,pageLeft:viewport.pageLeft,pageTop:viewport.pageTop,scale:viewport.scale},
    rect:{x:r.x,y:r.y,width:r.width,height:r.height},hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id,disabled:button.disabled,
    activeId:document.activeElement?.id,activeTag:document.activeElement?.tagName,
    expectedBirth:document.querySelector('#signup-birth').value==='2000-08-08',
    undisclosedSelected:document.querySelector('#signup-gender').value==='undisclosed',
    nameFilled:!!document.querySelector('#signup-name').value.trim(),
    passwordLengthValid:document.querySelector('#signup-password').value.length>=12,
    passwordMatches:document.querySelector('#signup-password').value===document.querySelector('#signup-confirm').value,
    status:{role:status.getAttribute('role'),message:status.textContent}};
  });
  const submit=async()=>{
   const button=page.locator('#wizard-submit');
   // Scrolling is a user-equivalent native operation, not a forced activation.
   // WebKit's locator auto-scroll can time out in its separate actionability
   // gate even with this button onscreen. Measure the actual hit instead.
   await button.evaluate(el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});
    window.__roozSignupTestSubmitGeometry=null;
   });
   let point;
   try{
    // Playwright 1.58.2's waitForFunction poll checks predicate truthiness
    // without awaiting an async predicate. A Promise resolving false can
    // prematurely satisfy the poll in WebKit. Keep this predicate synchronous.
    // Require two successive stable comparisons over real RAF poll frames,
    // and require an enabled, visible, actual hit target at each sample.
    const handle=await page.waitForFunction(()=>{
     const el=document.querySelector('#wizard-submit');
     if(!el||el.disabled){window.__roozSignupTestSubmitGeometry=null;return false}
     const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
     if(x<0||y<0||x>=innerWidth||y>=innerHeight||r.width<=0||r.height<=0||!el.contains(document.elementFromPoint(x,y))){
      window.__roozSignupTestSubmitGeometry=null;return false;
     }
     const previous=window.__roozSignupTestSubmitGeometry;
     const count=previous&&Math.abs(previous.x-x)<1&&Math.abs(previous.y-y)<1?previous.count+1:0;
     window.__roozSignupTestSubmitGeometry={x,y,count};
     return count>=2?{x,y}:false;
    },null,{timeout:9000,polling:'raf'});
    point=await handle.jsonValue();await handle.dispose();
    assert.ok(point&&Number.isFinite(point.x)&&Number.isFinite(point.y),'Stable hit probe must return finite coordinates');
   }catch(error){
    throw Error('Mobile submit never became stable and hit-testable at width '+width+': '+JSON.stringify(await diagnostic()),{cause:error});
   }
   await page.touchscreen.tap(point.x,point.y);
  };

  const birth=page.locator('#signup-birth');
  const wheel=field=>page.locator('#birth-'+field);
  const option=(field,value)=>wheel(field).locator('[data-value="'+value+'"]');
  const choose=async(field,value)=>{
   await option(field,value).click();
   await page.waitForFunction(({field,value})=>document.querySelector('#birth-'+field+' [aria-selected=true]')?.dataset.value===value,{field,value});
  };
  const selected=field=>wheel(field).locator('[aria-selected=true]').getAttribute('data-value');
  assert.equal(await birth.getAttribute('type'),'hidden','Birthdate never summons a typing keyboard');
  assert.equal(await birth.inputValue(),'');
  assert.equal(await page.locator('[data-birth-calendar=persian]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByRole('listbox').count(),3);
  for(const field of ['day','month','year'])assert.equal(await selected(field),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'No horizontal document overflow at '+width);
  const dimensions=await page.locator('.birth-wheel').evaluateAll(rows=>rows.map(el=>({w:el.getBoundingClientRect().width,h:el.clientHeight,row:el.querySelector('[role=option]').getBoundingClientRect().height})));
  assert.equal(dimensions.length,3);
  for(const wheel of dimensions){
   assert.ok(wheel.w>=54);assert.equal(wheel.h,132);
   // getBoundingClientRect uses fractional device coordinates: a 44px row
   // may report 44.0000305 after the browser's float arithmetic.
   assert.ok(Math.abs(wheel.row-44)<0.001,'wheel row measures 44 CSS pixels within subpixel precision: '+wheel.row);
  }
  await submit();await page.getByRole('alert').waitFor();
  assert.equal(completed.length,before,'Neutral birth date does not submit');
  await wheel('day').focus();await wheel('day').press('ArrowDown');
  assert.equal(await selected('day'),'1');
  await wheel('day').press('Home');assert.equal(await selected('day'),'');
  await option('day','1').tap();assert.equal(await selected('day'),'1','Genuine touch can select a wheel row');
  await wheel('day').press('Home');assert.equal(await selected('day'),'');
  // Native wheel scrolling changes the centered accessible option; clicking
  // another value or keyboard selection must not require a typed date.
  await wheel('day').evaluate(el=>{el.scrollTop=44*12});
  await page.waitForFunction(()=>document.querySelector('#birth-day [aria-selected=true]')?.dataset.value==='12');
  await choose('year','1399');await choose('month','12');await choose('day','30');
  assert.equal(await birth.inputValue(),'2021-03-20','Leap Esfand 30 converts to exact Gregorian date');
  await choose('year','1400');
  assert.equal(await option('day','30').count(),0,'Non-leap Esfand does not offer day 30');
  assert.equal(await selected('day'),'','Changing to invalid month/year requires explicitly choosing day again');
  assert.equal(await birth.inputValue(),'');
  await choose('year','1399');await choose('day','30');
  await submit();await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(),/۱۸ سال/);
  assert.equal(completed.length,before,'Underage date never proceeds from the browser');
  await page.locator('[data-birth-calendar=gregory]').click();
  assert.equal(await birth.inputValue(),'2021-03-20','Switching calendars preserves the exact chosen day');
  assert.equal(await selected('year'),'2021');assert.equal(await selected('month'),'3');assert.equal(await selected('day'),'20');
  await choose('year','2000');await choose('month','2');await choose('day','29');
  assert.equal(await birth.inputValue(),'2000-02-29','Gregorian leap day accepted');
  await choose('year','2001');
  assert.equal(await option('day','29').count(),0);assert.equal(await selected('day'),'');assert.equal(await birth.inputValue(),'');
  await choose('year','2000');await choose('day','29');
  await page.locator('[data-birth-calendar=persian]').click();
  assert.equal(await birth.inputValue(),'2000-02-29');assert.equal(await selected('year'),'1378');assert.equal(await selected('month'),'12');assert.equal(await selected('day'),'10');
  await choose('year','1278');await choose('month','10');await choose('day','10');
  assert.equal(await birth.inputValue(),'','Converted dates before server minimum 1900-01-01 are invalid');
  await choose('day','11');assert.equal(await birth.inputValue(),'1900-01-01');
  // Exactly the Tehran civil-date cutoff is accepted; the next day is not.
  await page.locator('[data-birth-calendar=gregory]').click();
  const now=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).map(p=>[p.type,Number(p.value)]));
  const cutoff=new Date(Date.UTC(now.year-18,now.month-1,now.day));
  if(cutoff.getUTCMonth()+1!==now.month)cutoff.setUTCDate(cutoff.getUTCDate()-1);
  const after=new Date(cutoff.getTime()+86400000);
  const pickGregorian=async(date)=>{
   await choose('year',String(date.getUTCFullYear()));await choose('month',String(date.getUTCMonth()+1));await choose('day',String(date.getUTCDate()));
  };
  await pickGregorian(after);
  await submit();await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/۱۸ سال/);
  assert.equal(completed.length,before);
  await pickGregorian(cutoff);
  assert.equal(await birth.inputValue(),cutoff.toISOString().slice(0,10));
  await submit();await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(),/جنسیت/,'Exactly 18 reaches independent required-gender validation');
  await page.locator('[data-birth-calendar=persian]').click();
  await choose('year','1379');await choose('month','5');await choose('day','18');
  assert.equal(await birth.inputValue(),'2000-08-08');
  assert.equal(await page.locator('#signup-gender').inputValue(),'','No gender is preselected');
  await submit();await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(),/جنسیت/);
  assert.equal(completed.length,before,'Omitted gender never proceeds');
  await page.locator('#signup-gender').selectOption('undisclosed');
  console.log('FINAL synthetic submit ready width',width,JSON.stringify(await diagnostic()));
  let response;
  try{
   [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/signup-complete'),submit()]);
  }catch(error){
   console.log('FINAL synthetic submit failure width',width,JSON.stringify(await diagnostic()));
   throw error;
  }
  assert.equal(response.status(),409);
  assert.equal(completed.length,before+1);assert.equal(completed.at(-1).birthDate,'2000-08-08');assert.equal(completed.at(-1).gender,'undisclosed');
  assert.equal(Object.keys(completed.at(-1)).filter(key=>/birth/i.test(key)).length,1,'Only the canonical date leaves the page');
  assert.equal(new URL(page.url()).search,'?mode=register','Sensitive form fields never enter the URL');
  await context.close();
  console.log('PASS mobile signup width',width);
 }
 const english=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const ep=await english.newPage();await ep.goto(origin+'/account?mode=register&fixtureLocale=en');
 await ep.waitForFunction(()=>document.querySelector('[data-birth-calendar=gregory]')?.getAttribute('aria-pressed')==='true');
 assert.equal(await ep.locator('#birth-year-label').innerText(),'Year');
 assert.equal(await ep.locator('#birth-month [data-value="1"]').innerText(),'January');
 assert.equal(await ep.locator('#signup-birth').inputValue(),'');
 await english.close();
 // If the account script cannot load, the browser must not submit the native
 // form at all. Method POST and account CSP protect dummy credentials/identity.
 const noJs=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 for(const mode of ['login','register']){
  const safePage=await noJs.newPage();
  const target=origin+'/account?mode='+mode;
  await safePage.goto(target);
  await safePage.locator(mode==='login'?'#email':'#signup-email').fill('no-script@example.test');
  if(mode==='login')await safePage.locator('#password').fill('Synthetic no-script password');
  assert.equal(await safePage.locator('form').getAttribute('method'),'post');
  const requests=[];
  safePage.on('request',request=>{if(request.isNavigationRequest())requests.push(request.method())});
  const point=await safePage.locator('form button[type=submit]').evaluate(el=>{
   el.scrollIntoView({block:'center',behavior:'instant'});
   const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   return {x,y,hit:el.contains(document.elementFromPoint(x,y)),enabled:!el.disabled,within:x>=0&&x<innerWidth&&y>=0&&y<innerHeight};
  });
  assert.ok(point.hit&&point.enabled&&point.within,'The native submit button receives the real click');
  // Actual mouse input avoids Playwright locator.click waiting for a
  // scheduled navigation which the required CSP deliberately prevents.
  await Promise.all([safePage.waitForEvent('console',{predicate:message=>/form-action/i.test(message.text()),timeout:9000}),safePage.mouse.click(point.x,point.y)]);
  assert.equal(safePage.url(),target);
  assert.deepEqual(requests,[]);
  assert.deepEqual(nativeSubmissions,[]);
  await safePage.close();
 }
 await noJs.close();
 console.log('PASS: touch/keyboard/scroll wheel, neutral/invalid/underage and exact Tehran cutoff, leap Esfand/February, calendar conversion, required explicit gender and canonical synthetic request at 320/375/390/430; Gregorian in English-root fixture');
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve))}
