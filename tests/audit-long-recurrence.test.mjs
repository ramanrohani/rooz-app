import assert from 'node:assert/strict';
import test from 'node:test';
import {importTestBundle} from './helpers/coverage.mjs';
const {expandEvents,parseGoogleRecurrence}=await importTestBundle("export {expandEvents} from './lib/features'; export {parseGoogleRecurrence} from './lib/google-calendar-events';");
const event=(start,lines,extra={})=>({id:'fixture',date:start,title:'Fixture',start:'09:00',end:'10:00',...parseGoogleRecurrence(lines,start),...extra});
const dates=(item,from,to=from)=>expandEvents([item],from,to).map(o=>o.date);
test('old supported imported daily series blocks the visible day, with or without UNTIL',()=>{
 for(const [start,rule] of [['2025-12-20','FREQ=DAILY;UNTIL=20270301T235959Z'],['2022-01-01','FREQ=DAILY']]){
   const e=event(start,['RRULE:'+rule]);assert.equal(e.repeat_rule,'daily');
   assert.deepEqual(dates(e,'2026-12-27'),['2026-12-27']);
   assert.deepEqual(dates({...e,excluded_occurrence_dates:['2026-12-27']},'2026-12-27'),[]);
 }
});
test('origin phase, month ends, inclusive UNTIL and future DTSTART survive a late query',()=>{
 const weekly=event('2020-01-05',['RRULE:FREQ=WEEKLY']);assert.deepEqual(dates(weekly,'2026-12-26','2026-12-28'),['2026-12-27']);
 const monthly=event('2020-01-31',['RRULE:FREQ=MONTHLY']);assert.deepEqual(dates(monthly,'2026-11-30','2026-12-31'),['2026-12-31']);
 const limited=event('2020-01-01',['RRULE:FREQ=DAILY;UNTIL=20261227T150000Z']);assert.deepEqual(dates(limited,'2026-12-26','2026-12-29'),['2026-12-26','2026-12-27']);
 assert.deepEqual(dates(event('2028-01-01',['RRULE:FREQ=WEEKLY']),'2026-12-27'),[]);
});
test('unchanged custom RRULE path counts from origin: exclusion does not extend COUNT',()=>{
 const counted=event('2026-12-20',['RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3'],{excluded_occurrence_dates:['2026-12-22']});
 assert.equal(counted.repeat_rule,'custom_rrule');assert.deepEqual(dates(counted,'2026-12-21','2026-12-27'),['2026-12-24']);
 assert.deepEqual(dates(counted,'2026-12-27','2027-01-01'),[]);
});
