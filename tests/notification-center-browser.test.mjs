import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';

test('notification history, settings, and permission require explicit user actions in both layouts',async t=>{
 const fixture=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';
 import NotificationCenter from './app/notification-center';
 createRoot(document.querySelector('main')).render(<NotificationCenter account="fixture" navigate={()=>{}}/>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const assets={'/fixture.js':['text/javascript',fixture.outputFiles[0].text],'/globals.css':['text/css',readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'')],'/pickers.css':['text/css',readFileSync('public/rooz-pickers.css','utf8')]};
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://fixture.invalid'),asset=assets[url.pathname];
  if(asset){res.setHeader('content-type',asset[0]);return res.end(asset[1])}
  const en=url.searchParams.get('lang')==='en';
  res.setHeader('content-type','text/html');
  res.end('<html lang="'+(en?'en':'fa')+'" dir="'+(en?'ltr':'rtl')+'" data-theme="'+(en?'light':'green')+'" data-appearance="'+(en?'glass':'solid')+'"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"><link rel="stylesheet" href="/pickers.css"><main></main><script src="/fixture.js"></script></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const wk=process.env.BROWSER==='webkit';
 const browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 for(const en of [false,true]){
  const page=await browser.newPage({viewport:{width:en?1440:390,height:850}});
  let seen=null,removed=false,writes=0;
  try{
   await page.route(/\/api\/notifications(?:\/devices)?$/,async route=>{
    const req=route.request();
    assert.equal(req.headers()['x-rooz-account'],'fixture');
    if(req.url().endsWith('/devices'))return route.fulfill({json:{key:'fixture-key',devices:[]}});
    if(req.method()==='POST'){
     writes++;const {action}=req.postDataJSON();if(action==='readAll')seen=Date.now();if(action==='clear')removed=true;
     return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:{history:removed?[]:[{id:'one',category:'events',created:Date.now(),seen}],unread:seen||removed?0:1,
     preferences:{inApp:true,push:false,telegram:true,categories:['events'],timezone:'UTC',quietStart:'',quietEnd:'',defaultMinutes:15,sensitivePreview:false}}});
   });
   await page.addInitScript(()=>{window.permissionCalls=0;Object.defineProperty(window,'PushManager',{value:class{}});Object.defineProperty(window,'Notification',{value:{requestPermission(){window.permissionCalls++;return Promise.resolve('denied')}}})});
   await page.goto('http://127.0.0.1:'+server.address().port+'/?lang='+(en?'en':'fa'));
   const trigger=page.getByRole('button',{name:en?'Notifications 1':'مرکز اعلان‌ها 1'});
   await trigger.click();
   const panel=page.getByRole('dialog',{name:en?'Notifications':'مرکز اعلان‌ها'});
   const expected=en?'Mark all read':'خواندن همه';
   await panel.getByRole('button',{name:expected}).click();
   await panel.getByText(en?/Read$/:/خوانده‌شده$/).waitFor();
   const screenshots=process.env.ROOZ_NOTIFICATION_SCREENSHOTS;
   if(screenshots&&!wk){mkdirSync(screenshots,{recursive:true});await page.screenshot({path:screenshots+'/'+(en?'desktop-en':'mobile-fa')+'.png',animations:'disabled'})}
   await panel.getByRole('button',{name:en?'Notification settings':'تنظیمات اعلان‌ها'}).click();
   assert.equal(await panel.getByRole('checkbox',{name:en?'In-app notifications':'اعلان در برنامه'}).count(),0);
   assert.equal(await panel.getByRole('checkbox',{name:en?'Telegram reminders':'یادآوری‌های تلگرام'}).isChecked(),true);
   assert.equal(await page.evaluate(()=>window.permissionCalls),0);
   const enable=panel.getByRole('button',{name:en?'Enable on this device':'فعال‌سازی روی این دستگاه'});
   const button=await enable.elementHandle({timeout:4000});
   try{
    // In a tall settings sheet this control starts below the visible portion
    // of the dialog. Scroll like a user, then insist that a real click lands.
    const delta=await button.evaluate(el=>{const b=el.getBoundingClientRect(),d=el.closest('dialog').getBoundingClientRect();return b.top<d.top||b.bottom>d.bottom?(b.top+b.bottom-d.top-d.bottom)/2:0});
    if(delta){await panel.hover();await page.mouse.wheel(0,Math.round(delta))}
    const ready=await page.waitForFunction(el=>{
     const b=el.getBoundingClientRect(),d=el.closest('dialog').getBoundingClientRect();
     return b.top>=d.top&&b.bottom<=d.bottom&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
    },button,{timeout:4000});await ready.dispose();
   }finally{await button.dispose()}
   await enable.click({timeout:4000}).catch(async error=>{throw Error(await panel.innerText(),{cause:error})});
   await panel.getByText(en?'Notification permission was declined.':'مجوز اعلان داده نشد.').waitFor();
   assert.equal(await page.evaluate(()=>window.permissionCalls),1);
   await panel.getByRole('button',{name:en?'Back to notifications':'بازگشت به اعلان‌ها'}).click();
   await panel.getByRole('button',{name:en?'Clear history':'پاک کردن تاریخچه'}).click();
   await panel.getByRole('button',{name:en?'Confirm':'تأیید'}).click();
   await panel.getByText(en?'No notifications yet.':'هنوز اعلانی نداری.').waitFor();
   assert.equal(writes,2);
  }finally{await page.close()}
 }
});
