import assert from 'node:assert/strict';
import {test} from 'node:test';
import {database} from './helpers/d1.mjs';
import {importTestBundle} from './helpers/coverage.mjs';

const api=await importTestBundle("export * from './lib/telegram-quick';export * from './lib/telegram-assistant';");
const migration='0022_telegram_quick_undo_optional.sql';
const names=['mu_quick_undo_unlink','mu_quick_undo_relink','mu_quick_undo_gcal','mu_quick_undo_suspend'];
function fixture(t,{receipt=true}={}){
 const {sql,db}=database();
 t.after(()=>sql.close());
 // Isolated fixture intentionally permits duplicate receipts to test rejection.
 sql.exec('DROP TABLE IF EXISTS d1_migrations; CREATE TABLE d1_migrations(name TEXT)');
 if(receipt)sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(migration);
 for(const [id,chat] of [['a','101'],['b','102']]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(id,id+'@example.test',id,'synthetic');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run(id);
  sql.prepare("INSERT INTO mu_members VALUES(?,?,'solo')").run(id,id);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(id,chat);
 }
 // No Telegram API or other network requests are allowed; every send is recorded.
 const saved=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('No external transport is permitted by this fixture')};
 t.after(()=>{globalThis.fetch=saved});
 const env={DB:db,APP_ENV:'staging',TELEGRAM_BOT_TOKEN:'synthetic-only'},sent=[];
 const send=async(method,body)=>{if(method==='sendMessage')sent.push(body);return{ok:true}};
 const update=async value=>{if(!await api.telegramAssistantUpdate(env,value,send))await api.telegramQuickUpdate(env,value,send)};
 const msg=(text,id=101)=>update({message:{text,chat:{id,type:'private'},from:{id}}});
 const press=(data,id=101)=>update({callback_query:{data,id:'fixture',from:{id},message:{chat:{id,type:'private'}}}});
 const buttons=()=>sent.at(-1)?.reply_markup?.inline_keyboard?.flat()??[];
 const undo=()=>buttons().find(b=>b.callback_data?.endsWith(':undo'));
 const rows=()=>sql.prepare("SELECT id,owner_id,revision,body FROM mu_records WHERE kind='events' ORDER BY id").all();
 const save=async(title='جلسهٔ آزمایشی',id=101)=>{
  await msg('فردا ساعت ۱۷ '+title,id);
  const button=buttons().find(b=>b.callback_data?.endsWith(':save'));
  assert.ok(button,'ordinary preview should still offer save');
  await press(button.callback_data,id);
 };
 const tamper=(kind)=>{
  assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name IN (?,?,?,?)").get(...names).n,4,'fixture begins with four actual checked-in triggers');
  if(kind==='wrong-target'){
   sql.exec("DROP TRIGGER mu_quick_undo_unlink; CREATE TRIGGER mu_quick_undo_unlink AFTER DELETE ON mu_users BEGIN SELECT 1; END;");
  }else if(kind==='same-name'){
   sql.exec("DROP TRIGGER mu_quick_undo_relink; CREATE TRIGGER mu_quick_undo_relink AFTER UPDATE OF chat_id ON mu_telegram BEGIN SELECT 1; END;");
  }else if(kind==='missing-trigger'){
   sql.exec("DROP TRIGGER mu_quick_undo_gcal");
  }else if(kind==='missing-receipt'){
   sql.prepare('DELETE FROM d1_migrations WHERE name=?').run(migration);
  }else if(kind==='unreadable-receipt-table'){
   sql.exec('DROP TABLE d1_migrations');
  }else if(kind==='duplicate-receipt'){
   sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(migration);
  }else throw Error('unknown variant');
 };
 return {sql,save,press,msg,undo,rows,buttons,tamper};
}
test('with actual 0022 schema and exactly one receipt, ordinary save offers Undo and valid confirmation removes exactly the one intended event',async t=>{
 const f=fixture(t);
 await f.save();
 const offer=f.undo();assert.ok(offer,'control: safe schema enables Undo');
 const before=f.rows();assert.equal(before.length,1);
 await f.press(offer.callback_data,102);
 assert.deepEqual(f.rows(),before);
 await f.press(offer.callback_data);
 const yes=f.buttons().find(b=>b.callback_data?.endsWith(':undo_ok'));
 assert.ok(yes);
 await f.press(yes.callback_data);
 assert.equal(f.rows().length,0);
 await f.press(yes.callback_data);
 assert.equal(f.rows().length,0);
});
for(const kind of ['wrong-target','same-name','missing-trigger','missing-receipt','duplicate-receipt','unreadable-receipt-table']){
 test('not-ready schema '+kind+' still permits ordinary save with no Undo offer',async t=>{
  const f=fixture(t);
  f.tamper(kind);
  await f.save();
  assert.equal(f.rows().length,1);
  assert.equal(f.undo(),undefined);
  await f.msg('لغو ثبت آخر');
  assert.equal(f.rows().length,1);
  assert.equal(f.buttons().some(b=>b.callback_data?.includes(':undo')),false);
 });
}
for(const kind of ['same-name','missing-receipt']){
 test('schema becomes unsafe '+kind+' between offer and final confirmation; previous capability cannot delete',async t=>{
  const f=fixture(t);
  await f.save();
  const offer=f.undo();assert.ok(offer);
  await f.press(offer.callback_data);
  const yes=f.buttons().find(b=>b.callback_data?.endsWith(':undo_ok'));assert.ok(yes);
  const before=f.rows();
  f.tamper(kind);
  await f.press(yes.callback_data);
  assert.deepEqual(f.rows(),before);
  await f.press(yes.callback_data,102);
  assert.deepEqual(f.rows(),before);
 });
}
