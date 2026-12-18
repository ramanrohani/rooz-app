import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importTestBundle} from './helpers/coverage.mjs';

const {operation,check,project,acknowledge,enqueue,snapshot,migrateVault,head,delay,retry,localCookie,offlineKey,needsDevice,requestRecordId}=await importTestBundle(`
 export * from './lib/offline-operations';
 export * from './lib/offline-sync';
 export * from './lib/offline-key';
 export * from './lib/multiuser-data';
`);
function calendar(){
 return {me:'one',couple:'pair',members:[],personal_tasks:[],
  tasks:[{id:'shared',done:0,revision:3}],events:[{id:'event',title:'Original',owner_id:'one',shared:0,revision:5}]};
}
test('edit and delete use the observed version, never resurrect a missing event',async()=>{
 const data=calendar();
 const edit=await operation(data,{action:'save',event:{...data.events[0],title:'Offline'}});
 const state={calendar:data,queue:[edit],generation:0};
 assert.equal(project(state).calendar.events[0].title,'Offline');
 assert.equal(data.events[0].title,'Original');
 const remove=await operation(data,{action:'delete',id:'event',revision:6});
 enqueue(state,remove);
 assert.deepEqual(project(state).calendar.events,[]);
 data.events[0].revision++;
 data.events[0].title='Other device';
 assert.equal(check(data,edit),'conflict');
 assert.equal(project(state).calendar.events[0].title,'Other device');
 edit.conflict=true;
 assert.equal(head(state.queue),undefined);
 data.events=[];
 assert.equal(check(data,edit),'conflict');
 assert.equal(check(data,remove),'received');
 assert.deepEqual(project(state).calendar.events,[]);
});
test('legacy mixed vault becomes a personal-only view before replay; no shared change is silently retried',async()=>{
 const data=calendar();
 data.members=[{id:'one',name:'Own profile'},{id:'two',name:'Partner profile'}];
 data.events.push({id:'shared-event',owner_id:'one',title:'My shared event',shared:1},
  {id:'busy',owner_id:'two',title:'Busy',shared:0},{id:'other',owner_id:'two',title:'Partner event',shared:0});
 data.goal_sessions=[{id:'private-session',owner_id:'one',shared:0},{id:'shared-session',owner_id:'one',shared:1},{id:'partner-session',owner_id:'two',shared:0}];
 const task={id:'legacy-toggle',record:'shared',account:'one',space:'pair',body:{action:'task_toggle',id:'shared',done:true,revision:3},attempts:0,next:0};
 const edit=await operation(data,{action:'save',event:{...data.events[0],title:'Pending own edit'}});
 const state={calendar:data,queue:[task,{...edit,personal:undefined,space:'pair'}],generation:0,
  goals:{goals:[{id:'mine',owner_id:'one',space_id:'solo'},{id:'shared-goal',owner_id:'one',space_id:'pair'},{id:'partner-goal',owner_id:'two',space_id:'pair'}],
   sessions:[{goal_id:'mine'},{goal_id:'shared-goal'}],progress:[{goal_id:'mine'},{goal_id:'partner-goal'}],suggestions:[]}};
 migrateVault(state);
 assert.equal(state.privacyVersion,3);
 assert.equal(state.calendar.couple,null);
 assert.deepEqual(state.calendar.members.map(row=>row.id),['one']);
 assert.deepEqual(state.calendar.events.map(row=>row.id),['event']);
 assert.deepEqual(state.calendar.goal_sessions.map(row=>row.id),['private-session']);
 assert.deepEqual(state.calendar.tasks,[]);
 assert.deepEqual(state.goals.goals.map(row=>row.id),['mine']);
 assert.deepEqual(state.goals.sessions.map(row=>row.goal_id),['mine']);
 assert.deepEqual(state.goals.progress.map(row=>row.goal_id),['mine']);
 assert.equal(state.queue[0].reviewOnly,true);
 assert.deepEqual(state.queue[0].body,{action:'review_only'});
 assert.equal(state.queue[0].space,null);
 assert.doesNotMatch(JSON.stringify(state),/legacy-toggle|shared-event|Partner profile|partner-goal|shared-goal|partner-session|shared-session/);
 assert.equal(check(state.calendar,state.queue[0]),'conflict');
 assert.equal((await operation(data,task.body)),undefined);
 assert.equal(head(state.queue).id,edit.id);
 assert.equal(check({...state.calendar,couple:'new'},state.queue[1]),'send');
 assert.equal(check({...state.calendar,me:'two'},state.queue[1]),'conflict');
 assert.equal(project(state).calendar.events[0].title,'Pending own edit');
});
test('server and offline IDs match and acknowledgement preserves dependent edits',async()=>{
 const data=calendar();
 const state={calendar:data,queue:[],generation:0};
 const create=await operation(data,{action:'personal_save',title:'Draft'});
 assert.equal(create.record,await requestRecordId(data.me,'personal_tasks',create.id));
 enqueue(state,create);
 const id=create.record;
 enqueue(state,await operation(data,{action:'personal_toggle',id,revision:1,done:true}));
 enqueue(state,await operation(data,{action:'personal_save',id,revision:2,title:'Edit'}));
 acknowledge(state,create);
 assert.equal(state.queue.length,2);
 assert.equal(data.personal_tasks.length,1);
 const [task]=project(state).calendar.personal_tasks;
 assert.equal(task.title,'Edit');
 assert.equal(task.done,1);
 assert.equal(task.revision,3);
 const event=await operation(data,{action:'save',event:{title:'event'}});
 assert.equal(event.record,await requestRecordId(data.me,'events',event.id));
});
test('duplicate goal entries and retries are bounded',async()=>{
 const data=calendar();
 const state={calendar:data,queue:[],goals:{goals:[{id:'g',completed:0}],progress:[]}};
 const body={action:'progress',entry_id:'once',goal_id:'g',revision:2,amount:4};
 enqueue(state,await operation(data,body,undefined,true));
 enqueue(state,await operation(data,body,undefined,true));
 assert.equal(project(state).goals.goals[0].completed,4);
 assert.equal(state.queue.length,1);
 state.queue[0].attempts=6;
 assert.equal(delay(state.queue),undefined);
 retry(state);
 assert.equal(delay(state.queue),0);
 assert.equal(state.queue[0].id,'once');
});
test('privacy boundaries and device rotation',async()=>{
 const data=calendar();
 for(const action of ['disconnect','delete_account','invite','profile','mood','accept','comment_add','preferences','respond']){
  assert.equal(await operation(data,{action}),undefined);
 }
 for(const field of ['cycleGender','cycleEligible','partnerCycle','moods','password','token','email']){
  assert.equal(field in snapshot({...data,[field]:'private'}),false);
 }
 const device=localCookie(new Response(),true).headers.get('set-cookie');
 assert.equal(needsDevice(device),false);
 const logout=localCookie(new Response(null,{headers:{'Set-Cookie':'session=; Max-Age=0'}}));
 assert.match(logout.headers.get('set-cookie'),/__Host-rooz_local=;.*Max-Age=0/);
 const origin='https://example.test';
 const request=new Request(origin+'/api/offline-key',{method:'POST',headers:{Origin:origin,Cookie:device,'X-Rooz-Device':device.split('=')[1].split(';')[0]}});
 assert.equal((await offlineKey(request,{})).status,401);
 request.headers.set('Origin','https://other.test');
 assert.equal((await offlineKey(request,{})).status,403);
});
