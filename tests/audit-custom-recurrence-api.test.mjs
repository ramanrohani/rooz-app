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
test('active imported COUNT blocks planning and complete availability gates every write',async t=>{
 const day='2026-12-27';
 const incomplete=()=>event('uncertain',{date:'1700-01-01',repeat_rule:'custom_rrule',rrule_raw:['RRULE:FREQ=DAILY;COUNT=10000;BYMONTH=2']});
 await t.test('late counted daily recurrence blocks automatic and manual time',async()=>{
  clear();simple();event('recurring',{date:'2020-01-01',repeat_rule:'custom_rrule',rrule_raw:['RRULE:FREQ=DAILY;COUNT=10000']});
  let response=await query({action:'session',goal_id:'current',date:day,start:'09:00',end:'09:30',source:'manual'});
  assert.equal(response.status,409);
  response=await refresh();assert.equal(response.status,200);assert.deepEqual(scheduled(),[['10:15','10:45']]);
 });
 await t.test('historical prefix over budget refuses both dashboard and all scheduling mutations',async()=>{
  clear();simple();incomplete();
  sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES('old','current','2026-12-26','09:00','09:30','scheduled','manual','a',0),('moving','current','2026-12-27','12:00','12:30','scheduled','manual','a',0)").run();
  for(const a of [undefined,{action:'refresh_schedule'},{action:'session',goal_id:'current',date:day,start:'11:00',end:'11:30',source:'manual'},{action:'reschedule',goal_id:'current',session_id:'moving',revision:1,date:day,start:'11:00',end:'11:30'}]){
   const r=await query(a);assert.equal(r.status,503);assert.equal(r.body.code,'availability_incomplete');
   assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='old'").get().status,'scheduled');
   assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='moving'").get().status,'scheduled');assert.equal(sql.prepare("SELECT count(*) n FROM mu_goal_sessions").get().n,2);
  }
 });
 await t.test('a hidden partner rule does not erase personal availability; opt-in busy shared uncertainty is generic',async()=>{
  clear();simple();event('hidden',{date:'2020-01-01',visibility:'busy',recurrence_unsupported:true,title:'Private fixture'},0,'b','b');
  let r=await query();assert.equal(r.status,200);
  add('shared','pair',day,'automatic');
  r=await refresh();assert.equal(r.status,503);assert.equal(r.body.code,'availability_incomplete');
  assert.ok(!JSON.stringify(r.body).includes('Private fixture'));
  clear();add('shared','pair',day,'automatic');event('hidden',{date:'2020-01-01',visibility:'private',recurrence_unsupported:true},0,'b','b');
  assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['09:00','09:30']]);
 });
 await t.test('transparent unsupported rules do not block harmless time',async()=>{
  clear();simple();event('transparent',{date:'2020-01-01',recurrence_unsupported:true,transparency:'transparent'});assert.equal((await refresh()).status,200);assert.deepEqual(scheduled(),[['09:00','09:30']]);
 });
 sql.close();globalThis.Date=nativeDate;
});
