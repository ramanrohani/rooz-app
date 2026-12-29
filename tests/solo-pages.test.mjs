import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),dir=mkdtempSync(tmpdir()+'/rooz-pages-');
try{
 await build({entryPoints:['app/calendar-app.tsx'],bundle:true,platform:'node',format:'cjs',jsx:'automatic',external:['react','react-dom','react/jsx-runtime'],outfile:dir+'/app.cjs'});
 // Resolve React from the project in the transient module without copying dependencies.
 const paths=Object.fromEntries(['react','react-dom','react/jsx-runtime'].map(id=>[id,require.resolve(id)]));
 const Module=require('node:module'),original=Module._resolveFilename;
 Module._resolveFilename=function(id,...args){return paths[id]?paths[id]:original.call(this,id,...args)};
 const App=require(dir+'/app.cjs').default;Module._resolveFilename=original;
 const originalState=React.useState;
 const member={id:'a',slot:1,name:'آزمایشی',available_start:'09:00',available_end:'22:00'};
 try{
  for(const cycleEligible of [false,true])for(const couple of [false,true])for(const page of ['today','calendar','partner','board','settings']){
   let index=0;const data={me:'a',cycleEligible,couple:couple?'pair':null,members:[member,...(couple?[{...member,id:'b',slot:2,name:'همراه'}]:[])],events:[],tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[]};
   React.useState=initial=>{const n=index++;return originalState(n===16?data:n===19?false:n===22?page:initial)};
   const html=renderToStaticMarkup(React.createElement(App));
   const bottom=html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
   const navButtons=bottom.match(/<button\b[^>]*>/g)||[];
   assert.equal(navButtons.filter(tag=>tag.includes('class="fab"')).length,0,'floating quick-add is outside mobile navigation');
   assert.equal(navButtons.length,cycleEligible?6:5,'tab count excludes floating quick-add action');
   const quickAdd=(html.match(/<button\b[^>]*>/g)||[]).filter(tag=>tag.includes('class="fab"'));
   const expectQuickAdd=!['cycle','settings','board','goals'].includes(page)&&!(page==='partner'&&couple);
   assert.equal(quickAdd.length,Number(expectQuickAdd),'quick-add stays reachable once on the eligible pages');
   if(expectQuickAdd)assert.ok(quickAdd[0].includes('aria-label="رویداد جدید"'));
   assert.equal(bottom.includes('هدف‌های من'),true);
   assert.equal(bottom.includes('چرخه من'),cycleEligible);
   assert.equal(bottom.includes('تنظیمات'),false);
   assert.equal(html.includes('class="icon-button header-settings"'),true);
   assert.equal(html.includes('class="topbar has-mobile-settings"'),true);
   assert.equal(html.includes('class="header-settings-label">تنظیمات'),true);
   assert.ok(!html.includes('settings-card cycle-link'));
   const main=html.match(/<main>([\s\S]*?)<\/main>/)[1];
   if(!couple&&page!=='settings')assert.ok(!/پارتنر|دونفره|هردومون|کارهای مشترک|کنار هم/.test(main),'Solo leakage on '+page);
   if(!couple)assert.ok(!html.includes('یادآوری برنامهٔ بعدی به پارتنر'));
   assert.ok(html.includes(couple?'زمان ما':'زمان من'));
   if(page==='board')assert.equal(main.includes('کارهای مشترک'),couple);
   assert.equal(main.includes('گوگل کلندر'),page==='settings');
   if(page==='settings'){assert.ok(main.includes('مدیریت پارتنر'));assert.equal(main.includes('متصل به'),couple)}
  }
 }finally{React.useState=originalState}
 console.log('PASS: all five authenticated pages rendered in Solo and Couple; no Solo partner copy outside Settings');
}finally{rmSync(dir,{recursive:true,force:true})}
