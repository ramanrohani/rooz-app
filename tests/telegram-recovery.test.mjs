import {pathToFileURL} from 'node:url';
// Real SQLite transactions; Telegram transport is mocked. No network or real users.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import ts from 'typescript';
import {coverageSource} from './helpers/coverage.mjs';
const temp=mkdtempSync(tmpdir()+'/rooz-recovery-'),originalFetch=globalThis.fetch;
const sql=new DatabaseSync(':memory:');
try {
 // Use the same Worker-safe Undo readiness module as deployed code.
 writeFileSync(temp+'/telegram-undo-schema.mjs',readFileSync('lib/telegram-undo-schema.mjs'));
 for(const name of ['cycle-processing','telegram-event-privacy','calendar','features','internal-auth','telegram','staging-integration-mode','multiuser-auth','multiuser-data','onboarding','appearance','telegram-quick','telegram-assistant','multiuser-telegram','notifications','event-reminders','campaigns','period-cycle','cycle-reminders','goal-reminders','staging-monitoring']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'").replace(/import\('(\.\/[\w-]+)'\)/g,"import('$1.mjs')");
  writeFileSync(temp+'/'+name+'.mjs',process.env.NODE_V8_COVERAGE?coverageSource(source,'lib/'+name+'.ts'):ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 for(const name of ['0001_multiuser.sql','0002_signup_wizard.sql','0003_telegram_drafts.sql','0004_period_cycles.sql','0007_smart_goals.sql'])sql.exec(readFileSync('staging-migrations/'+name,'utf8'));
 let failSave=false;
 const db={prepare(query){let params=[];return {bind(...args){params=args;return this},async first(){return sql.prepare(query).get(...params)||null},async all(){return{results:sql.prepare(query).all(...params)}},async run(){if(failSave&&query.startsWith('INSERT INTO mu_records'))throw Error('synthetic D1 failure');const r=sql.prepare(query).run(...params);return{meta:{changes:Number(r.changes)}}}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 const {runTelegramMulti,telegramRequestMulti}=await import(pathToFileURL(temp+'/multiuser-telegram.mjs').href);
 const {today,key,add,tehranDateKey}=await import(pathToFileURL(temp+'/calendar.mjs').href);
 const {telegramDate}=await import(pathToFileURL(temp+'/telegram.mjs').href);
 const {dataRequest}=await import(pathToFileURL(temp+'/multiuser-data.mjs').href);
 const {digest,sessionCookie}=await import(pathToFileURL(temp+'/multiuser-auth.mjs').href);
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:'https://therealraman.shop',TELEGRAM_BOT_TOKEN:'synthetic'};
 for(const [id,chat] of [['test-a',111],['test-b',222]]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test','تست','unused');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(id,String(chat));
 }
 let queue=[],sequence=1,ackFailure=true,sendFailure=false;const sent=[],acknowledged=[];
 const count=()=>sql.prepare('SELECT count(*) n FROM mu_records').get().n;
 const offset=()=>sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-offset'").get()?.count||0;
 globalThis.fetch=async(url,init)=>{
  const method=url.split('/').at(-1),b=JSON.parse(init.body);
  if(method==='getUpdates'){assert.deepEqual(b.allowed_updates,['message','callback_query']);queue=queue.filter(u=>u.update_id>=b.offset);return Response.json({ok:true,result:queue.slice(0,b.limit)})}
  if(method==='answerCallbackQuery'){
   acknowledged.push(b.callback_query_id);
   if(ackFailure)return Response.json({ok:false,error_code:400,description:'Bad Request: query is too old and response timeout expired or query ID is invalid'},{status:400});
  }
  if(method==='sendMessage'){if(sendFailure)return Response.json({ok:false,error_code:503},{status:503});sent.push(b)}
  return Response.json({ok:true,result:{}});
 };
 const message=text=>queue.push({update_id:sequence++,message:{chat:{id:111,type:'private'},from:{id:111},text,date:Math.floor(Date.now()/1000)-60}});
 const button=(data,chat=111)=>queue.push({update_id:sequence++,callback_query:{id:'cb-'+sequence,from:{id:chat},message:{chat:{id:chat,type:'private'}},data}});
 const draft=()=>sql.prepare("SELECT * FROM mu_telegram_drafts WHERE user_id='test-a' AND editing=0 ORDER BY expires DESC LIMIT 1").get();
 message('فردا ساعت ۶ عصر دکتر دارم');await runTelegramMulti(env);let d=draft();assert.ok(d);
 const parsed=JSON.parse(d.body);assert.equal(parsed.start,'18:00');assert.equal(parsed.date,key(add(today(),1)));
 assert.equal(tehranDateKey(new Date('2026-11-22T21:00:00Z')),'2026-11-23');
 assert.equal(telegramDate('2026-11-23'),'۲ آذر ۱۴۰۵');
 assert.ok(sent.at(-1).reply_markup.inline_keyboard[0][0].callback_data.endsWith(':save'));
 const preview=sent.at(-1).text;
 button(`q:${d.id}:save`);await runTelegramMulti(env);
 assert.equal(count(),1,'Expired answerCallbackQuery must not prevent event persistence');
 assert.ok(preview.includes(telegramDate(parsed.date)));assert.ok(!preview.includes(parsed.date));
 assert.ok(sent.some(m=>m.text==='در روز ثبت شد.'));
 button(`q:${d.id}:save`);await runTelegramMulti(env);assert.equal(count(),1);
 assert.equal(offset(),sequence);
 console.log('PASS expired acknowledgement: preview, save, visible success, replay, ordered offset');
 message('فردا ساعت ۶ عصر ویرایش آزمایشی');await runTelegramMulti(env);d=draft();
 button(`q:${d.id}:edit`);await runTelegramMulti(env);
 assert.equal(sql.prepare('SELECT editing FROM mu_telegram_drafts WHERE id=?').get(d.id).editing,1);
 message('فردا ساعت ۷ عصر ویرایش نهایی');await runTelegramMulti(env);
 assert.equal(JSON.parse(draft().body).start,'19:00');
 button(`q:${d.id}:cancel`);await runTelegramMulti(env);
 assert.equal(sql.prepare('SELECT id FROM mu_telegram_drafts WHERE id=?').get(d.id),undefined);
 button('b:menu');await runTelegramMulti(env);assert.ok(sent.at(-1).reply_markup.keyboard);
 console.log('PASS expired acknowledgement: edit, revised preview, cancel and assistant back button');
 message('فردا ساعت ۶ عصر خطای ذخیره');await runTelegramMulti(env);d=draft();
 const before=count(),beforeOffset=offset(),beforePoll=sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-last-poll'").get().count;
 failSave=true;button(`q:${d.id}:save`);await runTelegramMulti(env);
 assert.equal(count(),before);assert.ok(draft(),'D1 failure must roll back draft deletion');assert.equal(offset(),beforeOffset);
 assert.equal(sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-last-poll-error'").get().count,500);
 assert.equal(sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-last-poll'").get().count,beforePoll);
 failSave=false;await runTelegramMulti(env);assert.equal(count(),before+1);assert.equal(offset(),sequence);
 assert.equal(sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-last-poll-error'").get().count,0);
 console.log('PASS D1 rollback retains draft and offset, exposes failure, retry saves exactly once');
 message('فردا ساعت ۶ عصر خصوصی');await runTelegramMulti(env);d=draft();
 button(`q:${d.id}:save`,222);await runTelegramMulti(env);assert.equal(count(),before+1);assert.ok(draft());
 sql.prepare('UPDATE mu_telegram_drafts SET expires=0 WHERE id=?').run(d.id);
 button(`q:${d.id}:save`);await runTelegramMulti(env);assert.equal(count(),before+1);
 console.log('PASS foreign-owner and expired draft callbacks cannot write records');
 const session='a'.repeat(64);sql.prepare('INSERT INTO mu_sessions VALUES(?,?,?)').run(await digest(session),'test-a',Date.now()+60000);
 // Use the same authenticated calendar handler as the web app.
 const response=await dataRequest(new Request(env.APP_ORIGIN+'/api/calendar',{headers:{Cookie:sessionCookie+'='+session}}),env);
 assert.equal(response.status,200);const calendar=await response.json();
 assert.ok(calendar.events.some(e=>e.start==='18:00'&&e.title.includes('دکتر')),'saved Telegram event appears in calendar API');
 console.log('PASS authenticated calendar API reads the saved event with correct ownership');
 const telegramFetch=globalThis.fetch;
 let hookUrl=env.APP_ORIGIN+'/api/telegram/webhook', upstream='ok';
 globalThis.fetch=async(url,init)=>{
  assert.equal(init.redirect,'manual');
  if(upstream==='network')throw new TypeError('Network connection failed');
  if(upstream==='redirect')return new Response(null,{status:302,headers:{Location:'https://redirect.test'}});
  if(url.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:hookUrl}});
  if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'synthetic_bot'}});
  return telegramFetch(url,init);
 };
 const telegramAction=action=>telegramRequestMulti(new Request(env.APP_ORIGIN+'/api/telegram',{
  method:'POST',headers:{Cookie:sessionCookie+'='+session,Origin:env.APP_ORIGIN,'Content-Type':'application/json'},
  body:JSON.stringify({action})
 }),env);
 let connectResponse=await telegramAction('connect');
 assert.equal(connectResponse.status,503);
 assert.equal((await connectResponse.json()).code,'TELEGRAM_TRANSPORT_NOT_READY');
 assert.equal(sql.prepare("SELECT link_hash FROM mu_telegram WHERE user_id='test-a'").get().link_hash,null);
 upstream='network';
 const testResponse=await telegramAction('test');
 assert.equal(testResponse.status,502);
 assert.equal((await testResponse.json()).code,'TELEGRAM_NETWORK_ERROR');
 upstream='redirect';
 assert.equal((await telegramAction('test')).status,502);
 upstream='ok';
 hookUrl='https://foreign.test/api/telegram/webhook';
 assert.equal((await telegramAction('connect')).status,409);
 hookUrl='';
 connectResponse=await telegramAction('connect');
 assert.equal(connectResponse.status,200);
 assert.match((await connectResponse.json()).url,/^https:\/\/t\.me\/synthetic_bot\?start=[a-f0-9]{64}$/);
 globalThis.fetch=telegramFetch;
 console.log('PASS Telegram link requires matching transport and provider errors do not report a successful test send');
 message('فردا ساعت ۶ عصر پاسخ ناموفق');await runTelegramMulti(env);d=draft();
 const beforeReplyFailure=count(),replyOffset=offset();
 sendFailure=true;button(`q:${d.id}:save`);await runTelegramMulti(env);
 assert.equal(count(),beforeReplyFailure+1);assert.equal(offset(),replyOffset);
 assert.equal(sql.prepare("SELECT count FROM mu_limits WHERE key='telegram-last-poll-error'").get().count,503);
 sendFailure=false;await runTelegramMulti(env);assert.equal(count(),beforeReplyFailure+1);assert.equal(offset(),sequence);
 assert.match(sent.at(-1).text,/قبلاً ثبت/);
 console.log('PASS response delivery failure retries without duplicating a committed event');
 const transport=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{if(url.endsWith('/answerCallbackQuery'))throw new TypeError('synthetic network failure');return transport(url,init)};
 button('b:menu');await runTelegramMulti(env);assert.equal(offset(),sequence);assert.ok(sent.at(-1).reply_markup.keyboard);
 globalThis.fetch=transport;
 console.log('PASS acknowledgement network failure does not block an authorized button');

} finally {globalThis.fetch=originalFetch;sql.close();rmSync(temp,{recursive:true,force:true})}
