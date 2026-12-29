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
const refresh=()=>query({action:'refresh_schedule'});
const clear=()=>sql.exec("DELETE FROM mu_records;DELETE FROM mu_goal_sessions;DELETE FROM mu_goals");
const scheduled=()=>sql.prepare("SELECT start,end FROM mu_goal_sessions WHERE status='scheduled' ORDER BY start").all().map(x=>[x.start,x.end]);
test('expired deadline and personal/shared planning are coherent across suggestions and persisted sessions',async t=>{
 const day='2026-12-27';
 await t.test('expired incomplete suggested goal returns no impossible-to-accept visible slot',async()=>{
  clear();add('expired','a','2026-12-26','suggested');const r=await query();assert.equal(r.status,200);
  assert.deepEqual(r.body.suggestions,[]);assert.deepEqual(r.body.impossible,['expired']);assert.equal(scheduled().length,0);
 });
 await t.test('expired automatic goal is never written on refresh but active inclusive deadline still works',async()=>{
  clear();add('expired','a','2026-12-26','automatic');let r=await refresh();assert.equal(r.status,200);assert.deepEqual(r.body.impossible,['expired']);assert.deepEqual(scheduled(),[]);
  add('last-day','a',day,'automatic');r=await refresh();assert.equal(r.status,200);assert.deepEqual(scheduled(),[['09:00','09:30']]);
  assert.equal(sql.prepare("SELECT goal_id FROM mu_goal_sessions").get().goal_id,'last-day');
  const reject=await query({action:'session',goal_id:'expired',date:day,start:'11:00',end:'11:30'});assert.equal(reject.status,400);
 });
 await t.test('one coherent suggestion set never double-books a shared and personal goal',async()=>{
  clear();add('personal','a',day,'suggested');add('shared','pair',day,'suggested');const r=await query();assert.equal(r.status,200);
  assert.deepEqual(r.body.suggestions.map(({goal_id,start,end})=>[goal_id,start,end]),[['personal','09:00','09:30'],['shared','09:45','10:15']]);
  assert.equal(scheduled().length,0);
  for(const item of r.body.suggestions){const res=await query({action:'session',goal_id:item.goal_id,date:day,start:item.start,end:item.end,source:'suggested'});assert.equal(res.status,200);}
  assert.deepEqual(scheduled(),[['09:00','09:30'],['09:45','10:15']]);
 });
 await t.test('refresh reserves personal suggestion around shared automatic without prematurely persisting suggestion',async()=>{
  clear();add('personal','a',day,'suggested');add('shared','pair',day,'automatic');const r=await refresh();assert.equal(r.status,200);
  assert.deepEqual(r.body.suggestions.map(({goal_id,start,end})=>[goal_id,start,end]),[['personal','09:00','09:30']]);
  assert.deepEqual(scheduled(),[['09:45','10:15']]);assert.equal(sql.prepare("SELECT goal_id FROM mu_goal_sessions").get().goal_id,'shared');
  const accept=await query({action:'session',goal_id:'personal',date:day,start:'09:00',end:'09:30',source:'suggested'});assert.equal(accept.status,200);
 });
 await t.test('partner private scheduled sessions block shared planning but not personal and no private payload leaves account',async()=>{
  clear();add('personal','a',day,'suggested');add('shared','pair',day,'suggested');
  sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,mode,created_at,updated_at) VALUES('private-peer','b','b','Sensitive synthetic title',30,'2026-12-20','2026-12-27','weekly',30,'manual',0,0)").run();
  sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) VALUES('private-slot','private-peer','2026-12-27','09:45','10:15','scheduled','manual','b',0)").run();
  const r=await query();assert.equal(r.status,200);assert.deepEqual(r.body.suggestions.map(({goal_id,start,end})=>[goal_id,start,end]),[['personal','09:00','09:30'],['shared','10:30','11:00']]);
  const packed=JSON.stringify(r.body);assert.ok(!packed.includes('private-peer')&&!packed.includes('private-slot')&&!packed.includes('Sensitive synthetic title'));
 });
 sql.close();globalThis.Date=nativeDate;
});
