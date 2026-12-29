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
test('dashboard conflict detection beyond bounded automatic planning horizon',async t=>{
 const far='2028-07-01',deadline='2029-01-01';
 const requested={action:'session',goal_id:'manual',date:far,start:'09:15',end:'09:45'};
 const futureSession=(id,date=far,goal='manual',source='manual')=>sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES(?,?,?,?,?,'scheduled',?,'a',0)").run(id,goal,date,'09:15','09:45',source);
 await t.test('automatic does not plan any sessions past today+366',async()=>{
  clear();add('automatic','a',deadline,'automatic');
  sql.prepare("UPDATE mu_goals SET target=1000000 WHERE id='automatic'").run();
  const r=await refresh();assert.equal(r.status,200);
  assert.deepEqual(sql.prepare("SELECT MAX(date) latest,COUNT(*) n FROM mu_goal_sessions").get().latest,'2027-12-28');
  assert.ok(sql.prepare("SELECT COUNT(*) n FROM mu_goal_sessions").get().n>0);
 });
 await t.test('manual accepts use one date, preserving finite and counted long recurring conflict checks',async()=>{
  for(const fields of [{date:'2026-12-20',repeat_rule:'daily',repeat_until:'2030-01-01'},{date:'2020-01-01',repeat_rule:'custom_rrule',rrule_raw:['RRULE:FREQ=DAILY;COUNT=10000']},{date:'2027-01-01',end_date:'2028-07-01',end_time_final:'10:00'}]){
   clear();add('manual','a',deadline,'manual');event('blocker',fields);
   assert.equal((await query(requested)).status,409);
  }
 });
 await t.test('existing far manual session shows real conflict for long recurrence and spanning multi-day events',async()=>{
  for(const fields of [{date:'2026-12-20',repeat_rule:'daily',repeat_until:'2030-01-01'},{date:'2027-01-01',end_date:far,end_time_final:'10:00'}]){
   clear();add('manual','a',deadline,'manual');futureSession('future');event('blocker',fields);
   const r=await query();assert.equal(r.status,200);assert.deepEqual(r.body.conflicts.map(c=>[c.session_id,c.date]),[['future',far]]);
   assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='future'").get().status,'scheduled');
  }
 });
 await t.test('unrelated one-off records between disjoint windows do not hide a far session conflict',async()=>{
  clear();add('manual','a',deadline,'manual');futureSession('future');
  sql.exec('BEGIN');for(let i=0;i<5000;i++)event('between'+i,{date:'2028-01-15'},i);
  event('blocker',{date:far},10000);sql.exec('COMMIT');
  const r=await query();assert.equal(r.status,200);assert.deepEqual(r.body.conflicts.map(c=>c.session_id),['future']);
 });
 await t.test('private unsupported past mapping is generic 503; no invalid far session accepted',async()=>{
  clear();add('manual','a',deadline,'manual');
  event('uncertain',{date:'2020-01-01',recurrence_unsupported:true,title:'private synthetic title'});
  for(const action of [requested,{action:'refresh_schedule'}]){
   const r=await query(action);assert.equal(r.status,503);assert.equal(r.body.code,'availability_incomplete');
   assert.ok(!JSON.stringify(r.body).includes('private synthetic title'));
  }
  assert.deepEqual(scheduled(),[]);
 });
 await t.test('too many isolated far windows are explicitly unavailable before modifying any session',async()=>{
  clear();add('manual','a','2050-01-01','manual');futureSession('old','2026-12-26');
  for(let i=0;i<9;i++)futureSession('far-'+i,(2029+2*i)+'-01-01');
  const r=await refresh();assert.equal(r.status,503);assert.equal(r.body.code,'availability_incomplete');
  assert.equal(sql.prepare("SELECT status FROM mu_goal_sessions WHERE id='old'").get().status,'scheduled');
  assert.equal(sql.prepare("SELECT count(*) n FROM mu_goal_sessions").get().n,10);
 });
 sql.close();globalThis.Date=nativeDate;
});
