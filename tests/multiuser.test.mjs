import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import ts from 'typescript';
const temp=mkdtempSync(tmpdir()+'/rooz-multi-');
try{
 for(const name of ['calendar','features','internal-auth','telegram','multiuser-auth','multiuser-data','multiuser-telegram']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'").replace(/import\('(\.\/[\w-]+)'\)/g,"import('$1.mjs')");
  writeFileSync(temp+'/'+name+'.mjs',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('staging-migrations/0001_multiuser.sql','utf8'));
 const db={
  prepare(query){
   let params=[];return {bind(...args){params=args;return this},async first(){return sql.prepare(query).get(...params)||null},async all(){return {results:sql.prepare(query).all(...params)}},async run(){const r=sql.prepare(query).run(...params);return {meta:{changes:Number(r.changes)}}}};
  },
  async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const result=[];for(const statement of statements)result.push(await statement.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}
 };
 const {authRequest,currentUser,digest,appOrigin}=await import(temp+'/multiuser-auth.mjs');
 const {dataRequest}=await import(temp+'/multiuser-data.mjs');
 const {runTelegramMulti,telegramRequestMulti}=await import(temp+'/multiuser-telegram.mjs');
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:'https://therealraman.shop',MAIL_API_KEY:'test',MAIL_FROM:'test@example.test',TELEGRAM_BOT_TOKEN:'test'};
 assert.throws(()=>appOrigin({}),/APP_ORIGIN_NOT_CONFIGURED/);
 for(const origin of ['http://therealraman.shop','https://therealraman.shop/extra','https://user:pass@therealraman.shop','https://therealraman.shop?x=1','https://therealraman.shop/'])assert.throws(()=>appOrigin({APP_ORIGIN:origin}));
 const mail=new Map();let messages=[];
 globalThis.fetch=async(url,init)=>{
  const body=JSON.parse(init.body);
  if(url.includes('resend.com'))mail.set(body.to[0],body.text.split('\n')[1]);
  if(url.endsWith('/sendMessage'))messages.push(body);
  return Response.json(url.includes('resend.com')?{id:'mail'}:{ok:true,result:url.endsWith('/getUpdates')?[]:{}});
 };
 const request=(path,body,cookie='',method='POST')=>new Request('https://staging.test'+path,{method,headers:{Origin:'https://staging.test','Content-Type':'application/json',Cookie:cookie,...(body?{}:{})},...(body?{body:JSON.stringify(body)}:{})});
 async function auth(action,body,cookie=''){return authRequest(request('/api/auth/'+action,body,cookie),env)}
 async function post(cookie,body){return dataRequest(request('/api/calendar',body,cookie),env)}
 async function get(cookie){return (await dataRequest(request('/api/calendar',null,cookie,'GET'),env)).json()}
 const accounts=[];
 for(const [name,email] of [['الف','a@example.test'],['ب','b@example.test'],['تنها','c@example.test']]){
  assert.equal((await auth('register',{name,email,password:'A strong passphrase 123'})).status,200);
  assert.equal((await auth('login',{email,password:'A strong passphrase 123'})).status,401);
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
 const reset=new URL(mail.get(c.email)).hash.slice(1);
 assert.equal(new URL(mail.get(c.email)).origin,env.APP_ORIGIN);assert.equal(new URL(mail.get(c.email)).search,'?mode=reset');
 assert.equal((await auth('reset',{token:reset,password:'A new strong passphrase 123'})).status,200);
 assert.equal(await currentUser(c.cookie,env),null);
 assert.equal((await auth('reset',{token:reset,password:'Another password 123'})).status,400);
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
 await runTelegramMulti(env);await runTelegramMulti(env);
 assert.equal(messages.length,1);assert.equal(messages[0].chat_id,'111');
 assert.equal((await telegramRequestMulti(request('/api/telegram',null,'','GET'),env)).status,401);
 console.log('PASS: Telegram owner-only task delivery and duplicate suppression; mocked email/Telegram transports');
}finally{rmSync(temp,{recursive:true,force:true})}
