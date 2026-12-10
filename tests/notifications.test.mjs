import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {notificationsRequest,runNoticeSchedule,digest,defaultPreferences,quietAt}=await importTestBundle("export * from './lib/notifications';export * from './lib/notice-schedule';export {digest} from './lib/multiuser-auth'");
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
 const body={title:'private',remind_at:new Date(now).toISOString(),reminder_count:1,done:false};
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('task','a','a','personal_tasks',?,?)").run(JSON.stringify(body),now);
 await runNoticeSchedule(env,now);
 await runNoticeSchedule(env,now);
 const item=(await read()).history[0];assert.equal((await read()).unread,1);
 assert.ok(!JSON.stringify(item).includes('private'));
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
