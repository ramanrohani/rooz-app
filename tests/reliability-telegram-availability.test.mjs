import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';
const {telegramAssistantUpdate,today,add,key}=await importTestBundle("export {telegramAssistantUpdate} from './lib/telegram-assistant';export {today,add,key} from './lib/calendar';");

const unavailable='امکان بررسی کامل زمان‌های آزاد نیست. زمان آزاد را از روی این پاسخ قطعی در نظر نگیر.';
const base=today(),first=key(base),tomorrow=key(add(base,1)),old=key(add(base,-400));
const week='این هفته چه روزی سرم خلوته؟',common='فردا با پارتنرم وقت آزاد داریم؟';

function fixture(t){
 const {sql,db}=database();t.after(()=>sql.close());
 for(const user of ['a','b','c']){
  sql.prepare('INSERT INTO mu_users (id,email,name,password,verified) VALUES(?,?,?,?,1)').run(user,user+'@example.test',user,'fixture');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run('solo-'+user);
  sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").run(user,'solo-'+user);
 }
 sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('pair','couple')").run();
 for(const user of ['a','b'])sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,'pair','couple')").run(user);
 sql.prepare("INSERT INTO mu_telegram(user_id,chat_id) VALUES('a','101')").run();
 let serial=0;const sent=[];
 const row=(fields={},owner='a',space='solo-'+owner,updated=0)=>{
  const id='synthetic-'+(++serial);
  sql.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'events',?,?)").run(id,space,owner,JSON.stringify({title:'Private fixture',date:tomorrow,start:'06:00',end:'24:00',visibility:'busy',shared:0,repeat_rule:'none',...fields}),updated);
 };
 const ask=async text=>{
  sent.length=0;
  const handled=await telegramAssistantUpdate({DB:db},{message:{chat:{id:101,type:'private'},from:{id:101},text}},async(method,payload)=>{sent.push({method,payload});return {}});
  assert.equal(handled,true);
  assert.equal(sent.length,1);assert.equal(sent[0].method,'sendMessage');
  assert.doesNotMatch(sent[0].payload.text,/Private fixture/);
  return sent[0].payload.text;
 };
 return {sql,db,row,ask};
}
test('least-busy week ignores unrelated historical events, but retains a current ordinary event',async t=>{
 const f=fixture(t);
 for(let i=0;i<201;i++)f.row({date:old},'a','solo-a',100+i);
 f.row({date:first});
 const answer=await f.ask(week);
 assert.match(answer,/^خلوت‌ترین روزهای این هفته:/);
 assert.ok(!answer.includes(first),'busy first day cannot be reported as equally free');
 assert.ok(answer.includes(tomorrow));
});
test('common availability retains a recurring event and multi-day overlap despite older irrelevant rows',async t=>{
 const f=fixture(t);
 for(let i=0;i<251;i++)f.row({date:old},'b','solo-b',100+i);
 f.row({date:key(add(base,-13)),repeat_rule:'weekly',repeat_until:tomorrow},'b');
 assert.equal(await f.ask(common),'برای این روز وقت آزاد مشترک پیدا نشد.');
 f.sql.prepare("DELETE FROM mu_records WHERE json_extract(body,'$.repeat_rule')='weekly'").run();
 f.row({date:key(add(base,-1)),end_date:tomorrow,end_time_final:'24:00'},'b');
 assert.equal(await f.ask(common),'برای این روز وقت آزاد مشترک پیدا نشد.');
});
for(const [label,query,cap,day] of [['least-busy',week,200,first],['common',common,250,tomorrow]])test(label+' query returns unavailable on candidate overflow, not a partial answer',async t=>{
 const f=fixture(t);
 for(let i=0;i<cap;i++)f.row({date:day},'a','solo-a',i);
 assert.notEqual(await f.ask(query),unavailable,'exact cap is complete');
 f.row({date:day});
 assert.equal(await f.ask(query),unavailable);
});
test('an old unsupported recurrence is unavailable only within the original authorized scope and policy',async t=>{
 const f=fixture(t);
 f.row({date:old,recurrence_unsupported:true},'c');
 f.row({date:old,recurrence_unsupported:true,external_source:'google'},'b');
 f.row({date:old,recurrence_unsupported:true,transparency:'transparent'},'b');
 f.row({date:old,recurrence_unsupported:true,invitation_status:'declined'},'a');
 assert.match(await f.ask(common),/^زمان‌های آزاد مشترک/);
 assert.match(await f.ask(week),/^خلوت‌ترین روزهای این هفته/);
 f.row({date:old,recurrence_unsupported:true},'b');
 assert.equal(await f.ask(common),unavailable);
 assert.match(await f.ask(week),/^خلوت‌ترین روزهای این هفته/,'partner must not affect personal answer');
 f.row({date:old,recurrence_unsupported:true},'a');
 assert.equal(await f.ask(week),unavailable);
});
test('expired simple recurrence and events beginning after the requested range do not consume cap',async t=>{
 const f=fixture(t);
 for(let i=0;i<=250;i++)f.row({date:old,repeat_rule:'daily',repeat_until:key(add(base,-3))},'b');
 for(let i=0;i<=250;i++)f.row({date:key(add(base,20))},'b');
 assert.match(await f.ask(common),/^زمان‌های آزاد مشترک/);
});

test('an unavailable calendar read gives only a generic availability error',async t=>{
 const f=fixture(t),prepare=f.db.prepare;
 f.db.prepare=query=>{
  if(query.includes('ORDER BY r.updated DESC LIMIT ?')&&query.includes("r.kind='events'"))throw Error('synthetic read time out');
  return prepare(query);
 };
 assert.equal(await f.ask(week),unavailable);
 assert.equal(await f.ask(common),unavailable);
});
