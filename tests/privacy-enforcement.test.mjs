import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle("export * from './lib/multiuser-auth';export * from './lib/onboarding';export * from './lib/multiuser-cycle';export * from './lib/multiuser-telegram';export * from './lib/telegram-assistant';export * from './lib/notifications';");
const origin='https://roozama.test';
async function fixture(){
 const {sql,db}=database();
 const cookies={};
 sql.exec("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple')");
 for(const [id,hex,chat] of [['owner','1','111'],['partner','2','222']]){
  sql.prepare("INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,'synthetic',1)").run(id,id+'@example.test',id);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo'),(?,'pair','couple')").run(id,id,id);
  sql.prepare("INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)").run(id,chat);
  const token=hex.repeat(64);
  sql.prepare("INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,?)").run(await api.digest(token),id,Date.now()+3600000);
  cookies[id]=api.sessionCookie+'='+token;
 }
 const req=(user,path,body,expected=user)=>new Request(origin+path,{method:body?'POST':'GET',
  headers:{Origin:origin,Cookie:cookies[user],'X-Rooz-Account':expected,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 return {sql,req,env:{APP_ENV:'staging',APP_ORIGIN:origin,AUTH_MODE:'multiuser',DB:db,TELEGRAM_BOT_TOKEN:'synthetic-test'}};
}

test('cycle receipt: default denied, versioned consent, withdrawal gates partner/notification, history retained and independently erasable',async()=>{
 const {sql,req,env}=await fixture();
 try{
 env.NOTIFICATIONS_ENABLED='true';
 sql.exec("INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES('owner','female',1); INSERT INTO mu_cycle_settings VALUES('owner',1,1,28,5);");
 sql.exec("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,created_at,note) VALUES('log','owner','2026-02-01','',0,'Synthetic note')");
 const guide=(body,expected)=>api.onboardingRequest(req('owner','/api/onboarding',body,expected),env);
 const cycle=(body)=>api.cycleRequest(req('owner','/api/cycle',body),env);
 const partner=()=>api.cycleRequest(req('partner','/api/cycle?view=partner'),env).then(r=>r.json());
 const get=()=>cycle().then(r=>r.json());
 const notice=()=>api.notificationsRequest(req('owner','/api/notifications'),env).then(r=>r.json());
 const grant={accepted:true,version:'cycle-v1'};
 const enable={action:'cycle',revision:0,enabled:true};
 assert.equal((await get()).logs.length,0,'legacy opt-in is not consent');
 assert.equal((await cycle({action:'start',start_date:'2026-02-03'})).status,403);
 for(const processingConsent of [undefined,{accepted:false,version:'cycle-v1'},{accepted:true,version:'obsolete'},{accepted:'true',version:'cycle-v1'}]){
  assert.equal((await guide({...enable,processingConsent})).status,403);
 }
 assert.equal((await guide({...enable,processingConsent:grant},'partner')).status,409);
 assert.equal((await guide({...enable,processingConsent:grant})).status,200);
 const row=()=>JSON.parse(sql.prepare("SELECT body FROM mu_records WHERE id='cycle-processing:owner'").get().body);
 assert.equal(row().version,'cycle-v1');assert.equal(row().active,true);assert.ok(row().grantedAt>0);
 assert.equal((await guide({...enable,processingConsent:grant})).status,409);
 assert.equal((await get()).logs[0].note,'Synthetic note');
 assert.equal(await partner(),null,'processing is not partner consent');
 assert.equal((await cycle({action:'share',enabled:true,space:'pair'})).status,200);
 assert.ok(await partner());
 assert.equal((await cycle({action:'notifications',enabled:true})).status,200);
 sql.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires,in_app) VALUES('cycle-generated','owner','cycle',?,?,1)").run(Date.now(),Date.now()+600000);
 assert.equal((await notice()).history.length,1);
 assert.equal((await guide({action:'cycle',revision:1,enabled:false})).status,200);
 assert.equal(row().active,false);assert.ok(row().withdrawnAt>=row().grantedAt);
 assert.equal((await get()).logs.length,0);
 assert.equal(await partner(),null);
 assert.equal((await notice()).history.length,0);
 assert.equal(sql.prepare("SELECT key FROM mu_limits WHERE key='cycle-reminders:owner'").get(),undefined);
 assert.equal((await cycle({action:'day',day:'2026-02-02',symptoms:[],mood:''})).status,403);
 assert.equal(sql.prepare("SELECT note FROM mu_period_cycles WHERE id='log'").get().note,'Synthetic note');
 assert.equal((await guide({...enable,revision:2,processingConsent:grant})).status,200);
 assert.equal((await get()).logs.length,1);assert.equal((await get()).notifications,false);assert.equal(await partner(),null);
 assert.equal((await guide({action:'cycle',revision:3,enabled:false})).status,200);
 assert.equal((await cycle({action:'erase',confirm:true})).status,200);
 assert.equal(sql.prepare("SELECT id FROM mu_period_cycles WHERE id='log'").get(),undefined);
 assert.equal(sql.prepare("SELECT id FROM mu_records WHERE id='cycle-processing:owner'").get(),undefined);
 }finally{sql.close()}
});

test('Google-origin titles/time stay out of Telegram list, details, digest, snooze and reminders; ordinary events still work',async()=>{
 const {sql,env}=await fixture();
 const firstFetch=globalThis.fetch,firstNow=Date.now;
 try{
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const now=Date.parse(day+'T08:32:00+03:30');Date.now=()=>now;
 const add=(id,body)=>sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,'owner','owner','events',?,?)").run(id,JSON.stringify(body),now);
 const starts=['08:43','08:44','08:45','08:46'];
 const base={date:day,end:'09:30',visibility:'details',repeat_rule:'none',reminder_minutes:15};
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
 add(ids[0],{...base,title:'ordinary',start:starts[0]});
 add(ids[1],{...base,title:'private import',start:starts[1],external_source:'google'});
 add(ids[2],{...base,title:'private retained',start:starts[2],originated_in_google:true});
 add(ids[3],{...base,title:'private legacy',start:starts[3],source_timezone:'Asia/Tehran'});
 const sent=[];
 const send=async(_method,p)=>{sent.push(JSON.stringify(p));return {ok:true}};
 const actor={id:111},chat={id:111,type:'private'};
 const check=()=>{assert.doesNotMatch(sent.join('\n'),/private import|private retained|private legacy|08:44|08:45|08:46|۰۸:۴۴|۰۸:۴۵|۰۸:۴۶/);};
 const press=(data)=>api.telegramAssistantUpdate(env,{callback_query:{id:'c',from:actor,message:{chat},data}},send);
 await api.telegramAssistantUpdate(env,{message:{chat,from:actor,text:'برنامه امروز'}},send);
 assert.match(sent.join('\n'),/ordinary/);check();
 for (const id of ids.slice(1))await press('e:'+id+':view');check();
 sent.length=0;await api.sendDailyDigest(env,'owner','111',send);assert.match(sent.join('\n'),/ordinary/);check();
 const addDraft=(id,editing,body)=>sql.prepare("INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,'owner','111',?,?,?)").run(id,JSON.stringify(body),now+600000,editing);
 const pending='a'.repeat(32);
 addDraft(pending,2,{action_type:'snooze',source_record_id:ids[1],text:'private import',category:'events'});
 await press('a:'+pending+':confirm');
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_telegram_drafts WHERE editing=3").get().n,0);
 addDraft('b'.repeat(32),3,{action_type:'snooze_due',due:now-1000,source_record_id:ids[2],text:'private retained'});
 addDraft('c'.repeat(32),3,{action_type:'snooze_due',due:now-1000,text:'private legacy'});
 globalThis.fetch=async(_url,init)=>{await send('sendMessage',JSON.parse(init.body));return Response.json({ok:true,result:{}})};
 sent.length=0;
 await api.runTelegramReminders(env);
 assert.match(sent.join('\n'),/ordinary/);check();
 assert.equal(sql.prepare("SELECT count(*) AS n FROM mu_records WHERE kind='events'").get().n,4,'do not delete or change anything in-app');
 }finally{Date.now=firstNow;globalThis.fetch=firstFetch;sql.close()}
});

test('self erasure remains available after changing to Other or Prefer not to say',async()=>{
 for(const gender of ['other','undisclosed']){
  const {sql,req,env}=await fixture();
  try{
   const own=(body)=>api.cycleRequest(req('owner','/api/cycle',body),env);
   const prepare=sql.prepare("INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,created_at,note) VALUES(?,?,'2026-02-01','',0,'Synthetic cycle note')");
   assert.equal((await own({action:'gender',gender:'female'})).status,200);
   assert.equal((await api.onboardingRequest(req('owner','/api/onboarding',{action:'cycle',revision:0,enabled:true,processingConsent:{accepted:true,version:'cycle-v1'}}),env)).status,200);
   prepare.run('owner-history','owner');prepare.run('partner-history','partner');
   assert.equal((await own({action:'gender',gender})).status,200);
   const hidden=await (await own()).json();
   assert.equal(hidden.gender,gender);assert.equal(hidden.settings.enabled,false);assert.deepEqual(hidden.logs,[]);
   assert.equal((await own({action:'erase'})).status,400);
   assert.equal(sql.prepare("SELECT id FROM mu_period_cycles WHERE user_id='owner'").get()?.id,'owner-history');
   for(let i=0;i<2;i++)assert.equal((await own({action:'erase',confirm:true})).status,200);
   assert.equal(sql.prepare("SELECT id FROM mu_period_cycles WHERE user_id='owner'").get(),undefined);
   assert.equal(sql.prepare("SELECT id FROM mu_period_cycles WHERE user_id='partner'").get()?.id,'partner-history');
   assert.equal(sql.prepare("SELECT period_tracker FROM mu_private_preferences WHERE user_id='owner'").get().period_tracker,0);
   assert.equal((await own({action:'start',start_date:'2026-02-02'})).status,403);
  }finally{sql.close()}
 }
});
