import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {notificationsRequest,runNoticeSchedule,digest,defaultPreferences,quietAt,telegramNoticePolicy}=await importTestBundle("export * from './lib/notifications';export * from './lib/notice-schedule';export {digest} from './lib/multiuser-auth'");
test('staging reminder projection and inbox isolate users, reject stale writes and deduplicate repeated jobs',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const env={DB:db,APP_ORIGIN:'https://synthetic.invalid',NOTIFICATIONS_ENABLED:'true'};
 const token='f'.repeat(64),now=Date.now();
 for(const id of ['a','b']){
 sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)").run(id,id+'@synthetic.invalid',id);
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
 sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
 }
 sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),'a',now+60000);
 const req=(body,account='a',origin=env.APP_ORIGIN)=>new Request(env.APP_ORIGIN+'/api/notifications',{method:body?'POST':'GET',headers:{Cookie:'__Host-rooz_staging='+token,Origin:origin,'X-Rooz-Account':account},body:body&&JSON.stringify(body)});
 const read=async()=>await (await notificationsRequest(req(),env)).json();
 const legacy={...defaultPreferences,inApp:false,push:false,telegram:false,categories:['tasks'],quietStart:'23:00',quietEnd:'06:00'};
 const inboxEnv={DB:db,APP_ORIGIN:env.APP_ORIGIN};
 assert.equal((await (await notificationsRequest(req(),inboxEnv)).json()).preferences.inApp,true);
 sql.prepare("INSERT INTO mu_notice_preferences(user_id,settings) VALUES('a',?)").run(JSON.stringify(legacy));
 const body={title:'private',remind_at:new Date(now).toISOString(),reminder_count:1,done:false};
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('task','a','a','personal_tasks',?,?)").run(JSON.stringify(body),now);
 await runNoticeSchedule(env,now);
 await runNoticeSchedule(env,now);
 const item=(await read()).history[0];assert.equal((await read()).unread,1);
 assert.ok(!JSON.stringify(item).includes('private'));
 const inbox=await (await notificationsRequest(req(),inboxEnv)).json();
 assert.equal(inbox.unread,1);
 assert.deepEqual(inbox.preferences,{...legacy,inApp:true});
 assert.equal((await notificationsRequest(req({action:'preferences',preferences:legacy}),inboxEnv)).status,200);
 assert.deepEqual(JSON.parse(sql.prepare("SELECT settings FROM mu_notice_preferences WHERE user_id='a'").get().settings),{...legacy,inApp:true});
 assert.equal((await notificationsRequest(req({action:'clear'},'b'),env)).status,409);
 assert.equal((await notificationsRequest(req({action:'clear'},'a','https://other.invalid'),env)).status,403);
 await notificationsRequest(req({action:'read',id:item.id}),env);
 assert.equal((await read()).unread,0);
 await notificationsRequest(req({action:'clear'}),env);
 assert.equal((await read()).history.length,0);
 sql.prepare("UPDATE mu_records SET body=?,revision=revision+1 WHERE id='task'").run(JSON.stringify({...body,done:true}));
 await runNoticeSchedule(env,now+60000);
 assert.equal((await read()).unread,0);
 sql.prepare("DELETE FROM mu_records WHERE id='task'").run();
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_notice_schedule').get().n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_notices').get().n,0);
 assert.equal(quietAt({...defaultPreferences,timezone:'America/New_York',quietStart:'22:00',quietEnd:'07:00'},Date.parse('2026-03-08T07:01Z')),true);
});

test('multiple reminders cover minute offsets, at-time and absolute instants without expanding excluded dates',async()=>{
 const {eventReminderTimes,parseEventReminders}=await importTestBundle("export * from './lib/event-reminders'");
 const date='2026-03-21',at=Date.parse(date+'T09:00:00+03:30');
 const event={date,start:'09:00',repeat_rule:'daily',repeat_until:'2026-03-22',
  excluded_occurrence_dates:['2026-03-22'],reminders:{offsets:[0,5,10],custom:new Date(at-60000).toISOString()}};
 assert.deepEqual(eventReminderTimes(event,at-3600000,at+86400000).map(r=>r.at).sort(),[at-600000,at-300000,at-60000,at]);
 assert.equal(parseEventReminders({offsets:[Infinity],custom:''}),null);
 assert.deepEqual(parseEventReminders({offsets:[5,0,5],custom:''}),{offsets:[0,5],custom:''});
});

test('goal and assigned task reminders respect source ownership and cancel on rescheduling',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const now=Date.parse('2026-03-21T05:30Z');
 for(const id of ['one','two']){
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)").run(id,id+'@synthetic.invalid',id);
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('space','couple');INSERT INTO mu_members VALUES('one','space','couple'),('two','space','couple')");
 const goal=sql.prepare("INSERT INTO mu_goals(id,owner_id,space_id,title,target,start_date,deadline,period,session_minutes,reminders,created_at,updated_at) VALUES('g','one','space','Goal',10,'2026-03-21','2026-03-23','custom',30,1,?,?)");
 goal.run(now,now);
 sql.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,created_by,created_at) VALUES('s','g','2026-03-21','09:15','09:45','one',?)").run(now);
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('task','space','one','tasks',?,?)").run(JSON.stringify({due:'2026-03-21',done:0,assignee:'two'}),now);
 await runNoticeSchedule({DB:db,NOTIFICATIONS_ENABLED:'true'},now);
 const owners=sql.prepare('SELECT category,user_id FROM mu_notices ORDER BY category,user_id').all();
 assert.deepEqual(owners.map(r=>[r.category,r.user_id]),[['goals','one'],['goals','two'],['tasks','two']]);
 sql.exec("UPDATE mu_goal_sessions SET start='10:00' WHERE id='s'");
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_notices WHERE category='goals'").get().n,0);
});

test('fresh partner invitations stop appearing after disconnect and opt-in digests deduplicate',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const {insertPersonalDigests}=await importTestBundle("export * from './lib/notice-digests'");
 const now=Date.parse('2026-03-21T08:30Z');
 for(const id of ['one','two']){
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',1)").run(id,id+'@synthetic.invalid',id);
 }
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('space','couple');INSERT INTO mu_members VALUES('one','space','couple'),('two','space','couple')");
 const event={title:'private',start:'15:00',date:'2026-03-21',shared:1,invitation_status:'pending'};
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('invite','space','one','events',?,?)").run(JSON.stringify(event),now);
 const env={DB:db,NOTIFICATIONS_ENABLED:'true',APP_ORIGIN:'https://synthetic.invalid'};
 await runNoticeSchedule(env,now);
 assert.deepEqual(sql.prepare("SELECT user_id FROM mu_notices WHERE category='couple'").all().map(row=>row.user_id),['two']);
 sql.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires) VALUES('z','two','tasks',?,?)").run(now,now+60000);
 sql.prepare('INSERT INTO mu_notice_preferences(user_id,settings) VALUES(?,?)').run('two',JSON.stringify({...defaultPreferences,timezone:'UTC',categories:['summaries']}));
 await insertPersonalDigests(env,now);
 await insertPersonalDigests(env,now+60000);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mu_notices WHERE category='summaries'").get().n,1);
 t.mock.method(Date,'now',()=>now);
 const token='2'.repeat(64);
 sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(token),'two',Date.now()+60000);
 const req=new Request(env.APP_ORIGIN+'/api/notifications',{headers:{Cookie:'__Host-rooz_staging='+token,'X-Rooz-Account':'two'}});
 assert.ok((await (await notificationsRequest(req,env)).json()).history.some(n=>n.category==='couple'));
 sql.exec("DELETE FROM mu_members WHERE user_id='two'");
 const response=await notificationsRequest(req,env);
 assert.ok(!(await response.json()).history.some(n=>n.category==='couple'||n.category==='cycle'));
});

test('Telegram eligibility and sensitive-preview defaults do not depend on unified notifications being enabled',async t=>{
 const {db,sql}=database();t.after(()=>sql.close());
 const env={DB:db};
 const now=Date.parse('2026-04-30T10:00:00Z');
 const insert=sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'fixture',?)");
 for(const [id,verified] of [['eligible',1],['paused',1],['pending',0],['requesting-deletion',1]])insert.run(id,id+'@synthetic.invalid',id,verified);
 sql.exec("UPDATE ops_user_state SET suspended=1 WHERE user_id='paused'");
 sql.prepare("INSERT INTO mu_account_deletions(user_id,state,receipt_hash,deleted_at) VALUES('requesting-deletion','pending','synthetic-receipt',?)").run(now);
 for(const enabled of ['false','true']){
  env.NOTIFICATIONS_ENABLED=enabled;
  assert.deepEqual(await telegramNoticePolicy(env,'eligible','cycle',now),{allow:true,preview:false});
  for(const user of ['paused','pending','requesting-deletion','unknown']){
   assert.deepEqual(await telegramNoticePolicy(env,user,'cycle',now),{allow:false,preview:false});
  }
  assert.deepEqual(await telegramNoticePolicy({...env,DELETION_ACCESS_GUARD:async()=>true},'eligible','cycle',now),{allow:false,preview:false});
 }
 const write=sql.prepare("INSERT INTO mu_notice_preferences(user_id,settings) VALUES('eligible',?) ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings");
 const optedIn={...defaultPreferences,categories:['cycle'],sensitivePreview:true};
 write.run(JSON.stringify(optedIn));
 assert.deepEqual(await telegramNoticePolicy({...env,NOTIFICATIONS_ENABLED:'false'},'eligible','cycle',now),{allow:true,preview:false});
 assert.deepEqual(await telegramNoticePolicy(env,'eligible','cycle',now),{allow:true,preview:true});
 write.run(JSON.stringify({...optedIn,telegram:false}));
 assert.deepEqual(await telegramNoticePolicy(env,'eligible','cycle',now),{allow:false,preview:false});
});
