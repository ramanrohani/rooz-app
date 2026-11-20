import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import ts from 'typescript';
const temp=mkdtempSync(tmpdir()+'/rooz-multi-');
try{
 for(const name of ['calendar','features','internal-auth','telegram','multiuser-auth','multiuser-data','telegram-quick','telegram-assistant','multiuser-telegram']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'").replace(/import\('(\.\/[\w-]+)'\)/g,"import('$1.mjs')");
  writeFileSync(temp+'/'+name+'.mjs',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('staging-migrations/0001_multiuser.sql','utf8'));sql.exec(readFileSync('staging-migrations/0002_signup_wizard.sql','utf8'));sql.exec(readFileSync('staging-migrations/0003_telegram_drafts.sql','utf8'));
 const db={
  prepare(query){
   let params=[];return {bind(...args){params=args;return this},async first(){return sql.prepare(query).get(...params)||null},async all(){return {results:sql.prepare(query).all(...params)}},async run(){const r=sql.prepare(query).run(...params);return {meta:{changes:Number(r.changes)}}}};
  },
  async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const result=[];for(const statement of statements)result.push(await statement.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}
 };
 const {authRequest,currentUser,digest,appOrigin,sendAccountMail}=await import(temp+'/multiuser-auth.mjs');
 const {dataRequest,coupleFor}=await import(temp+'/multiuser-data.mjs');
 const {runTelegramMulti,telegramRequestMulti}=await import(temp+'/multiuser-telegram.mjs');
 const {parseTelegramQuick,telegramQuickUpdate}=await import(temp+'/telegram-quick.mjs');
 const {telegramAssistantUpdate,sendDailyDigest}=await import(temp+'/telegram-assistant.mjs');
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:'https://therealraman.shop',RESEND_API_KEY:'synthetic-resend-key',MAIL_FROM:'test@example.test',TELEGRAM_BOT_TOKEN:'test'};
 assert.throws(()=>appOrigin({}),/APP_ORIGIN_NOT_CONFIGURED/);
 for(const origin of ['http://therealraman.shop','https://therealraman.shop/extra','https://user:pass@therealraman.shop','https://therealraman.shop?x=1','https://therealraman.shop/'])assert.throws(()=>appOrigin({APP_ORIGIN:origin}));
 const mail=new Map(),updates=[];let messages=[],mailCount=0;
 globalThis.fetch=async(url,init)=>{
  const body=JSON.parse(init.body);
  if(url.includes('resend.com')){
   assert.equal(url,'https://api.resend.com/emails');assert.equal(init.method,'POST');
   assert.equal(init.headers.Authorization,'Bearer '+env.RESEND_API_KEY);assert.equal(body.from,env.MAIL_FROM);
   if(body.text.startsWith('کد تأیید'))mail.set(body.to[0],body.text.match(/\d{6}/)[0]);else{assert.equal(new URL(body.text.split('\n')[1]).origin,env.APP_ORIGIN);mail.set(body.to[0],body.text.split('\n')[1])};mailCount++;
  }
  if(url.endsWith('/sendMessage'))messages.push(body);
  if(url.endsWith('/getUpdates')){assert.deepEqual(body.allowed_updates,['message','callback_query']);return Response.json({ok:true,result:updates.splice(0)})}
  return Response.json(url.includes('resend.com')?{id:'mail'}:{ok:true,result:{}});
 };
 const request=(path,body,cookie='',method='POST')=>new Request('https://staging.test'+path,{method,headers:{Origin:'https://staging.test','Content-Type':'application/json',Cookie:cookie,...(body?{}:{})},...(body?{body:JSON.stringify(body)}:{})});
 async function auth(action,body,cookie=''){return authRequest(request('/api/auth/'+action,body,cookie),env)}
 async function post(cookie,body){return dataRequest(request('/api/calendar',body,cookie),env)}
 async function get(cookie){return (await dataRequest(request('/api/calendar',null,cookie,'GET'),env)).json()}
 const wizardEmail='wizard@example.test';
 assert.equal((await auth('signup-start',{email:wizardEmail})).status,200);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_users WHERE email=?').get(wizardEmail).n,0);
 assert.equal((await auth('signup-resend',{email:wizardEmail})).status,429);
 const code=mail.get(wizardEmail);
 assert.equal((await auth('signup-verify',{email:wizardEmail,code:'000001'})).status,400);
 sql.prepare('UPDATE mu_signup_codes SET expires=0 WHERE email=?').run(wizardEmail);
 assert.equal((await auth('signup-verify',{email:wizardEmail,code})).status,400);
 sql.prepare('UPDATE mu_signup_codes SET resend_after=0 WHERE email=?').run(wizardEmail);
 assert.equal((await auth('signup-resend',{email:wizardEmail})).status,200);
 const fresh=mail.get(wizardEmail);
 const ticket=(await (await auth('signup-verify',{email:wizardEmail,code:fresh})).json()).ticket;
 const details={email:wizardEmail,ticket,name:'آزمایشی',password:'A strong passphrase 123',confirmPassword:'A strong passphrase 123',gender:'female',birthDate:'2001-05-10',periodTracker:true};
 assert.equal((await auth('signup-complete',{...details,birthDate:'2026-02-30'})).status,400);
 assert.equal((await auth('signup-complete',details)).status,200);
 assert.equal((await auth('signup-complete',details)).status,400);
 assert.equal((await auth('login',{email:wizardEmail,password:details.password})).status,200);
 const privateRow=sql.prepare('SELECT * FROM mu_private_preferences WHERE user_id=(SELECT id FROM mu_users WHERE email=?)').get(wizardEmail);
 assert.equal(privateRow.period_tracker,1);assert.equal(privateRow.gender,'female');
 console.log('PASS: staged signup code expiry, resend cooldown, server verification, private preferences, replay and existing login');
 sql.prepare('DELETE FROM mu_limits WHERE key=?').run(await digest('auth:local')); 
 const accounts=[];
 for(const [name,email] of [['الف','a@example.test'],['ب','b@example.test'],['تنها','c@example.test']]){
  assert.equal((await auth('register',{name,email,password:'A strong passphrase 123'})).status,200);
  assert.equal((await auth('login',{email,password:'A strong passphrase 123'})).status,401);
  if(email==='a@example.test'){
   const expired=new URL(mail.get(email)).hash.slice(1);
   sql.prepare('UPDATE mu_tokens SET expires=0 WHERE hash=?').run(await digest(expired));
   assert.equal((await auth('verify',{token:expired})).status,400);
   const resent=await auth('resend',{email});assert.equal(resent.status,200);
   assert.notEqual(new URL(mail.get(email)).hash.slice(1),expired);
   const before=mailCount;
   const unknown=await auth('resend',{email:'unknown@example.test'});assert.equal(unknown.status,200);
   assert.deepEqual(await unknown.json(),await resent.json());assert.equal(mailCount,before);
  }
  const verification=new URL(mail.get(email));
  assert.equal(verification.origin,env.APP_ORIGIN);assert.equal(verification.search,'?mode=verify');
  const token=verification.hash.slice(1);
  assert.equal((await auth('verify',{token})).status,200);
  assert.equal((await auth('verify',{token})).status,400);
  const login=await auth('login',{email,password:'A strong passphrase 123'});
  assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
  const cookie=login.headers.get('set-cookie').split(';')[0],user=await currentUser(cookie,env);
  accounts.push({cookie,id:user.id,email});
 }
 const [a,b,c]=accounts;
 assert.equal((await get(c.cookie)).members[0].name,'تنها');
 sql.prepare("UPDATE mu_users SET name='' WHERE id=?").run(c.id);
 assert.equal((await get(c.cookie)).members[0].name,'');
 assert.equal((await post(c.cookie,{action:'profile',name:'نام تکمیل‌شده'})).status,200);
 const relogin=await auth('login',{email:c.email,password:'A strong passphrase 123'});
 const reloadedCookie=relogin.headers.get('set-cookie').split(';')[0];
 assert.equal((await get(reloadedCookie)).members[0].name,'نام تکمیل‌شده');

 const event={title:'خصوصی',date:'2099-01-01',start:'09:00',end:'10:00',category:'personal',notes:'secret',visibility:'busy',shared:false,repeat_rule:'none',reminder_minutes:15};
 let result=await post(a.cookie,{action:'save',event});assert.equal(result.status,200);
 const eventId=(await result.json()).id;
 assert.equal((await post(a.cookie,{action:'comment_add',event_id:eventId,body:'Solo must not create partner discussions'})).status,409);
 assert.equal((await get(c.cookie)).events.length,0);
 assert.equal((await post(c.cookie,{action:'delete',id:eventId,revision:1})).status,404);
 const invite=await (await post(a.cookie,{action:'invite'})).json(),token=new URL(invite.url).hash.slice(1);
 assert.equal(new URL(invite.url).origin,env.APP_ORIGIN);assert.equal(new URL(invite.url).search,'?mode=invite');
 assert.equal((await post(a.cookie,{action:'accept',token})).status,409);
 assert.equal((await post(b.cookie,{action:'accept',token})).status,200);
 assert.equal((await post(c.cookie,{action:'accept',token})).status,409);
 assert.equal((await get(c.cookie)).members.length,1);
 assert.equal((await get(b.cookie)).events[0].title,'زمان مشغول');
 assert.equal((await get(b.cookie)).events[0].notes,'');
 assert.equal((await post(b.cookie,{action:'delete',id:eventId,revision:1})).status,404);

 assert.equal((await post(a.cookie,{action:'save',event:{...event,id:eventId,revision:1,title:'ویرایش'}})).status,200);
 assert.equal((await post(a.cookie,{action:'save',event:{...event,id:eventId,revision:1}})).status,409);
 assert.equal((await post(a.cookie,{action:'preferences',theme:'rose',calendar:'persian'})).status,200);
 assert.equal((await get(a.cookie)).preferences[0].theme,'rose');
 assert.equal((await get(b.cookie)).preferences.length,0);
 const loginAgain=await auth('login',{email:a.email,password:'A strong passphrase 123'});
 assert.equal((await get(loginAgain.headers.get('set-cookie').split(';')[0])).preferences[0].theme,'rose');
 assert.equal((await post(a.cookie,{action:'profile',name:'الف نو'})).status,200);
 assert.equal((await get(b.cookie)).members.find(member=>member.id===a.id).name,'الف نو');

 assert.equal((await post(a.cookie,{action:'milestone_save',title:'روز ما',date:'2099-01-01',calendar:'persian',annual:true})).status,200);
 assert.equal((await get(b.cookie)).milestones.length,1);
 assert.equal((await get(c.cookie)).milestones.length,0);
 const shared=await (await post(a.cookie,{action:'save',event:{...event,shared:true,visibility:'details'}})).json();
 assert.equal((await post(b.cookie,{action:'respond',id:shared.id,revision:1,response:'accept'})).status,200);
 assert.equal((await post(b.cookie,{action:'respond',id:shared.id,revision:1,response:'decline'})).status,403);
 assert.equal((await post(a.cookie,{action:'task_save',title:'خرید',assignee:b.id,due:''})).status,200);
 assert.equal((await get(b.cookie)).tasks.length,1);assert.equal((await get(c.cookie)).tasks.length,0);
 assert.equal((await post(a.cookie,{action:'personal_save',title:'راز',date:'2099-01-01',time:'09:00',reminder_count:3,interval_minutes:15})).status,200);
 assert.equal((await get(b.cookie)).personal_tasks.length,0);
 assert.equal((await post(a.cookie,{action:'disconnect',confirm:true})).status,200);
 assert.equal((await get(a.cookie)).personal_tasks.length,1);
 assert.equal((await get(a.cookie)).events.length,1);
 assert.equal((await get(b.cookie)).tasks.length,0);assert.equal((await get(b.cookie)).events.length,0);
 assert.equal((await post(a.cookie,{action:'task_save',title:'نباید ساخته شود',assignee:b.id,due:''})).status,400);
 assert.equal((await post(a.cookie,{action:'save',event:{...event,shared:true}})).status,409);

 const token2=new URL((await (await post(a.cookie,{action:'invite'})).json()).url).hash.slice(1);
 sql.prepare('UPDATE mu_invites SET expires=0 WHERE hash=?').run(await digest(token2));
 assert.equal((await post(c.cookie,{action:'accept',token:token2})).status,409);
 // Race: two readers observe the same invitation before transactional claims.
 const raceToken=new URL((await (await post(a.cookie,{action:'invite'})).json()).url).hash.slice(1);
 const concurrent=await Promise.all([post(b.cookie,{action:'accept',token:raceToken}),post(c.cookie,{action:'accept',token:raceToken})]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM mu_members WHERE kind='couple'").get().n,2);
 // Mail reset invalidates all old sessions and is single-use.
 assert.equal((await auth('forgot',{email:c.email})).status,200);
 const expiredReset=new URL(mail.get(c.email)).hash.slice(1);
 sql.prepare('UPDATE mu_tokens SET expires=0 WHERE hash=?').run(await digest(expiredReset));
 assert.equal((await auth('reset',{token:expiredReset,password:'A new strong passphrase 123'})).status,400);
 assert.equal((await auth('forgot',{email:c.email})).status,200);
 const reset=new URL(mail.get(c.email)).hash.slice(1);
 assert.equal(new URL(mail.get(c.email)).origin,env.APP_ORIGIN);assert.equal(new URL(mail.get(c.email)).search,'?mode=reset');
 assert.equal((await auth('reset',{token:reset,password:'A new strong passphrase 123'})).status,200);
 assert.equal(await currentUser(c.cookie,env),null);
 assert.equal((await auth('reset',{token:reset,password:'Another password 123'})).status,400);
 assert.equal((await auth('login',{email:c.email,password:'A strong passphrase 123'})).status,401);
 assert.equal((await auth('login',{email:c.email,password:'A new strong passphrase 123'})).status,200);
 const crossOrigin=request('/api/calendar',{action:'invite'},a.cookie);
 crossOrigin.headers.set('Origin','https://attacker.test');
 assert.equal((await dataRequest(crossOrigin,env)).status,403);
 const authCrossOrigin=request('/api/auth/forgot',{email:a.email});authCrossOrigin.headers.set('Origin','https://attacker.test');
 assert.equal((await authRequest(authCrossOrigin,env)).status,403);
 console.log('PASS: canonical email verification, reset and invitation origins independent of request hostname; invalid origins rejected; auth CSRF preserved');
 assert.equal((await auth('logout',{},a.cookie)).status,200);
 assert.equal(await currentUser(a.cookie,env),null);
 sql.prepare('UPDATE mu_sessions SET expires=0 WHERE user_id=?').run(b.id);
 assert.equal(await currentUser(b.cookie,env),null);
 console.log('PASS: three-account signup/verification/login, single-use reset, logout/expiry, Solo privacy, IDOR, Couple shared CRUD, invitation replay/self/expiry/race, disconnect retention and CSRF');
 // Telegram uses only active memberships and private task targets.
 const personal=sql.prepare("SELECT * FROM mu_records WHERE kind='personal_tasks'").get();
 const now=Date.now(),body=JSON.parse(personal.body);body.remind_at=new Date(now).toISOString();body.reminder_count=2;body.interval_minutes=15;
 sql.prepare('UPDATE mu_records SET body=? WHERE id=?').run(JSON.stringify(body),personal.id);
 sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(a.id,'111');
 const parsed=parseTelegramQuick('فردا ساعت ۸ شب شام با باران، نیم ساعت قبل یادم بنداز');
 assert.equal(parsed.draft?.start,'20:00');assert.equal(parsed.draft?.reminder_minutes,30);
 assert.equal(parseTelegramQuick('هر جمعه ساعت ۱۰ ورزش دارم').draft,undefined);
 assert.equal(parseTelegramQuick('هر جمعه ساعت ۱۰ صبح ورزش دارم').draft?.repeat_rule,'weekly');
 assert.match(parseTelegramQuick('فردا ساعت هشت جلسه دارم').error||'',/صبح است یا شب/);
 assert.equal(parseTelegramQuick('۲۰۲۶/۱۱/۲۲ ساعت ۸ شب قرار دارم').draft?.date,'2026-11-22');
 assert.equal(parseTelegramQuick('۱۴۰۵/۰۹/۰۱ ساعت ۸ شب قرار دارم').draft?.date,'2026-11-22');
 console.log('PASS: conversational Persian numbers, solar/Gregorian dates and ambiguous time rejection');
 const sent=[];const send=async(method,payload)=>{sent.push({method,payload});return{}};
 sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(c.id,'222');
 const chat={id:222,type:'private'},from={id:222};
 await telegramQuickUpdate(env,{message:{chat,from,text:'فردا ساعت ۸ شب شام با باران، نیم ساعت قبل یادم بنداز'}},send);
 const draftRow=sql.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=?').get(c.id);
 assert.equal(JSON.parse(draftRow.body).title,'شام با باران');
 assert.equal(sent.at(-1).payload.reply_markup.inline_keyboard[0][0].text,'✅ ثبت');
 assert.equal(sent.at(-1).payload.reply_markup.inline_keyboard.length,1);
 await telegramQuickUpdate(env,{callback_query:{id:'cb1',from,message:{chat},data:'q:'+draftRow.id+':save'}},send);
 assert.equal(sql.prepare(`SELECT count(*) n FROM mu_records WHERE owner_id=? AND kind=? AND json_extract(body,'$.title')=?`).get(c.id,'events','شام با باران').n,1);
 await telegramQuickUpdate(env,{callback_query:{id:'cb2',from,message:{chat},data:'q:'+draftRow.id+':save'}},send);
 assert.equal(sql.prepare(`SELECT count(*) n FROM mu_records WHERE owner_id=? AND kind=? AND json_extract(body,'$.title')=?`).get(c.id,'events','شام با باران').n,1);
 const partnerId=sql.prepare("SELECT user_id FROM mu_members WHERE kind='couple' AND space_id=? AND user_id<>?").get((await coupleFor(env,a.id)).space_id,a.id).user_id;
 if(partnerId!==c.id)sql.prepare('UPDATE mu_telegram SET user_id=? WHERE user_id=?').run(partnerId,c.id);
 await telegramQuickUpdate(env,{message:{chat:{id:111,type:'private'},from:{id:111},text:'فردا ساعت ۸ شب شام مشترک'}},send);
 const sharedDraft=sql.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=?').get(a.id).id;
 await telegramQuickUpdate(env,{callback_query:{id:'cb3',from:{id:111},message:{chat:{id:111,type:'private'}},data:'q:'+sharedDraft+':shared'}},send);
 await telegramQuickUpdate(env,{callback_query:{id:'cb4',from:{id:111},message:{chat:{id:111,type:'private'}},data:'q:'+sharedDraft+':save'}},send);
 const sharedRecord=sql.prepare(`SELECT body,space_id FROM mu_records WHERE owner_id=? AND kind='events' AND json_extract(body,'$.title')='شام مشترک'`).get(a.id);
 assert.equal(JSON.parse(sharedRecord.body).shared,1);
 assert.equal(JSON.parse(sharedRecord.body).invitation_status,'pending');
 assert.equal(sharedRecord.space_id,(await coupleFor(env,a.id)).space_id);
 const inviteId=sql.prepare("SELECT id FROM mu_records WHERE owner_id=? AND kind='events' AND json_extract(body,'$.title')='شام مشترک'").get(a.id).id;
 assert.ok(sent.some(x=>x.payload.chat_id==='222'&&x.payload.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data===`e:${inviteId}:accept`));
 await telegramAssistantUpdate(env,{callback_query:{id:'partner-accept',from:{id:222},message:{chat:{id:222,type:'private'}},data:`e:${inviteId}:accept`}},send);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM mu_records WHERE id=?').get(inviteId).body).invitation_status,'accepted');
 await telegramAssistantUpdate(env,{callback_query:{id:'partner-replay',from:{id:222},message:{chat:{id:222,type:'private'}},data:`e:${inviteId}:accept`}},send);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM mu_records WHERE id=?').get(inviteId).body).invitation_status,'accepted');
 assert.equal(await telegramAssistantUpdate(env,{callback_query:{id:'unlinked',from:{id:333},message:{chat:{id:333,type:'private'}},data:`e:${inviteId}:view`}},send),false);
 console.log('PASS: shared invitation, explicit partner acceptance, replay rejection and unlinked privacy');
 await telegramAssistantUpdate(env,{message:{chat:{id:111,type:'private'},from:{id:111},text:'فردا با پارتنرم وقت آزاد داریم؟'}},send);
 assert.ok(sent.some(x=>x.payload.text?.startsWith('زمان‌های آزاد مشترک')));
 assert.ok(!sent.filter(x=>x.payload.text?.startsWith('زمان‌های آزاد مشترک')).some(x=>x.payload.text.includes('شام با باران')));
 console.log('PASS: common free time uses busy intervals without exposing partner event titles');
 await telegramQuickUpdate(env,{message:{chat:{id:111,type:'private'},from:{id:222},text:'فردا ساعت ۸ شب تقلب'}},send);
 assert.equal(sql.prepare('SELECT count(*) n FROM mu_telegram_drafts WHERE user_id=?').get(a.id).n,0);
 console.log('PASS: Telegram quick Persian preview, Solo scope and callback replay protection');
 const eId=sql.prepare("SELECT id FROM mu_records WHERE owner_id=? AND kind='events' AND json_extract(body,'$.title')='شام مشترک'").get(a.id).id;
 const chatA={id:111,type:'private'},actorA={id:111};
 await telegramAssistantUpdate(env,{message:{chat:chatA,from:actorA,text:'برنامه فردا'}},send);
 assert.ok(sent.some(x=>x.payload.text?.includes('برنامه‌ها')));
 await telegramAssistantUpdate(env,{callback_query:{id:'view',message:{chat:chatA},from:actorA,data:`e:${eId}:view`}},send);
 await telegramAssistantUpdate(env,{callback_query:{id:'edit',message:{chat:chatA},from:actorA,data:`e:${eId}:edit`}},send);
 await telegramAssistantUpdate(env,{message:{chat:chatA,from:actorA,text:'عنوان: شام تازه'}},send);
 let actionId=sql.prepare("SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 ORDER BY expires DESC LIMIT 1").get(a.id).id;
 await telegramAssistantUpdate(env,{callback_query:{id:'commit-edit',message:{chat:chatA},from:actorA,data:`a:${actionId}:confirm`}},send);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM mu_records WHERE id=?').get(eId).body).title,'شام تازه');
 await telegramAssistantUpdate(env,{callback_query:{id:'edit-replay',message:{chat:chatA},from:actorA,data:`a:${actionId}:confirm`}},send);
 await telegramAssistantUpdate(env,{callback_query:{id:'delete',message:{chat:chatA},from:actorA,data:`e:${eId}:delete`}},send);
 actionId=sql.prepare("SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 ORDER BY expires DESC LIMIT 1").get(a.id).id;
 await telegramAssistantUpdate(env,{callback_query:{id:'cancel-delete',message:{chat:chatA},from:actorA,data:`a:${actionId}:cancel`}},send);
 assert.ok(sql.prepare('SELECT id FROM mu_records WHERE id=?').get(eId));
 await telegramAssistantUpdate(env,{callback_query:{id:'delete-again',message:{chat:chatA},from:actorA,data:`e:${eId}:delete`}},send);
 actionId=sql.prepare("SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 ORDER BY expires DESC LIMIT 1").get(a.id).id;
 await telegramAssistantUpdate(env,{callback_query:{id:'commit-delete',message:{chat:chatA},from:actorA,data:`a:${actionId}:confirm`}},send);
 assert.equal(sql.prepare('SELECT id FROM mu_records WHERE id=?').get(eId),undefined);
 console.log('PASS: Telegram event list, owner-only edit, confirmation, cancellation and deletion');
 const taskId='11111111-1111-4111-8111-111111111111',soloSpace=sql.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").get(a.id).space_id;
 sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'personal_tasks',?,?)").run(taskId,soloSpace,a.id,JSON.stringify({title:'قبض اینترنت',remind_at:'',reminder_count:0,interval_minutes:60,done:0}),Date.now());
 await telegramAssistantUpdate(env,{message:{chat:chatA,from:actorA,text:'کارهای من'}},send);
 assert.ok(sent.some(x=>x.payload.text?.includes('قبض اینترنت')));
 await telegramAssistantUpdate(env,{callback_query:{id:'done-task',message:{chat:chatA},from:actorA,data:`t:${taskId}:toggle`}},send);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM mu_records WHERE id=?').get(taskId).body).done,1);
 await telegramAssistantUpdate(env,{callback_query:{id:'edit-task',message:{chat:chatA},from:actorA,data:`t:${taskId}:edit`}},send);
 await telegramAssistantUpdate(env,{message:{chat:chatA,from:actorA,text:'عنوان: پرداخت قبض'}},send);
 actionId=sql.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 ORDER BY expires DESC LIMIT 1').get(a.id).id;
 await telegramAssistantUpdate(env,{callback_query:{id:'commit-task',message:{chat:chatA},from:actorA,data:`a:${actionId}:confirm`}},send);
 assert.equal(JSON.parse(sql.prepare('SELECT body FROM mu_records WHERE id=?').get(taskId).body).title,'پرداخت قبض');
 await telegramAssistantUpdate(env,{callback_query:{id:'delete-task',message:{chat:chatA},from:actorA,data:`t:${taskId}:delete`}},send);
 actionId=sql.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 ORDER BY expires DESC LIMIT 1').get(a.id).id;
 await telegramAssistantUpdate(env,{callback_query:{id:'commit-task-delete',message:{chat:chatA},from:actorA,data:`a:${actionId}:confirm`}},send);
 assert.equal(sql.prepare('SELECT id FROM mu_records WHERE id=?').get(taskId),undefined);
 console.log('PASS: Telegram private task list, complete, edit and confirmed delete');
 updates.push({update_id:100,message:{chat:{id:111,type:'private'},from:{id:111},text:'فردا ساعت ۹ شب پیاده روی'}});
 await runTelegramMulti(env);
 const polledDraft=sql.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=?').get(a.id).id;
 const countBefore=sql.prepare("SELECT count(*) n FROM mu_records WHERE owner_id=? AND kind='events'").get(a.id).n;
 const callback={from:{id:111},message:{chat:{id:111,type:'private'}},data:'q:'+polledDraft+':save'};
 updates.push({update_id:101,callback_query:{...callback,id:'cb-polled-1'}});
 await runTelegramMulti(env);
 updates.push({update_id:102,callback_query:{...callback,id:'cb-polled-2'}});
 await runTelegramMulti(env);
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_records WHERE owner_id=? AND kind='events'").get(a.id).n,countBefore+1);
 assert.equal(sql.prepare("SELECT count(*) n FROM mu_telegram_drafts WHERE id=?").get(polledDraft).n,0);
 assert.ok(messages.some(m=>m.text==='در روز ثبت شد.'));
 console.log('PASS: Cron polling receives Telegram callbacks, persists the event once and rejects replay');
 assert.equal(messages.filter(m=>m.text?.startsWith('روز | یادآوری')).length,1);
 const snooze=sql.prepare("SELECT id FROM mu_telegram_drafts WHERE user_id=? AND editing=2 AND json_extract(body,'$.action_type')='snooze' ORDER BY expires DESC LIMIT 1").get(a.id);
 assert.ok(snooze);
 await telegramAssistantUpdate(env,{callback_query:{id:'snooze-once',message:{chat:chatA},from:actorA,data:`a:${snooze.id}:confirm`}},send);
 await telegramAssistantUpdate(env,{callback_query:{id:'snooze-replay',message:{chat:chatA},from:actorA,data:`a:${snooze.id}:confirm`}},send);
 const delayed=sql.prepare("SELECT * FROM mu_telegram_drafts WHERE user_id=? AND editing=3").all(a.id);
 assert.equal(delayed.length,1);
 const queued=JSON.parse(delayed[0].body);queued.due=Date.now()-1000;
 sql.prepare('UPDATE mu_telegram_drafts SET body=? WHERE id=?').run(JSON.stringify(queued),delayed[0].id);
 await runTelegramMulti(env);
 assert.equal(messages.filter(m=>m.text?.startsWith('روز | یادآوری')).length,2);
 await telegramAssistantUpdate(env,{message:{chat:chatA,from:actorA,text:'تنظیمات'}},send);
 await telegramAssistantUpdate(env,{callback_query:{id:'digest-on',message:{chat:chatA},from:actorA,data:'m:digest_on'}},send);
 assert.equal(sql.prepare('SELECT count FROM mu_limits WHERE key=?').get('telegram-digest:'+a.id).count,1);
 await sendDailyDigest(env,a.id,'111',send);
 assert.ok(sent.some(x=>x.payload.text?.startsWith('صبح بخیر!')));
 console.log('PASS: Telegram snooze replay prevention, delayed delivery and optional daily digest');
 assert.equal((await telegramRequestMulti(request('/api/telegram',null,'','GET'),env)).status,401);
 console.log('PASS: Telegram owner-only task delivery and duplicate suppression; mocked email/Telegram transports');
 // Adapter compatibility and failure paths use synthetic values only.
 let adapterCalls=0;
 globalThis.fetch=async(url,init)=>{
  adapterCalls++;assert.equal(url,'https://api.resend.com/emails');
  assert.equal(init.headers.Authorization,'Bearer '+(adapterCalls===1?'synthetic-resend-key':'legacy-test'));
  return Response.json({id:'synthetic-mail'});
 };
 const link=env.APP_ORIGIN+'/account?mode=verify#'+'a'.repeat(64);
 await sendAccountMail({...env,MAIL_API_KEY:'ignored-legacy'},a.email,link);
 await sendAccountMail({...env,RESEND_API_KEY:undefined,MAIL_API_KEY:'legacy-test'},a.email,link);
 await assert.rejects(sendAccountMail({...env,RESEND_API_KEY:undefined},a.email,link),/MAIL_NOT_CONFIGURED/);
 await assert.rejects(sendAccountMail({...env,MAIL_FROM:undefined},a.email,link),/MAIL_NOT_CONFIGURED/);
 globalThis.fetch=async()=>new Response('provider details must not escape',{status:403});
 await assert.rejects(sendAccountMail(env,a.email,link),error=>error.message==='MAIL_FAILED');
 globalThis.fetch=async()=>{throw Error('synthetic timeout')};
 const logs=[],originalError=console.error;console.error=(...args)=>logs.push(args);
 try{
  const failure=await auth('resend',{email:'failed@example.test',name:'test'});
  assert.equal(failure.status,200);assert.equal(logs.length,0);
  // An eligible unverified account exercises the safe log path.
  sql.prepare('UPDATE mu_users SET verified=0 WHERE id=?').run(b.id);
  assert.equal((await auth('resend',{email:b.email})).status,200);
  assert.deepEqual(logs,[['Account mail delivery failed']]);
 }finally{console.error=originalError}
 console.log('PASS: RESEND_API_KEY priority, legacy fallback, configured sender, missing configuration, provider rejection, safe failure logging, expired verification resend and expired reset recovery');
}finally{rmSync(temp,{recursive:true,force:true})}
