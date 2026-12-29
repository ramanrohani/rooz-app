import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

test('mobile FAB and event fields remain usable across widths, themes, directions and glass mode',async()=>{
const dir=mkdtempSync(tmpdir()+'/rooz-mobile-fab-');
let server,browser;
try{
 await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import App from './app/calendar-app';createRoot(document.getElementById('root')).render(<App/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:dir+'/app.js'});
 const css=readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'');
 server=createServer((req,res)=>{
  if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(dir+'/app.js'));return}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<html lang="fa" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const isWebkit=process.env.BROWSER==='webkit',engine=isWebkit?webkit:chromium;
 browser=await engine.launch({headless:true,executablePath:isWebkit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 const origin='http://127.0.0.1:'+server.address().port;
 const themes=['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light'];
 for(const width of [320,390,1366]){
  const mobile=width<768,context=await browser.newContext({viewport:{width,height:width===320?640:844},isMobile:mobile,hasTouch:mobile});
  const page=await context.newPage(),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.fallback():route.abort());
  await page.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.pathname==='/api/calendar'&&request.method()==='POST'){
    posts.push(request.postDataJSON());return route.fulfill({json:{ok:true}});
   }
   const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran'}).format(new Date());
   const calendar={me:'synthetic',cycleEligible:true,couple:null,members:[{id:'synthetic',slot:1,name:'آزمایش',available_start:'09:00',available_end:'22:00'}],events:[{id:'fixture',owner_id:'synthetic',date,title:'رویداد آزمایشی',start:'10:00',end:'11:00',color:'#baa6da',category:'personal',shared:0,visibility:'details',invitation_status:'none',revision:1}],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[],syncedAt:new Date().toISOString()};
   return route.fulfill({json:url.pathname==='/api/cycle'?{gender:'female',sharing:false,days:[],settings:{enabled:false,show_dots:true,cycle_length:28,period_length:5},logs:[]}:url.pathname==='/api/google-calendar/status'?{configured:false,connected:false}:calendar});
  });
  await page.goto(origin);
  await page.waitForFunction(()=>document.querySelector('.sidebar-profile')?.textContent.includes('آزمایش'));
  if(mobile){
   await page.locator('.fab').waitFor({state:'visible'});
   const geometry=await page.evaluate(themes=>{
    const root=document.documentElement,nav=document.querySelector('.bottom-nav'),fab=document.querySelector('.fab'),main=document.querySelector('main');
    const previous={theme:root.dataset.theme,appearance:root.dataset.appearance,dir:root.dir};
    const figures=[];
    for(const dir of ['rtl','ltr'])for(const theme of themes)for(const appearance of ['normal','glass']){
     root.dir=dir;root.dataset.theme=theme;root.dataset.appearance=appearance;
     const n=nav.getBoundingClientRect(),f=fab.getBoundingClientRect();
     const hit=document.elementFromPoint(f.left+f.width/2,f.top+f.height/2);
     figures.push({dir,theme,appearance,fabChild:nav.contains(fab),left:f.left,right:f.right,width:f.width,height:f.height,gap:n.top-f.bottom,padding:parseFloat(getComputedStyle(main).paddingBottom),navHeight:n.height,hit:!!hit?.closest('.fab'),noOverflow:root.scrollWidth<=innerWidth+1,navOwnsOnlyTabs:[...nav.children].every(b=>b.tagName==='BUTTON'&&!b.classList.contains('fab'))});
    }
    root.dir=previous.dir;root.dataset.theme=previous.theme;root.dataset.appearance=previous.appearance;
    return figures;
   },themes);
   for(const g of geometry){
    const label=width+' '+g.dir+' '+g.theme+'/'+g.appearance;
    assert.equal(g.fabChild,false,'FAB is outside nav '+label);
    assert.ok(g.left>=12&&g.left<=32&&g.right<=width-8,'physical left, fully in viewport '+label);
    assert.ok(g.width>=44&&g.height>=44&&g.gap>=12,'FAB touch target and separation from tabs '+label);
    assert.ok(g.padding>=g.navHeight+g.gap+g.height+6,'scroll reserve keeps final actions clear '+label);
    assert.equal(g.hit,true,'FAB is not clipped or covered '+label);
    assert.equal(g.noOverflow,true,'no horizontal overflow '+label);
    assert.equal(g.navOwnsOnlyTabs,true,'navigation contains only tabs '+label);
   }
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await page.waitForFunction(()=>document.querySelector('.sync-footer').getBoundingClientRect().bottom<document.querySelector('.fab').getBoundingClientRect().top);
   const nav=page.locator('.bottom-nav');
   await nav.getByRole('button',{name:'تقویم',exact:true}).click();
   await page.locator('.calendar-panel').waitFor();
   await page.locator('.fab').click();
  }else{
   assert.equal(await page.locator('.fab').isVisible(),false,'desktop retains sidebar action');
   assert.equal(await page.locator('.bottom-nav').isVisible(),false);
   await page.locator('.sidebar').getByRole('button',{name:'رویداد جدید',exact:true}).click();
  }
  const sheet=page.locator('dialog.event-sheet');await sheet.waitFor({state:'visible'});
  const options=sheet.locator('section.event-options');
  assert.equal(await sheet.locator('details.event-options, .event-options summary').count(),0,'no hidden/toggle details');
  await options.getByRole('heading',{name:'دسته‌بندی، رنگ و یادداشت'}).waitFor();
  const category=options.locator('select'),notes=options.locator('textarea'),palette=options.locator('.event-palette button');
  assert.equal(await category.isVisible(),true);
  assert.equal(await notes.isVisible(),true);
  assert.equal(await palette.count(),15);
  assert.ok(await palette.evaluateAll(buttons=>buttons.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)),'all swatches are touch targets');
  assert.equal(await category.inputValue(),'personal');
  assert.equal(await notes.inputValue(),'');
  assert.equal(await palette.filter({has:page.locator('svg')}).count(),1);
  await sheet.getByLabel('عنوان رویداد',{exact:true}).fill('آزمون فرم');
  await category.selectOption('work');
  await options.getByRole('button',{name:'آبی',exact:true}).click();
  await notes.fill('یادداشت آزمایشی');
  await notes.scrollIntoViewIfNeeded();
  const body=sheet.locator('.event-content'),head=sheet.locator('.modal-head'),save=sheet.getByRole('button',{name:'ذخیره رویداد'});
  assert.equal(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'inline fields fit '+width);
  assert.ok(await save.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}));
  assert.ok(await head.evaluate(el=>el.getBoundingClientRect().top>=0),'stable header accessible when details scroll');
  await save.click();
  await sheet.waitFor({state:'hidden'});
  const saved=posts.find(x=>x.action==='save')?.event;
  assert.equal(saved?.title,'آزمون فرم');assert.equal(saved?.category,'work');assert.equal(saved?.color,'#AFCBE6');assert.equal(saved?.notes,'یادداشت آزمایشی');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS '+width+'px: '+(mobile?'12 themes, normal/glass, RTL/LTR physical-left FAB above nav; ':'desktop sidebar preserved; ')+'inline category, 15 swatches, notes, scroll and synthetic save.');
 }
}finally{
 await browser?.close();
 if(server)await new Promise(resolve=>server.close(resolve));
 rmSync(dir,{recursive:true,force:true});
}
});
