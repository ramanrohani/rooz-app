import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const dir=mkdtempSync(tmpdir()+'/rooz-milestones-');
try{
 await build({entryPoints:['lib/period-cycle.ts'],bundle:true,platform:'node',format:'esm',outfile:dir+'/cycle.mjs'});
 const {cycleTimeline,cycleMilestones}=await import(pathToFileURL(dir+'/cycle.mjs'));
 const settings={enabled:true,show_dots:true,cycle_length:28,period_length:5};
 const log={id:'test',start_date:'2026-04-01',end_date:'2026-04-05',start_only:1};
 const timeline=(date,logs=[log],s=settings)=>cycleTimeline(logs,s,date);
 for(const [date,kind,days,phase] of [
  ['2026-04-05','fertile',5,'period'],['2026-04-06','fertile',4,'other'],
  ['2026-04-10','fertile',0,'fertile'],['2026-04-11','ovulation',4,'fertile'],
  ['2026-04-15','ovulation',0,'ovulation'],['2026-04-16','pms',6,'fertile'],
  ['2026-04-20','pms',2,'other'],['2026-04-22','pms',0,'pms'],
  ['2026-04-23','period',6,'pms'],['2026-04-29','period',0,'unknown']
 ]){const result=timeline(date);assert.deepEqual([result.next.kind,result.next.days,result.phase],[kind,days,phase],date)}
 assert.equal(timeline('2026-04-30').next,null);assert.equal(timeline('2026-04-30').overdue,true);
 assert.equal(timeline('2026-05-01',[]),null);assert.equal(timeline('2026-04-05',[log],{...settings,enabled:false}),null);
 const fresh=timeline('2026-04-28',[log,{...log,id:'next',start_date:'2026-04-28',end_date:''}]);
 assert.equal(fresh.cycleDay,1);assert.equal(fresh.todayIndex,0);assert.equal(fresh.next.kind,'fertile');
 assert.deepEqual(timeline('2026-04-12',[log],{...settings,show_dots:false}),timeline('2026-04-12'),'calendar dots do not disable clock');
 const irregular=[{...log,start_date:'2026-01-01'},{...log,start_date:'2026-01-28'},log];
 assert.deepEqual(cycleMilestones(irregular,settings,'2026-04-10').map(e=>e.kind),['pms','period']);
 const nowruz=timeline('2025-03-20',[{...log,start_date:'2025-02-21',end_date:'2025-02-25'}]);
 assert.deepEqual(nowruz.next,{kind:'period',date:'2025-03-21',days:1});
 const leap=timeline('2024-02-28',[{...log,start_date:'2024-02-01',end_date:'2024-02-05'}]);
 assert.equal(leap.next.date,'2024-02-29');assert.equal(leap.next.days,1);
 assert.equal(timeline('2026-04-01').days.length,28);
 assert.equal(timeline('2026-04-01').days[14].phase,'ovulation');
 console.log('PASS: current phases, today/future milestones, missed-period honesty, new observation, irregularity, Nowruz and leap day');
}finally{rmSync(dir,{recursive:true,force:true})}
