import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright';
import {readFileSync,mkdirSync} from 'node:fs';

test('picker selections remain staged until confirmation across locales and viewport sizes',async()=>{
 const bundle=await build({stdin:{contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';
 import{DatePicker,TimePicker,PickerCalendar}from'./app/pickers';
 function Fixture(){const [d,date]=useState('2025-03-20'),[t,time]=useState('00:01');
 return <PickerCalendar.Provider value={document.documentElement.lang==='fa'?'persian':'gregory'}><DatePicker aria-label={document.documentElement.lang==='fa'?'تاریخ':'Date'} value={d} onChange={date}/><TimePicker aria-label="time" value={t} onChange={time}/><output>{d} {t}</output></PickerCalendar.Provider>}
 createRoot(document.querySelector('main')).render(<Fixture/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',write:false});
 const isWebKit=process.env.BROWSER==='webkit';
 const browser=await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.WEBKIT_EXECUTABLE_PATH:process.env.CHROMIUM_PATH});
 try{
 for(const width of [320,375,390,393,402,430,768,1024,1440]){
 const page=await browser.newPage({viewport:{width,height:800}});
 try{
 for(const lang of ['fa','en']){
 const fa=lang==='fa';
 await page.setContent('<html lang="'+lang+'" dir="'+(fa?'rtl':'ltr')+'"><main></main></html>');
 await page.addStyleTag({content:readFileSync('app/globals.css','utf8').replace(/^@import[^\n]*\n/m,'')});
 await page.addStyleTag({content:readFileSync('public/rooz-pickers.css','utf8')});
 await page.evaluate(({width,lang})=>{
   document.documentElement.dataset.theme=width>=768?'light':'green';
   document.documentElement.dataset.appearance=lang==='en'?'glass':'solid';
  },{width,lang});
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 const trigger=page.getByRole('button',{name:fa?'تاریخ':'Date',exact:true});await trigger.click();
 const panel=page.getByRole('dialog');
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).opacity),'1');assert.match(await panel.innerText(),fa?/۱۴۰۳/:/2025/);
 await panel.getByRole('button',{name:fa?'ماه بعد':'Next month'}).click();
 const day=panel.locator('[aria-pressed]').first();await day.click();
 if(process.env.PICKER_SCREENSHOTS&&((width===390&&fa)||(width===1440&&!fa))){mkdirSync(process.env.PICKER_SCREENSHOTS,{recursive:true});await page.screenshot({path:process.env.PICKER_SCREENSHOTS+'/'+lang+'-'+width+'.png'})}
 const box=await panel.boundingBox();assert.ok(box.x>=-1&&box.x+box.width<=width+1);
 await panel.getByRole('button',{name:fa?'تأیید':'Confirm'}).click();
 assert.match(await page.locator('output').innerText(),fa?/2025-03-21/:/2025-04-01/);
 assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
 await page.getByRole('button',{name:'time',exact:true}).click();
 await panel.getByRole('textbox').fill('2359');
 await panel.getByRole('button',{name:fa?'انصراف':'Cancel'}).click();
 assert.match(await page.locator('output').innerText(),/00:01$/);
 await page.getByRole('button',{name:'time',exact:true}).click();
 await panel.getByRole('textbox').fill('2359');
 await panel.getByRole('button',{name:fa?'تأیید':'Confirm'}).click();
 assert.match(await page.locator('output').innerText(),/23:59$/);
 }
 }finally{await page.close()}
 }
 }finally{await browser.close()}
});
