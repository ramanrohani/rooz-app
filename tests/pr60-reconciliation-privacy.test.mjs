import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle(`
export * from './lib/multiuser-auth';export * from './lib/onboarding';
export * from './lib/multiuser-cycle';export * from './lib/multiuser-data';
export * from './lib/cycle-reminders';export * from './lib/notifications';
export * from './lib/account-data';
`);
const origin='https://reconciliation.example.test';
const password='Synthetic shared passphrase 123';
function clock(t,instant){
 const Saved=globalThis.Date;
 let at=Saved.parse(instant);
 class FixedDate extends Saved{
  constructor(...args){super(...(args.length?args:[at]))}
  static now(){return at}
 }
 globalThis.Date=FixedDate;
 t.after(()=>{globalThis.Date=Saved});
 return next=>{at=Saved.parse(next)};
}
function noNetwork(t){
 const previous=globalThis.fetch,mails=[];
 globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),'https://api.resend.com/emails','only synthetic mail delivery may be attempted');
  mails.push(JSON.parse(init.body));
  return Response.json({id:'synthetic'});
 };
 t.after(()=>{globalThis.fetch=previous});
 return mails;
}
function basic(t){
 const {sql,db}=database();t.after(()=>sql.close());
 const env={DB:db,APP_ENV:'staging',APP_ORIGIN:origin,AUTH_MODE:'multiuser',MAIL_API_KEY:'synthetic-only',MAIL_FROM:'fixture@example.test',TELEGRAM_BOT_TOKEN:'synthetic-only',NOTIFICATIONS_ENABLED:'true'};
 let ip=0;
 function req(path,body,cookie='',expected){
  return new Request(origin+path,{method:body===undefined?'GET':'POST',
   headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+(++ip),Cookie:cookie,...(expected===undefined?{}:{'X-Rooz-Account':expected})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
 }
 return {sql,db,env,req,auth:(action,body)=>api.authRequest(req('/api/auth/'+action,body),env)};
}
test('wizard refuses missing and underage DOB without consuming verified ticket; exactly 18 at Tehran midnight succeeds without retaining DOB',async t=>{
 const at=clock(t,'2026-12-25T20:29:59Z'); // 23:59:59 Tehran, 25 Dec
 const mail=noNetwork(t),{sql,auth}=basic(t),email='wizard-boundary@example.test';
 assert.equal((await auth('signup-start',{email})).status,200);
 const code=mail[0].text.match(/\b\d{6}\b/)[0];
 const verified=await auth('signup-verify',{email,code});
 assert.equal(verified.status,200);
 const ticket=(await verified.json()).ticket;
 const base={email,ticket,name:'Fixture',password,confirmPassword:password,gender:'female'};
 const ticketRow=()=>sql.prepare('SELECT * FROM mu_signup_codes WHERE email=?').get(email);
 const before=ticketRow();
 for(const birthDate of [undefined,'','2008-12-26','2009-01-01','2008-02-30']){
  assert.equal((await auth('signup-complete',{...base,birthDate})).status,400,String(birthDate));
  assert.deepEqual(ticketRow(),before,'invalid declaration does not burn verified ticket');
  assert.equal(sql.prepare('SELECT count(*) n FROM mu_users').get().n,0);
 }
 at('2026-12-25T20:30:00Z'); // 26 Dec Tehran, exactly 18
 const ok=await auth('signup-complete',{...base,birthDate:'2008-12-26'});
 assert.equal(ok.status,200);
 assert.match(ok.headers.get('set-cookie'),/HttpOnly/);
 const row=sql.prepare('SELECT birth_date,period_tracker FROM mu_private_preferences').get();
 assert.equal(row.birth_date,null,'only the age gate is retained, never the DOB');
 assert.equal(row.period_tracker,0);
 assert.equal(ticketRow(),undefined);
});
test('legacy registration rejects a leap birthday until March 1 and never sends verification to a rejected signup',async t=>{
 const at=clock(t,'2026-02-28T20:29:59Z');
 const mail=noNetwork(t),{sql,auth}=basic(t);
 for(const [email,birthDate] of [['missing@example.test',undefined],['leap@example.test','2008-02-29'],['invalid@example.test','2008-02-30']]){
  const res=await auth('register',{email,name:'Fixture',password,birthDate,gender:'undisclosed'});
  assert.equal(res.status,400,email);
 }
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_users').get().n,0);
 assert.equal(mail.length,0);
 at('2026-02-28T20:30:00Z');
 const good=await auth('register',{email:'leap@example.test',name:'Fixture',password,birthDate:'2008-02-29',gender:'undisclosed'});
 assert.equal(good.status,200);
 assert.equal(mail.length,1);
 assert.equal(sql.prepare('SELECT birth_date FROM mu_private_preferences').get().birth_date,null);
});
test('new account creation requires explicit gender choice including non-disclosure; old account login and cycle consent remain independent',async t=>{
 clock(t,'2026-12-26T12:00:00Z');
 const mail=noNetwork(t),{sql,env,req,auth}=basic(t),email='choice@example.test';
 const maleEmail='legacy-choice@example.test';
 assert.equal((await auth('signup-start',{email})).status,200);
 const code=mail[0].text.match(/\b\d{6}\b/)[0];
 const ticket=(await (await auth('signup-verify',{email,code})).json()).ticket;
 const base={email,ticket,name:'Fixture',birthDate:'2000-02-29',password,confirmPassword:password,periodTracker:true};
 const row=()=>sql.prepare('SELECT * FROM mu_signup_codes WHERE email=?').get(email);
 const before=row();
 for(const gender of [undefined,null,'','unknown','Female',false,[],{}]){
  assert.equal((await auth('signup-complete',{...base,gender})).status,400);
  assert.deepEqual(row(),before,'Invalid gender choice never burns the verified ticket');
  assert.equal((await auth('register',{email:maleEmail,name:'Fixture',birthDate:base.birthDate,password,gender})).status,400);
  assert.equal(sql.prepare('SELECT count(*) n FROM mu_users').get().n,0);
  assert.equal(mail.length,1,'No extra mail sent for an invalid choice');
 }
 const completed=await auth('signup-complete',{...base,gender:'undisclosed'});
 assert.equal(completed.status,200);
 const cookie=completed.headers.get('set-cookie').split(';')[0];
 const chosen=sql.prepare('SELECT gender,birth_date,period_tracker FROM mu_private_preferences WHERE user_id=(SELECT id FROM mu_users WHERE email=?)').get(email);
 assert.deepEqual({...chosen},{gender:'undisclosed',birth_date:null,period_tracker:0});
 const onboarding=await (await api.onboardingRequest(req('/api/onboarding',undefined,cookie),env)).json();
 assert.equal(onboarding.cycleOptIn,false);assert.equal(onboarding.cycleEligible,false);
 assert.equal((await auth('register',{email:maleEmail,name:'Fixture',birthDate:base.birthDate,password,gender:'male'})).status,200);
 assert.equal(sql.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=(SELECT id FROM mu_users WHERE email=?)').get(maleEmail).gender,'male');
 const other='other-choice@example.test';
 assert.equal((await auth('register',{email:other,name:'Fixture',birthDate:base.birthDate,password,gender:'other'})).status,200);
 assert.equal(sql.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=(SELECT id FROM mu_users WHERE email=?)').get(other).gender,'other');
 // Existing verified user predates the required registration declaration.
 const old='old-verified@example.test',id='existing-user';
 sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,old,'Existing',await api.passwordHash(password));
 sql.prepare('INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES(?,NULL,0)').run(id);
 assert.equal((await auth('login',{email:old,password})).status,200);
 assert.equal(sql.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=?').get(id).gender,null);
 // A repeated legacy registration does not change an existing user's profile.
 assert.equal((await auth('register',{email:old,name:'Fixture',birthDate:base.birthDate,password,gender:'female'})).status,200);
 assert.equal(sql.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=?').get(id).gender,null);
});
async function pairFixture(t){
 const f=basic(t);
 const {sql,env,req}=f;
 const cookies={},hash=await api.passwordHash(password);
 for(const [id,token,chat] of [['owner','1','111'],['partner','2','222']]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test',id,hash);
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await api.digest(token.repeat(64)),id,Date.now()+3600000);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(id,chat);
  cookies[id]=api.sessionCookie+'='+token.repeat(64);
 }
 function pair(id){
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'couple')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES('owner',?,'couple'),('partner',?,'couple')").run(id,id);
 }
 pair('first');
 const call=(fn,user,path,body,expected=user)=>fn(req(path,body,cookies[user],expected),env);
 return {...f,cookies,call,pair};
}
test('legacy processing and sharing flags are not permission; consent withdrawal by gender change does not publish retained data or notices on reconnect/re-consent',async t=>{
 const at=clock(t,'2026-04-21T04:30:00Z');
 noNetwork(t);
 const {sql,env,call,pair}=await pairFixture(t);
 sql.exec(`INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES('owner','female',1);
 INSERT INTO mu_cycle_settings VALUES('owner',1,1,28,5);
 INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,start_only,note,created_at) VALUES('cycle-a','owner','2026-04-01','',1,'synthetic retained note',0);
 INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES('cycle-consent:owner','owner','owner','cycle_consent','"first"',0);
 INSERT INTO mu_limits VALUES('cycle-reminders:owner',1,0);`);
 const owner=(body)=>call(api.cycleRequest,'owner','/api/cycle',body);
 const partner=()=>call(api.cycleRequest,'partner','/api/cycle?view=partner').then(r=>r.json());
 const guide=(body,expected)=>call(api.onboardingRequest,'owner','/api/onboarding',body,expected);
 const grant=async()=>guide({action:'cycle',revision:(await (await guide()).json()).revision,enabled:true,processingConsent:{accepted:true,version:'cycle-v1'}});
 const notices=()=>call(api.notificationsRequest,'owner','/api/notifications').then(r=>r.json());
 const history=(id)=>sql.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires,in_app) VALUES(?,'owner','cycle',?,?,1)").run(id,Date.now(),Date.now()+86400000);
 const run=async()=>{const calls=[];await api.runCycleReminders(env,async(...args)=>calls.push(args));return calls};
 history('legacy-notice');
 at('2026-04-21T04:30:00.500Z');
 assert.equal(await partner(),null);
 assert.deepEqual(await run(),[]);
 assert.equal((await notices()).unread,0);
 assert.equal((await (await owner()).json()).logs.length,0);
 assert.equal((await guide({action:'cycle',revision:0,enabled:true,processingConsent:{accepted:true,version:'cycle-v1'}},'partner')).status,409);
 assert.equal((await call(api.cycleRequest,'owner','/api/cycle',{action:'erase',confirm:true},'partner')).status,409);
 assert.equal((await grant()).status,200);
 assert.equal((await (await owner()).json()).logs[0].note,'synthetic retained note');
 assert.equal(await partner(),null,'old share must not revive on new processing consent');
 assert.equal((await owner({action:'share',enabled:true,space:'first'})).status,200);
 assert.ok(await partner());
 assert.equal((await owner({action:'notifications',enabled:true})).status,200);
 at('2026-04-21T04:30:01Z');
 history('consented-notice');
 assert.deepEqual((await notices()).history.map(n=>n.id),['consented-notice']);
 assert.equal((await run()).length,1,'valid consent and owner opt-in permit due delivery');
 assert.equal((await owner({action:'gender',gender:'male'})).status,200);
 assert.equal(await partner(),null);
 assert.deepEqual(await run(),[]);
 assert.equal((await notices()).unread,0);
 assert.equal((await call(api.dataRequest,'partner','/api/calendar',{action:'disconnect',confirm:true})).status,200);
 pair('second');
 assert.equal((await owner({action:'gender',gender:'female'})).status,200);
 assert.equal(await partner(),null,'gender roundtrip must not revive consent');
 const noConsent=await (await guide()).json();
 assert.equal(noConsent.cycleOptIn,false);
 // Details remain independently available to the authenticated owner via export.
 const data=await call(api.accountDataRequest,'owner','/api/account/export',{password});
 assert.equal(data.status,200);
 assert.equal((await data.json()).cycleTracker.cycles[0].note,'synthetic retained note');
 at('2026-04-21T04:30:02Z');
 assert.equal((await grant()).status,200);
 assert.equal(await partner(),null);
 assert.deepEqual(await run(),[]);
 assert.equal((await notices()).unread,0,'re-consent must not revive earlier notice metadata');
 assert.equal((await owner({action:'share',enabled:true,space:'first'})).status,409);
 assert.equal((await owner({action:'erase',confirm:true})).status,200);
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_period_cycles WHERE user_id='owner'").get().n,0);
 assert.equal((await (await guide()).json()).cycleOptIn,false);
 assert.equal(await partner(),null);
});
