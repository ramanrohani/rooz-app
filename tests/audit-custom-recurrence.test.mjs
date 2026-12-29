import assert from 'node:assert/strict';
import test from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
const {expandEvents,parseGoogleRecurrence,RecurrenceExpansionIncomplete}=await importTestBundle("export * from './lib/features'; export {parseGoogleRecurrence} from './lib/google-calendar-events';");
const item=(rule,date='2020-01-01',extra={})=>({id:'fixture',date,title:'Fixture',start:'09:00',end:'10:00',...parseGoogleRecurrence(['RRULE:'+rule],date),...extra});
const dates=(e,from,to=from)=>expandEvents([e],from,to).map(o=>o.date);
test('late COUNT from imported origin, exact edge and exclusion on generated count',()=>{
 assert.deepEqual(dates(item('FREQ=DAILY;COUNT=10000'),'2026-12-24','2026-12-27'),['2026-12-24','2026-12-25','2026-12-26','2026-12-27']);
 const counted=item('FREQ=DAILY;COUNT=2551','2020-01-01',{excluded_occurrence_dates:['2026-12-24']});
 assert.deepEqual(dates(counted,'2026-12-24','2026-12-27'),['2026-12-25']);
 assert.deepEqual(dates({...counted,excluded_occurrence_dates:['2020-01-01','2026-12-24','2026-12-25']},'2026-12-24','2026-12-27'),[]);
});
test('COUNT prefix preserves interval, BYDAY and month/year phases after 4 years',()=>{
 const daily=item('FREQ=DAILY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=548');
 assert.deepEqual(dates(daily,'2026-12-24','2026-12-31'),['2026-12-25']);
 assert.deepEqual(dates(item('FREQ=DAILY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=547'),'2026-12-24','2026-12-31'),[]);
 const monthly=item('FREQ=MONTHLY;BYDAY=-1FR;COUNT=84');
 assert.deepEqual(dates(monthly,'2026-12-24','2026-12-31'),['2026-12-25']);
 assert.deepEqual(dates(item('FREQ=MONTHLY;BYDAY=-1FR;COUNT=83'),'2026-12-24','2026-12-31'),[]);
 const weekly=item('FREQ=WEEKLY;INTERVAL=2;BYDAY=WE;COUNT=183');
 assert.deepEqual(dates(weekly,'2026-12-20','2026-12-31'),['2026-12-23']);
 assert.deepEqual(dates(item('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3'),'2028-02-28','2032-03-01'),['2028-02-29']);
});
test('uncounted and count-near visible custom recurrence obey UNTIL and exclusions',()=>{
 assert.deepEqual(dates(item('FREQ=MONTHLY;INTERVAL=2;BYDAY=-1FR','2020-02-01'),'2026-12-01','2027-01-31'),['2026-12-25']);
 assert.deepEqual(dates(item('FREQ=DAILY;INTERVAL=2;UNTIL=20261227','2020-01-01'),'2026-12-24','2026-12-29'),['2026-12-25','2026-12-27']);
});
test('budget uncertainty is explicit in strict availability and never erases ordinary records from listing',()=>{
 const huge=item('FREQ=DAILY;COUNT=10000;BYMONTH=2','1700-01-01');
 const today={...item('FREQ=DAILY;COUNT=1','2026-12-27'),id:'ordinary',repeat_rule:'none'};
 const listed=expandEvents([huge,today],'2026-12-27','2026-12-27');
 assert.deepEqual(listed.map(e=>e.id),['ordinary']);assert.equal(listed.incompleteRecurrence,true);
 assert.throws(()=>expandEvents([huge,today],'2026-12-27','2026-12-27',true),RecurrenceExpansionIncomplete);
 const unsupported={...today,id:'unknown',date:'2020-01-01',recurrence_unsupported:true};
 assert.throws(()=>expandEvents([unsupported],'2026-12-27','2026-12-27',true),RecurrenceExpansionIncomplete);
});
