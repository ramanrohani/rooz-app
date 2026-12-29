import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle(`
 export * from './lib/admin/routes';
 export {adminSessionHash} from './lib/admin/auth';
 export * from './lib/admin/analytics';
 export * from './lib/admin/dashboard';
 export * from './lib/admin/flags';
 export * from './lib/admin/health';
 export * from './lib/multiuser-auth';
`);
const origin='https://ops.example.test';
const now=Date.now();
const day=Math.floor(now/86400000);
const key='de'.repeat(32);

async function fixture(t){
 const {db,sql}=database();
 t.after(()=>sql.close());
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:origin,ADMIN_TOTP_KEY:key};
 const actors={};
 for(const role of ['super','support','read']){
  const id=crypto.randomUUID(),token=api.randomToken(),hash=await api.adminSessionHash(key,token);
  sql.prepare('INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES(?,?,?,?,?,?)')
   .run(id,role+'-fixture',role,'synthetic-verifier','synthetic-envelope',now);
  sql.prepare('INSERT INTO ops_sessions VALUES(?,?,?,?,?)').run(hash,id,now,now+3600000,now+1800000);
  actors[role]={id,hash,cookie:'__Host-rooz_admin='+token};
 }
 const users={};
 for(let index=0;index<60;index++){
  const id='id-'+String(index).padStart(2,'0');
  const token=api.randomToken();
  sql.prepare('INSERT INTO mu_users(id,name,email,password,verified) VALUES(?,?,?,?,1)')
   .run(id,'Example '+String(index).padStart(2,'0'),id+'@example.test','password-verifier-fixture');
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token),id,now+86400000);
  users[id]='__Host-rooz_staging='+token;
 }
 const request=(path,cookie,body,extra={})=>new Request(origin+path,{...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),
  headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,...extra}});
 const call=(path,role,body,extra)=>api.adminRequest(request('/api/admin/'+path,actors[role]?.cookie??role,body,extra),env);
 const analytics=(path,id,body,extra)=>api.analyticsRequest(request('/api/analytics/'+path,users[id],body,extra),env,'/api/analytics/'+path);
 return {db,env,sql,actors,users,call,analytics};
}

test('role matrix isolates administrative data and denies privilege escalation',async t=>{
 const {sql,call,actors,users}=await fixture(t);
 const reads={dashboard:['super','support','read'],users:['super','support','read'],health:['super','support','read'],
  feedback:['super','support'],audit:['super'],flags:['super'],administrators:['super']};
 for(const [path,roles] of Object.entries(reads)){
  for(const actor of ['super','support','read'])assert.equal((await call(path,actor)).status,roles.includes(actor)?200:403,path+' '+actor);
  assert.equal((await call(path,users['id-00'])).status,401,path);
 }
 for(const actor of ['support','read']){
  assert.equal((await call('users/id-00/suspend_user',actor,{confirm:true,role:'super'})).status,403);
  assert.equal((await call('administrators/'+actors[actor].id+'/update',actor,{confirm:true,role:'super',enabled:true})).status,403);
  assert.equal((await call('flags',actor,{confirm:true,scope:'staging',name:'maintenance',enabled:true})).status,403);
 }
 const publicRow=(await (await call('users','read')).json()).items[0];
 const supportRow=(await (await call('users','support')).json()).items[0];
 assert.equal(publicRow.email,undefined);
 assert.equal(publicRow.verified,undefined);
 assert.match(supportRow.email,/@example\.test$/);
 assert.doesNotMatch(JSON.stringify(supportRow),/password-verifier|token|cycle|title|description/);
 assert.equal((await call('users?field=email&q=id-0','read')).status,403);
 assert.equal((await call('users/id-00/calendar','super')).status,404);
 assert.equal((await call('users?sort=DROP%20TABLE','super')).status,400);
 assert.ok(sql.prepare("SELECT count(*) n FROM ops_audit WHERE outcome='denied'").get().n>12);
});

test('sensitive operations require same origin, fresh MFA and confirmation, then revoke atomically',async t=>{
 const {db,env,call,sql,actors,users}=await fixture(t);
 assert.equal((await call('users/id-00/suspend_user','super',{confirm:true},{Origin:'https://other.example'})).status,401);
 assert.equal((await call('users/id-00/suspend_user','super',{})).status,400);
 sql.prepare('UPDATE ops_sessions SET authenticated_at=? WHERE hash=?').run(now-600000,actors.super.hash);
 assert.equal((await call('users/id-00/suspend_user','super',{confirm:true})).status,403);
 sql.prepare('UPDATE ops_sessions SET authenticated_at=? WHERE hash=?').run(now,actors.super.hash);
 assert.equal((await call('users/id-00/suspend_user','super',{confirm:true})).status,200);
 assert.equal(await api.currentUser(users['id-00'],env),null);
 assert.equal(sql.prepare("INSERT INTO mu_sessions VALUES('blocked','id-00',?)").run(now+1000).changes,0);
 assert.ok(await api.currentUser(users['id-01'],env));
 assert.equal((await call('users/id-00/restore_user','super',{confirm:true})).status,200);
 assert.equal(sql.prepare("INSERT INTO mu_sessions VALUES('restored','id-00',?)").run(now+1000).changes,1);
 assert.equal((await call('users/id-00/revoke_user_sessions','super',{confirm:true})).status,200);
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_sessions WHERE user_id='id-00'").get().n,0);
 const actions=sql.prepare("SELECT action FROM ops_audit WHERE target_id='id-00' AND outcome='ok' ORDER BY event_id").all();
 assert.deepEqual(actions.map(row=>row.action),['suspend_user','restore_user','revoke_user_sessions']);
 assert.equal((await call('administrators/'+actors.support.id+'/update','super',{confirm:true,role:'read',enabled:true})).status,200);
 assert.equal((await call('session','support')).status,401);
 assert.equal((await call('flags','super',{confirm:true,scope:'global',name:'analytics',enabled:false})).status,200);
 assert.equal(await api.featureEnabled(env,'analytics'),false);
 assert.equal((await call('flags','super',{confirm:true,scope:'staging',name:'analytics',enabled:true})).status,200);
 assert.equal(await api.featureEnabled(env,'analytics'),true);
 assert.equal(await api.featureEnabled(env,'maintenance'),false);
 assert.equal((await call('flags','super',{confirm:true,scope:'staging',name:'analytics',enabled:null})).status,200);
 assert.equal(await api.featureEnabled({...env,DB:db},'analytics'),false);
 sql.prepare('UPDATE ops_sessions SET idle_until=? WHERE hash=?').run(now-1,actors.read.hash);
 assert.equal((await call('session','read')).status,401);
});

test('analytics respect consent and GPC, deduplicate events and generate aggregate snapshots',async t=>{
 const {analytics,db,sql,call}=await fixture(t);
 assert.equal((await analytics('activity','id-00',{feature:'calendar',title:'private'})).status,204);
 assert.equal(sql.prepare('SELECT count(*) n FROM ops_activity').get().n,0);
 assert.equal((await analytics('preferences','id-00',{enabled:true})).status,200);
 assert.equal((await analytics('activity','id-00',{feature:'calendar'},{'Sec-GPC':'1'})).status,204);
 assert.equal(sql.prepare('SELECT count(*) n FROM ops_activity').get().n,0);
 assert.equal((await analytics('activity','id-00',{feature:'private text'})).status,400);
 for(const feature of ['visit','calendar','calendar','themes']){
  assert.equal((await analytics('activity','id-00',{feature})).status,204);
 }
 const activity=sql.prepare('SELECT features,day FROM ops_activity').all();
 assert.equal(activity.length,1);
 assert.deepEqual({...activity[0]},{features:33,day});
 await api.refreshPopulation(db);
 await api.refreshAnalytics(db);
 const {population,analytics:totals}=await (await call('dashboard?range=today','read')).json();
 assert.equal(population.total,60);
 assert.equal(totals.active.daily,1);
 assert.equal(totals.adoption.calendar,1);
 assert.equal(totals.active.weekly,null);
 assert.equal((await analytics('preferences','id-00',{enabled:false})).status,200);
 assert.equal(sql.prepare('SELECT count(*) n FROM ops_activity').get().n,0);
 assert.equal(sql.prepare("SELECT last_active_at FROM ops_user_state WHERE user_id='id-00'").get().last_active_at,null);
});

test('user pagination is bounded and date-range queries use indexes',async t=>{
 const {sql,call}=await fixture(t);
 const first=await (await call('users?sort=id','read')).json();
 const second=await (await call('users?sort=id&cursor='+first.next,'read')).json();
 const third=await (await call('users?sort=id&cursor='+second.next,'read')).json();
 assert.deepEqual([first.items.length,second.items.length,third.items.length],[25,25,10]);
 assert.equal(new Set([...first.items,...second.items,...third.items].map(row=>row.id)).size,60);
 assert.equal(third.next,null);
 assert.equal((await call('dashboard?range=custom&from=2020-01-01&to=2021-01-01','read')).status,400);
 for(const table of ['ops_registrations','ops_analytics_daily','ops_health_daily','ops_activity']){
  const plan=sql.prepare('EXPLAIN QUERY PLAN SELECT COUNT(*) FROM '+table+' WHERE day BETWEEN ? AND ?').all(day-30,day);
  assert.match(plan.map(row=>row.detail).join(' '),/SEARCH/);
 }
});

test('0013–0016 preserve legacy users and sessions, and historical audit rows alone expire',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  const files=readdirSync('staging-migrations').filter(file=>file.endsWith('.sql')).sort();
  for(const file of files.filter(file=>file<'0013'))sql.exec(readFileSync('staging-migrations/'+file,'utf8'));
  sql.exec("INSERT INTO mu_users(id,name,email,password) VALUES('legacy','Legacy','legacy@example.test','verifier'); INSERT INTO mu_sessions VALUES('session','legacy',12345)");
  for(const file of files.filter(file=>file>'0012_feedback_system.sql'))sql.exec(readFileSync('staging-migrations/'+file,'utf8'));
  assert.equal(sql.prepare('SELECT registered_at FROM ops_user_state').get().registered_at,null);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM mu_sessions').get().n,1);
  assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length,0);
  sql.prepare("INSERT INTO ops_audit(action,happened_at,outcome) VALUES('old',?,'ok'),('recent',?,'ok')").run(now-366*86400000,now);
  sql.exec("DELETE FROM ops_audit WHERE action='old'");
  assert.throws(()=>sql.exec("DELETE FROM ops_audit WHERE action='recent'"),/audit retention/);
 }finally{sql.close();}
});

test('admin list reads record one minimal event per visible page and no search or result content',async t=>{
 const {sql,call,actors}=await fixture(t);
 sql.prepare(`INSERT INTO mu_feedback_reports
  (id,reference,idempotency_key,user_id,category,title,description,created_at,updated_at,expires_at)
  VALUES (?,?,?,'id-00','other','Synthetic subject','Sample description',?,?,?)`)
  .run(crypto.randomUUID(),'REF-SYNTHETIC',crypto.randomUUID(),now,now,now+86400000);
 const page=await (await call('users','support')).json();
 assert.equal(page.items.length,25);
 assert.equal((await (await call('users?cursor='+page.next,'support')).json()).items.length,25);
 assert.equal((await (await call('users?field=email&q=id-00%40example.test','super')).json()).items.length,1);
 assert.equal((await (await call('users?q=nobody','read')).json()).items.length,0);
 assert.equal((await (await call('feedback?q=Synthetic','support')).json()).items.length,1);
 const events=sql.prepare('SELECT actor_id,action,target_id,outcome,happened_at FROM ops_audit ORDER BY event_id').all();
 assert.deepEqual(events.map(e=>[e.actor_id,e.action,e.target_id,e.outcome]),[
  [actors.support.id,'user_identity_list','results:25','ok'],
  [actors.support.id,'user_identity_list','results:25','ok'],
  [actors.super.id,'user_identity_list','results:1','ok'],
  [actors.read.id,'user_directory_list','results:0','ok'],
  [actors.support.id,'feedback_list','results:1','ok'],
 ]);
 assert.ok(events.every(e=>e.happened_at>=now&&e.happened_at<=Date.now()));
});

test('a skipped or failed audit insert withholds admin list data',async t=>{
 const {sql,call}=await fixture(t);
 for(const failure of ['IGNORE',"ABORT,'test storage unavailable'"]){
  sql.exec('CREATE TRIGGER synthetic_log_failure BEFORE INSERT ON ops_audit BEGIN SELECT RAISE('+failure+'); END;');
  for(const path of ['users','feedback']){
   const response=await call(path,'support');
   assert.equal(response.status,503);
   assert.deepEqual(await response.json(),{code:'admin_unavailable'});
  }
  sql.exec('DROP TRIGGER synthetic_log_failure');
 }
});

test('operations retention runs without console credentials and respects scope and maintenance',async t=>{
 const {sql,env}=await fixture(t);
 const pausedConsole={...env,ADMIN_TOTP_KEY:undefined};
 const tick=Math.floor(now/300000)*300000;
 const old=now-366*86400000;
 sql.prepare("INSERT INTO ops_audit(action,happened_at,outcome) VALUES('old',?,'ok'),('recent',?,'ok')").run(old,now);
 sql.prepare("INSERT INTO ops_activity VALUES(?,'id-00',1),(?,'id-00',1)").run(day-120,day);
 sql.prepare("INSERT INTO ops_health_daily VALUES(?,'test',1,0),(?,'test',1,0)").run(day-90,day);
 const audits=()=>sql.prepare('SELECT action FROM ops_audit ORDER BY event_id').all().map(row=>row.action);
 await api.runOperationsRetention({...pausedConsole,APP_ENV:'production'},tick);
 await api.runOperationsRetention({...pausedConsole,AUTH_MODE:'legacy'},tick);
 await api.runOperationsRetention({...pausedConsole,MAINTENANCE_MODE:'true'},tick);
 await api.runOperationsRetention(pausedConsole,tick+60000);
 assert.deepEqual(audits(),['old','recent']);
 sql.prepare("INSERT INTO ops_flags VALUES('maintenance','global',1,?)").run(now);
 await api.runOperationsRetention(pausedConsole,tick);
 assert.deepEqual(audits(),['old','recent']);
 sql.prepare("INSERT INTO ops_flags VALUES('maintenance','staging',0,?)").run(now);
 await api.runOperationsRetention(pausedConsole,tick);
 assert.deepEqual(audits(),['recent']);
 for(const table of ['ops_activity','ops_health_daily']){
  assert.deepEqual(sql.prepare('SELECT day FROM '+table).all().map(row=>row.day),[day]);
 }
 sql.prepare("INSERT INTO ops_audit(action,happened_at,outcome) VALUES('old',?,'ok')").run(old);
 await api.runOperationsRetention(env,tick);
 assert.deepEqual(audits(),['recent']);
});

test('retention skips legacy schemas and fails closed on partial migrations',async()=>{
 const tick=Math.floor(now/300000)*300000;
 const envFor=n=>({APP_ENV:'staging',AUTH_MODE:'multiuser',DB:{
  prepare:()=>({first:async()=>({n})}),
  batch:()=>assert.fail('unexpected writes before schema is ready'),
 }});
 await api.runOperationsRetention(envFor(0),tick);
 await assert.rejects(api.runOperationsRetention(envFor(3),tick),/Incomplete operations schema/);
});
