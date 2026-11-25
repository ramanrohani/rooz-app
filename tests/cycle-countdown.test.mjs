import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url),temp=mkdtempSync(tmpdir()+'/rooz-countdown-');
try{
 for(const folder of ['lib','app'])mkdirSync(temp+'/'+folder);
 const compile=(path,jsx=false)=>{
  let source=readFileSync(path,'utf8');
  for(const mod of ['react'])source=source.replaceAll("from '"+mod+"'","from "+JSON.stringify(require.resolve(mod)));
  if(jsx)source="import * as React from "+JSON.stringify(require.resolve('react'))+";\n"+source;
  writeFileSync(temp+'/'+path.replace(/\.tsx?$/,'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText);
 };
 for(const file of ['lib/calendar.ts','lib/period-cycle.ts','lib/cycle-countdown.ts'])compile(file);
 compile('app/cycle-rings.tsx',true);
 const {tehranDateKey,parts,parse}=require(temp+'/lib/calendar.js');
 const {countdown,cycleEstimate}=require(temp+'/lib/period-cycle.js');
 const {daysUntil,nearestCycleEvent}=require(temp+'/lib/cycle-countdown.js');
 const {default:CycleRings}=require(temp+'/app/cycle-rings.js');

 const settings={enabled:true,show_dots:true,cycle_length:28,period_length:5};
 const log={id:'a',start_date:'2026-04-01',end_date:'2026-04-05',flow:'',symptoms:[],mood:''};
 const open={...log,end_date:'',start_only:1};
 // Mirrors what the own-cycle page and the partner summary pass to the rings.
 const value=(logs,now,custom=settings)=>({period:countdown(logs,custom,now,false),ovulation:countdown(logs,custom,now,true),activeDay:cycleEstimate(logs,custom,now).activeDay});
 const nearest=(logs,now,custom)=>nearestCycleEvent(value(logs,now,custom),now);

 // Whole-day arithmetic.
 assert.equal(daysUntil('2026-04-15','2026-04-15'),0);
 assert.equal(daysUntil('2026-04-15','2026-04-14'),1);
 assert.equal(daysUntil('2026-04-14','2026-04-15'),null);
 assert.equal(daysUntil(null,'2026-04-15'),null);
 assert.equal(daysUntil('2026-02-30','2026-04-15'),null);

 // During the period the current period day is the summary.
 assert.deepEqual(nearest([open],'2026-04-03'),{phase:'active',index:0,days:26,today:false});
 // After the period ends: countdown to the estimated ovulation (day 14 before the next period).
 assert.deepEqual(nearest([log],'2026-04-06'),{phase:'ovulation',index:1,days:9,today:false});
 assert.deepEqual(nearest([open],'2026-04-06'),{phase:'ovulation',index:1,days:9,today:false});
 // Event day.
 assert.deepEqual(nearest([log],'2026-04-15'),{phase:'ovulation',index:1,days:0,today:true});
 // After ovulation: countdown to the next period.
 assert.deepEqual(nearest([log],'2026-04-16'),{phase:'period',index:0,days:13,today:false});
 assert.deepEqual(nearest([log],'2026-04-28'),{phase:'period',index:0,days:1,today:false});
 assert.deepEqual(nearest([log],'2026-04-29'),{phase:'period',index:0,days:0,today:true});
 // A missed period is never silently treated as observed.
 assert.deepEqual(nearest([log],'2026-04-30'),{phase:'none',index:0,days:null,today:false});
 // Irregular cycles have no ovulation estimate, so only the next period is counted.
 const irregular=[log,{...log,id:'b',start_date:'2026-05-01',end_date:'2026-05-05'},{...log,id:'c',start_date:'2026-06-13',end_date:'2026-06-17'}];
 assert.equal(cycleEstimate(irregular,settings,'2026-06-20').irregular,true);
 assert.equal(value(irregular,'2026-06-20').ovulation,null);
 assert.equal(nearest(irregular,'2026-06-20').phase,'period');
 assert.equal(nearestCycleEvent({period:null,ovulation:null,activeDay:null},'2026-04-06').phase,'none');
 // Disabled tracking exposes no forecast.
 assert.equal(nearest([log],'2026-04-06',{...settings,enabled:false}).phase,'none');
 // Custom 30-day cycle: ovulation is 16 days after the first day.
 assert.equal(nearest([log],'2026-04-06',{...settings,cycle_length:30}).days,11);

 // Day boundaries use Tehran calendar days, not the device or UTC day (UTC+03:30 all year).
 const before=tehranDateKey(new Date('2026-04-14T20:29:59Z')),after=tehranDateKey(new Date('2026-04-14T20:30:00Z'));
 assert.equal(before,'2026-04-14');assert.equal(after,'2026-04-15');
 assert.equal(nearest([log],before).days,1);
 assert.deepEqual([nearest([log],after).days,nearest([log],after).today],[0,true]);
 const lateUtc=tehranDateKey(new Date('2026-04-28T20:30:00Z'));
 assert.equal(lateUtc,'2026-04-29');assert.equal(nearest([log],lateUtc).today,true);
 // Year, leap-day and Nowruz boundaries.
 const yearEnd={...open,start_date:'2025-12-20'};
 assert.equal(nearest([yearEnd],'2025-12-31').days,3);
 assert.deepEqual([nearest([yearEnd],'2026-01-03').phase,nearest([yearEnd],'2026-01-03').today],['ovulation',true]);
 const leap={...open,start_date:'2028-02-10'};
 assert.equal(nearest([leap],'2028-02-23').days,1);
 assert.equal(nearest([leap],'2028-02-28').days,10);
 const nowruz={...open,start_date:'2025-02-21'};
 assert.equal(nearest([nowruz],'2025-03-06').days,1);
 assert.equal(nearest([nowruz],'2025-03-20').days,1);
 assert.equal(nearest([nowruz],'2025-03-21').today,true);
 assert.deepEqual([parts(parse('2025-03-20')).day,parts(parse('2025-03-21')).month,parts(parse('2025-03-21')).day],[30,1,1]);

 // Rendering: the leading card follows the nearest event, forecasts remain labelled as estimates, user selection still works.
 const html=(logs,now,extra={})=>renderToStaticMarkup(React.createElement(CycleRings,{value:value(logs,now),now,animateOnFirstView:false,...extra}));
 let markup=html([log],'2026-04-06');
 assert.ok(markup.includes('<strong>۹</strong>')&&markup.includes('روز تا تخمک‌گذاری احتمالی'));
 assert.ok(markup.includes('aria-pressed="true"'));
 assert.ok(markup.includes('پریود بعدی (تخمینی)')&&markup.includes('تخمک‌گذاری احتمالی (تخمینی)'));
 markup=html([log],'2026-04-16');
 assert.ok(markup.includes('<strong>۱۳</strong>')&&markup.includes('روز تا پریود بعدی'));
 markup=html([log],'2026-04-15');
 assert.ok(markup.includes('<strong>امروز</strong>')&&markup.includes('روز احتمالی تخمک‌گذاری')&&!markup.includes('روز تا'));
 markup=html([log],'2026-04-29');
 assert.ok(markup.includes('<strong>امروز</strong>')&&markup.includes('شروع احتمالی پریود بعدی'));
 markup=html([open],'2026-04-03');
 assert.ok(markup.includes('<strong>۳</strong>')&&markup.includes('روز پریود'));
 markup=html([log],'2026-04-30');
 assert.ok(markup.includes('<strong>—</strong>')&&markup.includes('تخمین در دسترس نیست'));
 console.log('PASS: cycle countdown selection, day boundaries and ring rendering');
}finally{rmSync(temp,{recursive:true,force:true})}
