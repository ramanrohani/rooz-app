import test from 'node:test';
import assert from 'node:assert/strict';
import {importTestBundle} from './helpers/coverage.mjs';
const {suggestedSlotSnapshot,suggestedSlots,expandEvents,add,key,today}=await importTestBundle("export * from './lib/features';export {add,key,today} from './lib/calendar'");
const members=[{id:'a',available_start:'09:00',available_end:'18:00'},{id:'b',available_start:'10:00',available_end:'17:00'}];
const start=key(add(today(),-7));
const row={id:'unknown',date:start,owner_id:'a',title:'Uncertain',start:'09:00',end:'10:00',repeat_rule:'none',invitation_status:'none',recurrence_unsupported:true};
test('planner distinguishes proven empty, common slots, and inability to verify busy periods',()=>{
  const healthy=suggestedSlotSnapshot(members,[],30,true);
  assert.equal(healthy.complete,true);assert.ok(healthy.slots.length>0);
  const noOverlap=suggestedSlotSnapshot([members[0],{id:'b',available_start:'18:30',available_end:'19:00'}],[],30,true);
  assert.deepEqual(noOverlap,{complete:true,slots:[]});
  const unknown=suggestedSlotSnapshot(members,[row],30,true);
  assert.deepEqual(unknown,{complete:false,slots:[]});
  assert.deepEqual(suggestedSlots(members,[row],30,true),[]);
  assert.deepEqual(suggestedSlots(members,[],30,true),healthy.slots);
});
test('partial expansion retains known events and excludes future or nonblocking uncertainty for the selected day',()=>{
 const day=key(today()), known={...row,id:'known',date:day,title:'Known program',recurrence_unsupported:false};
 const mixed=expandEvents([known,row],day,day);
 assert.equal(mixed.incompleteRecurrence,true);assert.deepEqual(mixed.map(x=>x.id),['known']);
 const next=key(add(today(),1));
 assert.equal(expandEvents([known,{...row,date:next}],day,next).incompleteRecurrence,true);
 for(const ignored of [{...row,date:next},{...row,invitation_status:'declined'},{...row,transparency:'transparent'}]){
  const exact=expandEvents([known,ignored],day,day);
  assert.notEqual(exact.incompleteRecurrence,true);assert.deepEqual(exact.map(x=>x.id),['known']);
 }
});
