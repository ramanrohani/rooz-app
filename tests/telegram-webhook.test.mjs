import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {coverageSource} from './helpers/coverage.mjs';

const temp=mkdtempSync(tmpdir()+'/rooz-webhook-'),originalFetch=globalThis.fetch,sql=new DatabaseSync(':memory:');
try{
 // Keep the synthetic split-module harness aligned with the real Worker import.
 writeFileSync(temp+'/telegram-undo-schema.mjs',readFileSync('lib/telegram-undo-schema.mjs'));
 for(const name of ['cycle-processing','telegram-event-privacy','calendar','features','internal-auth','telegram','staging-integration-mode','multiuser-auth','multiuser-data','onboarding','appearance','telegram-quick','telegram-assistant','multiuser-telegram','notifications','event-reminders','campaigns','telegram-webhook','period-cycle','cycle-reminders','goal-reminders','staging-monitoring']){
  const source=readFileSync('lib/'+name+'.ts','utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'").replace(/import\('(\.\/[\w-]+)'\)/g,"import('$1.mjs')");
  writeFileSync(temp+'/'+name+'.mjs',process.env.NODE_V8_COVERAGE?coverageSource(source,'lib/'+name+'.ts'):ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 for(const name of ['0001_multiuser.sql','0002_signup_wizard.sql','0003_telegram_drafts.sql','0004_period_cycles.sql','0007_smart_goals.sql','0009_telegram_webhook_updates.sql'])sql.exec(readFileSync('staging-migrations/'+name,'utf8'));
 let failClaim=false,holdSend=null,failSend=false,pollQueue=null;
 const order=[],sent=[];
 const db={prepare(query){let params=[];return{bind(...args){params=args;return this},async first(){if(failClaim&&query.startsWith('INSERT INTO mu_telegram_updates'))throw Error('synthetic D1 failure');const value=sql.prepare(query).get(...params)||null;if(query.includes('JOIN mu_users')&&query.includes('chat_id=?'))order.push('account');return value},async all(){return{results:sql.prepare(query).all(...params)}},async run(){const r=sql.prepare(query).run(...params);return{meta:{changes:Number(r.changes)}}}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 const {telegramWebhook}=await import(pathToFileURL(temp+'/telegram-webhook.mjs').href);
 const {runTelegramMulti}=await import(pathToFileURL(temp+'/multiuser-telegram.mjs').href);
 const env={DB:db,APP_ENV:'staging',AUTH_MODE:'multiuser',APP_ORIGIN:'https://therealraman.shop',TELEGRAM_BOT_TOKEN:'synthetic',TELEGRAM_WEBHOOK_SECRET:'synthetic-secret'};
 sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run('test-a','a@example.test','تست','unused');
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run('test-a');
 sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run('test-a','test-a');
 sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run('test-a','111');
 globalThis.fetch=async(url,init)=>{
  const method=url.split('/').at(-1),body=JSON.parse(init.body);
  if(method==='getUpdates'){
   if(!pollQueue)throw Error('Polling must be disabled after cutover');
   return Response.json({ok:true,result:pollQueue.filter(u=>u.update_id>=body.offset)});
  }
  if(method==='answerCallbackQuery'){order.push('ack');return Response.json({ok:true,result:true})}
  if(method==='sendMessage'){if(failSend)return Response.json({ok:false,error_code:503},{status:503});sent.push(body);if(holdSend)await holdSend;return Response.json({ok:true,result:{}})}
  return Response.json({ok:true,result:{}});
 };
 const request=(update,secret='synthetic-secret')=>new Request(env.APP_ORIGIN+'/api/telegram/webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(update)});
 const message=(id,text)=>({update_id:id,message:{chat:{id:111,type:'private'},from:{id:111},text,date:Math.floor(Date.now()/1000)}});
 const button=(id,data)=>({update_id:id,callback_query:{id:'cb-'+id,from:{id:111},message:{chat:{id:111,type:'private'}},data}});
 assert.equal((await telegramWebhook(request(message(1,'/start'),'wrong'),env)).status,403);
 const oversized=new Request(env.APP_ORIGIN+'/api/telegram/webhook',{method:'POST',
  headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':'synthetic-secret'},
  body:JSON.stringify({update_id:99,padding:' '.repeat(1048576)}),
 });
 assert.equal((await telegramWebhook(oversized,env)).status,413);
 assert.equal((await telegramWebhook(request(message(1,'/start')),env)).status,503,'Inactive endpoint must not consume updates');
 sql.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-webhook-active',1,0)").run();
 assert.equal((await telegramWebhook(request(message(1,'/start')),env)).status,200);
 assert.equal(sent.length,1);
 assert.equal((await telegramWebhook(request({update_id:4,message:{chat:{id:222,type:'private'},from:{id:222},text:'/start',date:Math.floor(Date.now()/1000)}}),env)).status,200);
 assert.ok(sent.some(item=>item.chat_id===222&&item.text.includes('وصل کن')),'Unlinked /start must answer with connection guidance');
 assert.equal((await telegramWebhook(request(message(1,'/start')),env)).status,200);
 assert.equal(sent.length,2,'Same update must be durably deduplicated');
 order.length=0;
 assert.equal((await telegramWebhook(request(button(2,'b:menu')),env)).status,200);
 assert.ok(order.indexOf('ack')>=0&&order.indexOf('ack')<order.indexOf('account'),'Callback acknowledgement starts before account D1 lookup');
 assert.equal((await telegramWebhook(request(button(2,'b:menu')),env)).status,200);
 assert.equal(order.filter(x=>x==='account').length,1,'Duplicate update must not repeat handler');
 await runTelegramMulti(env);
 failClaim=true;
 assert.equal((await telegramWebhook(request(message(3,'/start')),env)).status,503);
 failClaim=false;
 assert.equal((await telegramWebhook(request(message(3,'/start')),env)).status,200,'D1 outage must leave update retryable');
 sql.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-offset',10,0)").run();
 const before=sent.length;
 assert.equal((await telegramWebhook(request(message(9,'/start')),env)).status,200);
 assert.equal(sent.length,before,'Polling checkpoint must suppress cutover replay');
 sql.prepare("UPDATE mu_limits SET count=0 WHERE key='telegram-offset'").run();
 let release;
 holdSend=new Promise(resolve=>{release=resolve});
 const first=telegramWebhook(request(message(11,'/start')),env);
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal((await telegramWebhook(request(message(11,'/start')),env)).status,503,'Concurrent retry must not acknowledge while processing');
 release();holdSend=null;
 assert.equal((await first).status,200);
 assert.equal((await telegramWebhook(request(message(11,'/start')),env)).status,200);
 const records=()=>sql.prepare("SELECT count(*) n FROM mu_records WHERE kind='events'").get().n;
 assert.equal((await telegramWebhook(request(message(20,'فردا ساعت ۶ عصر دکتر دارم')),env)).status,200);
 const draft=sql.prepare("SELECT id FROM mu_telegram_drafts WHERE user_id='test-a' AND editing=0 ORDER BY expires DESC LIMIT 1").get();
 assert.ok(draft,'Quick event preview must persist a draft');
 failSend=true;
 assert.equal((await telegramWebhook(request(button(21,`q:${draft.id}:save`)),env)).status,503,'Response failure must keep update retryable');
 assert.equal(records(),1,'Calendar save may commit before Telegram reply fails');
 failSend=false;
 assert.equal((await telegramWebhook(request(button(21,`q:${draft.id}:save`)),env)).status,200);
 assert.equal((await telegramWebhook(request(button(22,`q:${draft.id}:save`)),env)).status,200);
 assert.equal(records(),1,'Retry and repeated button press must not create duplicate event');
 assert.equal(sql.prepare('SELECT status FROM mu_telegram_updates WHERE update_id=21').get().status,'done');
 sql.prepare("UPDATE mu_limits SET count=0 WHERE key='telegram-webhook-active'").run();
 pollQueue=[message(20,'فردا ساعت ۶ عصر دکتر دارم')];
 await runTelegramMulti(env);
 assert.equal(records(),1,'Rollback polling must skip webhook-completed updates');
 console.log('PASS webhook secret, inactive guard, durable dedup, early callback ack, Cron gate, D1 retry, polling checkpoint, concurrency, quick event retry, rollback replay');
}finally{globalThis.fetch=originalFetch;sql.close();rmSync(temp,{recursive:true,force:true})}
