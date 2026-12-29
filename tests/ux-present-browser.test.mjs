import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

test('timeline proportions, reachable mobile actions, consented cycle summary and notification time zone',async t=>{
 const {outputFiles}=await build({stdin:{contents:"import {createRoot} from 'react-dom/client';import CalendarApp from './app/calendar-app';createRoot(document.getElementById('root')).render(<CalendarApp/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 const server=createServer((req,res)=>{
  if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');return res.end(outputFiles[0].contents)}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><html lang="fa" dir="rtl" data-theme="light"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const isWebKit=process.env.BROWSER==='webkit';
 const browser=await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format();
 for(const width of isWebKit?[375]:[375,1440]){
  const context=await browser.newContext({viewport:{width,height:width===375?812:900},isMobile:width===375,hasTouch:width===375});
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let consent=true,posts=0;
  let preferences={inApp:true,push:false,telegram:false,sensitivePreview:false,categories:['events'],timezone:'Asia/Tehran',quietStart:'',quietEnd:'',defaultMinutes:15};
  const event={id:'fixture-shared-today',owner_id:'a',date,start:'09:00',end:'10:00',title:'تمرین پیانو',notes:'',shared:true,visibility:'details',invitation_status:'accepted',color:'#baa6da',revision:1};
  await page.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(!url.pathname.startsWith('/api/'))return route.continue();
   if(url.pathname==='/api/calendar')return route.fulfill({json:{
    me:'a',couple:'pair',cycleEligible:false,features:['calendar','goals','couple','free-time','tasks'],
    members:[{id:'a',name:'سارا',slot:1,available_start:'09:00',available_end:'18:00'},{id:'b',name:'نیما',slot:2,available_start:'09:00',available_end:'18:00'}],
    events:[event],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[{theme:'light',calendar:'persian',glassEnabled:false}],goal_sessions:[],syncedAt:new Date().toISOString(),
   }});
   if(url.pathname==='/api/cycle'&&url.searchParams.get('view')==='partner')return route.fulfill({json:consent?{phase:'fertile',next:{kind:'ovulation',date,days:0}}:null});
   if(url.pathname==='/api/notifications'){
    if(req.method()==='POST'){posts++;preferences=req.postDataJSON().preferences;return route.fulfill({json:{ok:true}})}
    return route.fulfill({json:{history:[],unread:0,preferences}});
   }
   if(url.pathname==='/api/notifications/devices')return route.fulfill({json:{key:'',devices:[]}});
   if(url.pathname==='/api/goals')return route.fulfill({json:{goals:[],sessions:[],entries:[]}});
   return route.fulfill({json:{ok:true}});
  });
  try{
   await page.goto(origin);
   const track=page.getByRole('group',{name:'زمان‌بندی سارا',exact:true});
   const bar=track.getByRole('button',{name:/تمرین پیانو/});
   await bar.waitFor();
   assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
   const ratio=await bar.evaluate(node=>node.getBoundingClientRect().width/node.parentElement.getBoundingClientRect().width);
   assert.ok(Math.abs(ratio-1/18)<0.012,'one hour is proportional');
   if(width===375){
    assert.equal(await bar.locator('small').isVisible(),false,'short bar does not clip clock text');
    const all=page.getByRole('button',{name:'دیدن همه',exact:true}).first();
    await all.scrollIntoViewIfNeeded();
    const reachable=await all.evaluate(el=>{const r=el.getBoundingClientRect();return [.16,.52,.86].every(f=>el.contains(document.elementFromPoint(r.left+r.width*f,r.top+r.height/2)))});
    assert.equal(reachable,true,'all portions of the link receive pointer input');
    await all.tap();
    await page.getByRole('button',{name:'هدف جدید',exact:true}).waitFor();
    await page.locator('.bottom-nav').getByRole('button',{name:'روز من',exact:true}).tap();
    const add=page.locator('button.fab').and(page.getByRole('button',{name:'رویداد جدید',exact:true}));
    const geometry=await add.evaluate(el=>{const r=el.getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return {outside:!el.closest('.bottom-nav'),width:r.width,height:r.height,left:r.left,right:r.right,bottom:r.bottom,navTop:nav.top,hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}});
    assert.ok(geometry.outside&&geometry.width>=44&&geometry.height>=44&&geometry.left>=0&&geometry.right<=width&&geometry.bottom<=geometry.navTop-12&&geometry.hit,'floating quick-add is reachable above the navigation: '+JSON.stringify(geometry));
    await add.tap();
    await page.getByRole('dialog').filter({has:page.getByLabel('عنوان رویداد')}).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog.event-sheet').waitFor({state:'hidden'});
   }
   await bar.focus();assert.equal(await bar.evaluate(el=>el===document.activeElement),true,'short block remains keyboard focusable');await bar.press('Enter');
   await page.locator('.day-timeline').getByRole('status').filter({hasText:'تمرین پیانو'}).waitFor();
   const partnerNav=page.locator(width===375?'.bottom-nav':'.sidebar nav');
   await partnerNav.getByRole('button',{name:'زمان ما',exact:true}).click();
   const cycle=page.getByRole('region',{name:'چرخه پارتنر'});
   await cycle.getByText(/امروز.*تخمک‌گذاری/).waitFor();
   const headings=await page.locator('main h2, main h3').allTextContents();
   const index=title=>headings.findIndex(text=>text===title);
   const sections=['برنامه‌های مشترک','الان وقت داری؟','حس‌وحال ما','چرخه پارتنر'].map(index);
   assert.ok(sections.every((n,i)=>n>=0&&(i===0||n>sections[i-1])),JSON.stringify(headings));
   consent=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await cycle.waitFor({state:'detached'});
   await page.getByRole('button',{name:'مرکز اعلان‌ها 0',exact:true}).click();
   const inbox=page.getByRole('dialog',{name:'مرکز اعلان‌ها'});
   await inbox.getByRole('button',{name:'تنظیمات اعلان‌ها',exact:true}).click();
   const zone=inbox.getByLabel('منطقهٔ زمانی',{exact:true});
   await zone.fill('Tehran');
   await inbox.getByRole('button',{name:'ذخیره',exact:true}).click();
   await inbox.getByRole('alert').filter({hasText:'این نام معتبر نیست'}).waitFor();
   assert.equal(await zone.evaluate(input=>document.activeElement===input),true);
   assert.equal(await zone.getAttribute('aria-invalid'),'true');
   assert.equal(posts,0,'reject before remote submission');
   await zone.fill('UTC');
   await inbox.getByRole('button',{name:'ذخیره',exact:true}).click();
   await inbox.getByText('هنوز اعلانی نداری.').waitFor();
   assert.equal(posts,1);assert.equal(preferences.timezone,'UTC');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
   assert.deepEqual(errors,[]);
  }finally{await context.close()}
 }
});
