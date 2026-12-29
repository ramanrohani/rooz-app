// Synthetic API regression; no network, external identity or persistent data.
import assert from 'node:assert/strict';
import test from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const {goalsRequest, digest, sessionCookie}=await importTestBundle(
  "export {goalsRequest} from './lib/multiuser-goals'; export {digest,sessionCookie} from './lib/multiuser-auth';"
);
// A UTC evening is already the following calendar day in Tehran.
const nativeDate=Date, fixed=Date.parse('2026-12-26T23:40:00.000Z');
globalThis.Date=class extends nativeDate {
  constructor(...args){super(...(args.length?args:[fixed]));}
  static now(){return fixed;}
};
const {sql,db}=database();
sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple')");
for(const id of ['a','b']){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.invalid',id,'unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo'),(?,'pair','couple')").run(id,id,id);
}
const token='a'.repeat(64);
sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),'a',Date.now()+60000);
const url='https://test.example/api/goals';
const env={DB:db,AUTH_MODE:'multiuser',APP_ENV:'staging',GOOGLE_INTEGRATION_MODE:'omitted'};
async function query(action){
  const req=new Request(url,{
    headers:{Cookie:sessionCookie+'='+token,Origin:new URL(url).origin},
    ...(action?{method:'POST',body:JSON.stringify(action)}:{})
  });
  const res=await goalsRequest(req,env);
  return {status:res.status,body:await res.json()};
}
function add(id,space,deadline,mode){
  sql.prepare(`INSERT INTO mu_goals
    (id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at)
    VALUES(?,'a',?,'Synthetic',30,'2026-12-20',?,'weekly',30,?,0,0)`).run(id,space,deadline,mode);
}
const addEvent=sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)");
function event(id,fields={},updated=0,owner='a',space='a'){addEvent.run(String(id),space,owner,JSON.stringify({id:String(id),title:'Synthetic',date:'2026-12-27',start:'09:00',end:'10:00',repeat_rule:'none',visibility:'private',shared:0,...fields}),updated);}
const refresh=()=>query({action:'refresh_schedule'});
const clear=()=>sql.exec("DELETE FROM mu_records;DELETE FROM mu_goal_sessions;DELETE FROM mu_goals");
const scheduled=()=>sql.prepare("SELECT start,end FROM mu_goal_sessions WHERE status='scheduled' ORDER BY start").all().map(x=>[x.start,x.end]);
const simple=()=>add('current','a','2026-12-27','automatic');
test('goal availability snapshot handles old history, real overlapping records, privacy and limits',async t=>{
 await t.test('one ordinary blocker without history: shift after 10:00 and preserve break',async()=>{clear();simple();event('today');assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['10:15','10:45']]);});
 await t.test('5000 unrelated past records cannot hide a blocker on the Tehran calendar day',async()=>{clear();simple();sql.exec('BEGIN');for(let i=0;i<5000;i++)event('old'+i,{date:'2025-01-01'},i);event('today',{},10000);sql.exec('COMMIT');assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['10:15','10:45']]);});
 await t.test('ongoing timed multiday and earlier recurring series still block',async()=>{for(const fields of [{date:'2026-12-26',end_date:'2026-12-27',end_time_final:'10:00'},{date:'2026-12-20',repeat_rule:'daily'},{date:'2026-12-20',repeat_rule:'custom_rrule',rrule_raw:['RRULE:FREQ=DAILY']}]){clear();simple();event('carried',fields);assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['10:15','10:45']]);}});
 await t.test('private partner busy records stay private and shared blockers still count',async()=>{clear();add('shared','pair','2026-12-27','automatic');event('restricted',{visibility:'private'},1,'b','b');assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['09:00','09:30']]);clear();add('shared','pair','2026-12-27','automatic');event('shared',{visibility:'details',shared:1},1,'b','pair');assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['10:15','10:45']]);});
 await t.test('5001 genuinely relevant rows fail explicitly without status updates or partial plans',async()=>{clear();simple();sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES('before','current','2026-12-26','09:00','09:30','scheduled','manual','a',0)").run();sql.exec('BEGIN');for(let i=0;i<5001;i++)event('present'+i,{},i);sql.exec('COMMIT');for(const get of [()=>query(),refresh]){const response=await get();assert.equal(response.status,503);assert.equal(response.body.code,'availability_incomplete');}assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='before'").get().status,'scheduled');assert.equal(sql.prepare('SELECT count(*) n FROM mu_goal_sessions').get().n,1);sql.exec("DELETE FROM mu_records WHERE id='present0'");assert.equal((await refresh()).status,200,'exactly 5000 relevant records are complete');assert.deepEqual(scheduled(),[['10:15','10:45']]);});
 sql.close();
 globalThis.Date=nativeDate;
});
