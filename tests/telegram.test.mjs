import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';import ts from 'typescript';import assert from 'node:assert/strict';import{readFileSync,writeFileSync,mkdtempSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{spawnSync}from'node:child_process';
const dir=mkdtempSync(tmpdir()+'/rooz-telegram-');
try{
for(const name of ['calendar','features','internal-auth','staging-integration-mode','telegram']){let s=readFileSync(`lib/${name}.ts`,'utf8').replace(/from '(\.\/[\w-]+)'/g,"from '$1.mjs'");writeFileSync(`${dir}/${name}.mjs`,ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText)}
const {dueReminders,telegramRequest,runTelegram,nextPartnerEvent}=await import(pathToFileURL(`${dir}/telegram.mjs`).href);
const now=Date.parse('2026-11-18T18:15:00+03:30');
const event={id:'a',owner_id:'internal:raman',title:'Private',date:'2026-11-18',start:'18:30',end:'19:00',reminder_minutes:15,repeat_rule:'none',visibility:'busy',shared:0};
assert.equal(nextPartnerEvent([event],now).id,'a');assert.equal(nextPartnerEvent([event],now+3600000),undefined);assert.equal(nextPartnerEvent([{...event,invitation_status:'declined'}],now),undefined);assert.equal(dueReminders([event],now).length,1);assert.equal(dueReminders([{...event,reminder_minutes:0}],now).length,0);assert.equal(dueReminders([{...event,invitation_status:'declined'}],now).length,0);assert.equal(dueReminders([event],now+20*60000).length,0);assert.equal(dueReminders([{...event,date:'2026-11-11',repeat_rule:'weekly',repeat_until:'2026-12-01'}],now).length,1);
assert.equal((await telegramRequest(new Request('https://raman.life/api/telegram'),{})).status,401);
const sqlite=new DatabaseSync(':memory:');
function sql(query,args=[]){const statement=sqlite.prepare(query);if(statement.columns().length)return {results:statement.all(...args),meta:{changes:0}};const result=statement.run(...args);return {results:[],meta:{changes:Number(result.changes)}}}
for(const q of readFileSync('tests/fixtures/legacy-telegram.sql','utf8').split(';').filter(x=>x.trim()))sql(q);
sql('CREATE TABLE events(id TEXT,owner_id TEXT,title TEXT,date TEXT,start TEXT,end TEXT,reminder_minutes INTEGER,repeat_rule TEXT,visibility TEXT,shared INTEGER)');sql('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?)',Object.values(event));sql('INSERT INTO telegram_accounts VALUES(?,?)',['internal:raman','1']);sql('INSERT INTO telegram_accounts VALUES(?,?)',['internal:baran','2']);
const db={async batch(statements){const out=[];for(const q of statements)out.push(await q.run());return out},prepare(q){let a=[];return{bind(...v){a=v;return this},async run(){return sql(q,a)},async all(){return sql(q,a)},async first(){return sql(q,a).results[0]||null}}}};
let sent=[];globalThis.fetch=async(url,init)=>{const b=JSON.parse(init.body);if(url.endsWith('/sendMessage'))sent.push(b);return Response.json({ok:true,result:url.endsWith('/getUpdates')?[]:{message_id:1}})};
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now);assert.ok(sent[0].text.includes('۱۴۰۵'));assert.ok(!sent[0].text.includes('2026-'));await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+60000);assert.equal(sent.length,1);assert.equal(sent[0].chat_id,'1');console.log('PASS: timing, disabled/declined, recurrence, unauthenticated rejection, privacy and duplicate suppression');
sql('CREATE TABLE members(id TEXT PRIMARY KEY,name TEXT)');
sql('INSERT INTO members VALUES(?,?)',['internal:baran','باران عزیز']);
const telegramModule=await import(pathToFileURL(dir+'/telegram.mjs').href);
assert.equal(await telegramModule.telegramDisplayName(db,'internal:baran'),'باران عزیز');
assert.equal(telegramModule.telegramDate('2026-11-19'),'۲۸ آبان ۱۴۰۵');

sql('INSERT INTO personal_tasks(id,owner_id,title,remind_at,reminder_count,interval_minutes) VALUES(?,?,?,?,?,?)',['personal-1','internal:raman','Personal secret',new Date(now+600000).toISOString(),3,15]);
sent=[];
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+600000);
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+660000);
assert.equal(sent.length,1);assert.equal(sent[0].chat_id,'1');
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+1500000);
assert.equal(sent.length,2);
sql('UPDATE personal_tasks SET done=1 WHERE id=?',['personal-1']);
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+2400000);
assert.equal(sent.length,2);
console.log('PASS: private task destination, repeat count, duplicate suppression and stop on completion');
const token='a'.repeat(64),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
sql('INSERT INTO telegram_links VALUES(?,?,?)',['internal:raman',hash,Date.now()+600000]);
let confirmations=[];globalThis.fetch=async(url,init)=>{const b=JSON.parse(init.body);if(url.endsWith('/sendMessage'))confirmations.push(b.text);return Response.json({ok:true,result:url.endsWith('/getUpdates')?[{update_id:4,message:{chat:{id:77,type:'private'},from:{id:77},text:'/start '+token}}]:{message_id:1}})};
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+120000);
assert.equal(sql('SELECT chat_id FROM telegram_accounts WHERE user_id=?',['internal:raman']).results[0].chat_id,'77');assert.equal(sql('SELECT * FROM telegram_links').results.length,0);assert.ok(confirmations.some(t=>t.includes('موفقیت')));
await runTelegram({DB:db,TELEGRAM_BOT_TOKEN:'test'},now+180000);assert.ok(confirmations.some(t=>t.includes('منقضی')));console.log('PASS: private chat connection, one-time token and replay rejection');
}finally{rmSync(dir,{recursive:true,force:true})}
