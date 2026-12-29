import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {database} from './helpers/d1.mjs';

const {outputFiles}=await build({
 stdin:{contents:"export * from './lib/telegram-quick'; export * from './lib/telegram-assistant'; export {today,add,key} from './lib/calendar';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false,
});
const {telegramQuickUpdate,telegramAssistantUpdate,today,add,key}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

function setup(t){
 const {sql,db}=database();t.after(()=>sql.close());
 // The helper runs migrations in memory; model D1's separate bookkeeping here.
 sql.exec('CREATE TABLE d1_migrations(name TEXT)');
 sql.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run('0022_telegram_quick_undo_optional.sql');
 for(const [user,chat] of [['a','101'],['b','102']]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(user,user+'@example.test',user,'synthetic');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run('space-'+user);
  sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").run(user,'space-'+user);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(user,chat);
 }
 const env={DB:db},sent=[];
 const send=async(method,payload)=>{if(method==='sendMessage')sent.push(payload);return{}};
 const incoming=async update=>{if(!await telegramAssistantUpdate(env,update,send))await telegramQuickUpdate(env,update,send)};
 const msg=(text,id=101)=>incoming({message:{chat:{id,type:'private'},from:{id},text}});
 const press=(data,id=101)=>incoming({callback_query:{id:'fixture',from:{id},message:{chat:{id,type:'private'}},data}});
 const last=()=>sent.at(-1);
 const buttons=()=>last()?.reply_markup?.inline_keyboard?.flat()??[];
 const choose=async(i=0,id=101)=>{assert.ok(buttons()[i]);await press(buttons()[i].callback_data,id)};
 const rows=()=>sql.prepare("SELECT id,owner_id,revision,body FROM mu_records WHERE kind='events' ORDER BY updated,id").all().map(row=>({...row,body:JSON.parse(row.body)}));
 const save=async(title='معاینه ورزشی',id=101)=>{await msg('فردا ساعت ۱۷ '+title,id);await choose(0,id)};
 const latestPreview=(user='a')=>sql.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=? AND editing IN (0,7) ORDER BY expires DESC,rowid DESC LIMIT 1').get(user);
 return{sql,msg,press,last,buttons,choose,rows,save,latestPreview};
}

test('preview corrections preserve title, date, duration and reminder unless explicitly changed; old confirmations are retired',async t=>{
 const f=setup(t);
 await f.msg('فردا ساعت ۱۷ تا ۱۹ دندون‌پزشکی دارم، ۳۰ دقیقه قبل یادم بنداز');
 const first=JSON.parse(f.latestPreview().body),old=f.buttons()[0].callback_data;
 await f.msg('نه، ساعت ۶');
 assert.match(f.last().text,/صبح است یا شب/);assert.equal(f.latestPreview().editing,7);
 await f.press(old);assert.equal(f.rows().length,0);
 await f.msg('عصر');
 const changed=JSON.parse(f.latestPreview().body),beforeDay=f.buttons()[0].callback_data;
 assert.equal(changed.date,first.date);assert.equal(changed.title,first.title);
 assert.equal(changed.reminder_minutes,30);assert.equal(changed.start,'18:00');assert.equal(changed.end,'20:00');
 await f.msg('بندازش پس‌فردا');
 const shifted=JSON.parse(f.latestPreview().body);
 assert.deepEqual(shifted,{...changed,date:key(add(today(),2))});
 assert.match(f.last().text,/۱۸:۰۰ تا ۲۰:۰۰/);
 const newest=f.buttons()[0].callback_data;
 await f.press(beforeDay);assert.equal(f.rows().length,0);
 await f.press(newest);await f.press(newest);
 assert.equal(f.rows().length,1);const record=f.rows()[0];
 await f.msg('نه، ساعت ۷ عصر');assert.deepEqual(f.rows()[0],record);
});
test('date clarification, expiry and scope of corrections',async t=>{
 const f=setup(t);
 await f.msg('فردا ساعت ۱۷ جلسه');
 await f.msg('نه، ساعت ۸ شب',102);
 assert.equal(JSON.parse(f.latestPreview('a').body).start,'17:00');
 assert.equal(f.latestPreview('b'),undefined);
 await f.msg('بندازش');
 assert.match(f.last().text,/برای چه روزی/);
 await f.msg('پس‌فردا');
 assert.equal(JSON.parse(f.latestPreview().body).start,'17:00');
 await f.msg('نه، ساعت ۹');
 await f.choose(); // Cancel the clarification, not the event record.
 await f.msg('شب');
 assert.equal(f.latestPreview(),undefined);assert.equal(f.rows().length,0);
 await f.msg('فردا ساعت ۱۸ جلسه');
 f.sql.prepare('UPDATE mu_telegram_drafts SET expires=? WHERE id=?').run(Date.now()-1,f.latestPreview().id);
 await f.msg('نه، ساعت ۸ شب');
 assert.match(f.last().text,/پیش‌نمایش/);
 assert.equal(JSON.parse(f.latestPreview().body).start,'18:00');
});
test('undo button and typed request identify, explicitly confirm and remove only that owner last event, once',async t=>{
 const f=setup(t);
 await f.save('جلسهٔ اول');
 await f.save('جلسهٔ دوم');
 assert.equal(f.rows().length,2);
 const offer=f.buttons()[0].callback_data;
 assert.equal(f.buttons()[0].text,'لغو ثبت آخر');
 await f.press(offer,102);assert.equal(f.rows().length,2);
 await f.msg('لغو ثبت آخر');
 assert.match(f.last().text,/جلسهٔ دوم/);assert.equal(f.rows().length,2);
 const yes=f.buttons()[0].callback_data;
 await f.press(yes,102);assert.equal(f.rows().length,2);
 await f.press(yes);await f.press(yes);
 assert.deepEqual(f.rows().map(e=>e.body.title),['جلسهٔ اول']);
});
test('undo cannot act after cancellation, expiration, an edit or a newer save',async t=>{
 const f=setup(t);
 await f.save('لغو تایید');await f.choose();
 const nope=f.buttons()[1].callback_data,oldYes=f.buttons()[0].callback_data;
 await f.press(nope);await f.press(oldYes);assert.equal(f.rows().length,1);
 await f.save('مهلت کوتاه');await f.choose();
 const expired=f.buttons()[0].callback_data;
 f.sql.prepare('UPDATE mu_telegram_drafts SET expires=? WHERE editing=9').run(Date.now()-1);
 await f.press(expired);assert.equal(f.rows().length,2);
 await f.save('ویرایش مستقل');await f.choose();
 const edited=f.buttons()[0].callback_data;
 f.sql.prepare("UPDATE mu_records SET revision=revision+1 WHERE json_extract(body,'$.title')='ویرایش مستقل'").run();
 await f.press(edited);assert.equal(f.rows().length,3);
 await f.save('قدیمی تر');await f.choose();
 const older=f.buttons()[0].callback_data;
 await f.save('تازه ترین');await f.press(older);assert.equal(f.rows().length,5);
});
test('undo is local-only and is invalidated on re-link, Google connection or a shared save',async t=>{
 const f=setup(t);
 await f.save('قبل از وصل مجدد');await f.choose();
 const rebind=f.buttons()[0].callback_data;
 f.sql.prepare("UPDATE mu_telegram SET chat_id='101' WHERE user_id='a'").run();
 await f.press(rebind);assert.equal(f.rows().length,1);
 await f.save('قبل از اتصال گوگل');await f.choose();
 const beforeGoogle=f.buttons()[0].callback_data;
 f.sql.prepare("INSERT INTO mu_gcal_connections(id,user_id,access_token_enc,refresh_token_enc,token_expires_at,granted_scopes,connected_at,updated_at) VALUES('gcal','a','synthetic','synthetic',1,'[]',1,1)").run();
 await f.press(beforeGoogle);assert.equal(f.rows().length,2);
 await f.save('با حساب گوگل');assert.equal(f.buttons().length,0);
 f.sql.prepare("DELETE FROM mu_gcal_connections WHERE user_id='a'").run();
 f.sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES('couple','couple')").run();
 f.sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES('a','couple','couple'),('b','couple','couple')").run();
 await f.save('پیش از رویداد مشترک');
 const lastOffer=f.buttons()[0].callback_data;
 await f.msg('فردا ساعت ۱۸ برنامه دونفره');
 const setShared=f.buttons().find(b=>b.callback_data.endsWith(':shared'));
 assert.ok(setShared);await f.press(setShared.callback_data);await f.choose();
 await f.press(lastOffer);assert.equal(f.rows().length,5);
 assert.equal(f.rows().filter(e=>e.body.shared).length,1);
});
test('without every optional trigger the save still succeeds but Undo is not offered',async t=>{
 const f=setup(t);
 f.sql.exec('DROP TRIGGER mu_quick_undo_gcal');
 await f.save();
 assert.equal(f.rows().length,1);assert.equal(f.buttons().length,0);
 await f.msg('لغو ثبت آخر');assert.equal(f.rows().length,1);
 assert.match(f.last().text,/دیگر قابل لغو نیست/);
});

test('correction prefixes handle long whitespace and delimiter runs without changing the saved draft contract',async t=>{
 const f=setup(t);
 await f.msg('فردا ساعت ۱۷ جلسه');
 const first=JSON.parse(f.latestPreview().body);
 await f.msg('تاریخش'+' '.repeat(4000)+'： پس‌فردا');
 const shifted=JSON.parse(f.latestPreview().body);
 assert.deepEqual(shifted,{...first,date:key(add(today(),2))});
 await f.msg('ساعتش：'+'،'.repeat(4000)+' ۱۹:۰۰');
 const changed=JSON.parse(f.latestPreview().body);
 assert.deepEqual(changed,{...shifted,start:'19:00',end:'20:00'});
 await f.msg('نه'+'،'.repeat(4000)+' ساعت ۸ شب');
 assert.deepEqual(JSON.parse(f.latestPreview().body),{...changed,start:'20:00',end:'21:00'});
 assert.equal(f.rows().length,0,'preview corrections do not save an event');
});
