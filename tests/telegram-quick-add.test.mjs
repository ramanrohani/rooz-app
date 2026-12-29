import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {database} from './helpers/d1.mjs';

const {outputFiles}=await build({
 stdin:{contents:"export * from './lib/telegram-quick'; export * from './lib/telegram-assistant'; export {today,add,key} from './lib/calendar';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false,
});
const {parseTelegramQuick,telegramQuickUpdate,telegramAssistantUpdate,quickQuestionState,today,add,key}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const fixed=new Date('2026-11-21T09:00:00Z');
const base=new Date('2026-11-21T12:00:00');
const parse=s=>parseTelegramQuick(s,base,fixed);
function fixture(t){
 const {sql,db}=database();t.after(()=>sql.close());
 for(const [user,chat] of [['a','101'],['b','102']]){
  sql.prepare('INSERT INTO mu_users(id,email,name,password,verified) VALUES(?,?,?,?,1)').run(user,user+'@example.test',user,'fake');
  sql.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").run('space-'+user);
  sql.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").run(user,'space-'+user);
  sql.prepare('INSERT INTO mu_telegram(user_id,chat_id) VALUES(?,?)').run(user,chat);
 }
 const env={DB:db},sent=[];
 const send=async(method,payload)=>{sent.push({method,payload});return{}};
 const incoming=async update=>{if(!await telegramAssistantUpdate(env,update,send))await telegramQuickUpdate(env,update,send)};
 const message=(text,id=101,type='private')=>incoming({message:{chat:{id,type},from:{id},text}});
 const press=(data,id=101)=>incoming({callback_query:{id:'test',from:{id},message:{chat:{id,type:'private'}},data}});
 const active=(user='a')=>sql.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=? ORDER BY expires DESC LIMIT 1').get(user);
 const last=()=>sent.filter(m=>m.method==='sendMessage').at(-1)?.payload;
 const events=()=>sql.prepare("SELECT owner_id,body FROM mu_records WHERE kind='events'").all().map(r=>({owner:r.owner_id,...JSON.parse(r.body)}));
 return{sql,sent,last,active,message,press,events};
}

test('colloquial Persian and Arabic digits, Jalali dates, and earlier formats produce a correct local draft',()=>{
 assert.deepEqual(parse('فردا ساعت ۵ عصر دندون‌پزشکی دارم').draft,{
  kind:'event',title:'دندون‌پزشکی',date:'2026-11-22',start:'17:00',end:'18:00',repeat_rule:'none',repeat_until:'',reminder_minutes:0,
 });
 assert.equal(parse('دندون‌پزشکی دارم پس‌فردا ساعت ٥:٣٠ عصر').draft?.title,'دندون‌پزشکی');
 assert.equal(parse('دندون‌پزشکی دارم پس‌فردا ساعت ٥:٣٠ عصر').draft?.date,'2026-11-23');
 assert.equal(parse('دندون‌پزشکی دارم پس‌فردا ساعت ٥:٣٠ عصر').draft?.start,'17:30');
 assert.equal(parse('فردا پنج و نیم عصر دندون‌پزشکی دارم').draft?.start,'17:30');
 assert.equal(parse('۱۴۰۵/۰۹/۰۱ ساعت ۸ شب قرار دارم').draft?.date,'2026-11-22');
 assert.equal(parse('فردا ساعت ۱۸ تا ۲۰ پیاده‌روی').draft?.end,'20:00');
 assert.equal(parse('هر جمعه ساعت ۱۰ صبح ورزش دارم').draft?.repeat_rule,'weekly');
 assert.equal(parse('فردا ساعت ۸ شب شام با باران، نیم ساعت قبل یادم بنداز').draft?.title,'شام با باران');
 assert.equal(parse('فردا ساعت ۸ شب شام با باران، نیم ساعت قبل یادم بنداز').draft?.reminder_minutes,30);
 assert.equal(parse('کار: فردا پرداخت قبض').draft?.start,'');
 assert.equal(parse('کار: فردا پرداخت قبض').draft?.date,'2026-11-22');
 assert.equal(parse('فردا ساعت ۱۷ برنامه شب یلدا').draft?.title,'برنامه شب یلدا');
 assert.match(parse('فردا ساعت ۵ جلسه دارم').error,/صبح است یا شب/);
 assert.equal(parse('فردا ساعت ۵ جلسه دارم').pending?.time.start.hour,5);
 assert.equal(parse('فردا ساعت ۱۲ جلسه دارم').draft,undefined);
 assert.equal(parse('فردا ساعت ۱۸:۹۹ قرار دارم').draft,undefined);
});
test('unrelated chat, small talk, questions and bare clocks do not create a draft',async t=>{
 const f=fixture(t);
 for(const text of ['سلام خوبی‌؟','فردا هوا خوبه','فردا ساعت ۵ عصر میای؟','فکر کنم فردا ساعت ۵ عصر هوا خوبه','۵ عصر','فردا']){
  await f.message(text);
  assert.equal(f.active(),undefined,text);
 }
 assert.deepEqual(f.events(),[]);
});
test('a missing time is filled from a short reply while date/title stay intact; confirmation saves exactly once',async t=>{
 const f=fixture(t);await f.message('فردا دندون‌پزشکی دارم');
 const pending=f.active(),p=JSON.parse(pending.body);
 assert.equal(pending.editing,quickQuestionState);
 assert.equal(p.title,'دندون‌پزشکی');
 assert.equal(p.date,key(add(today(),1)));
 assert.match(f.last().text,/چه ساعتی/);
 assert.equal(f.last().reply_markup.inline_keyboard[0].length,1);
 assert.deepEqual(f.events(),[]);
 await f.message('۵ عصر',102);
 assert.equal(f.active('b'),undefined);
 assert.equal(f.active().body,pending.body);
 await f.message('ممنون');
 assert.equal(f.active().body,pending.body);
 await f.message('۵ عصر',101,'group');
 assert.equal(f.active().body,pending.body);
 await f.message('٥ عصر');
 const ready=f.active(),d=JSON.parse(ready.body);
 assert.notEqual(ready.id,pending.id);assert.equal(ready.editing,0);
 assert.equal(d.title,p.title);assert.equal(d.date,p.date);assert.equal(d.start,'17:00');
 assert.match(f.last().text,/دندون‌پزشکی/);assert.match(f.last().text,/۱۷:۰۰/);
 assert.deepEqual(f.events(),[]);
 const save=f.last().reply_markup.inline_keyboard[0][0].callback_data;
 await f.message('۵ عصر');assert.equal(f.active().id,ready.id);
 await f.press('q:'+pending.id+':cancel');assert.equal(f.active().id,ready.id);
 await f.press(save);await f.press(save);
 assert.equal(f.events().length,1);assert.equal(f.events()[0].owner,'a');
});
test('ambiguous hour retains minutes when clarified by period, and a missing date does not lose the time',async t=>{
 const f=fixture(t);
 await f.message('فردا ساعت پنج و نیم دندون‌پزشکی دارم');
 assert.match(f.last().text,/صبح است یا شب/);
 await f.message('عصر');
 assert.equal(JSON.parse(f.active().body).start,'17:30');
 await f.message('ساعت ۵ عصر نوبت دارم');
 assert.match(f.last().text,/برای چه روزی/);
 await f.message('پس‌فردا');
 const draft=JSON.parse(f.active().body);
 assert.equal(draft.date,key(add(today(),2)));assert.equal(draft.title,'نوبت');assert.equal(draft.start,'17:00');
 await f.message('فردا عصر جلسه دارم');assert.match(f.last().text,/چه ساعتی/);
 await f.message('۵');assert.equal(JSON.parse(f.active().body).title,'جلسه');assert.equal(JSON.parse(f.active().body).start,'17:00');
});
test('cancel, expiry, and menu prevent a later answer from reviving a partial draft',async t=>{
 const f=fixture(t);
 await f.message('فردا تمرین دارم');
 const first=f.active(),cancel=f.last().reply_markup.inline_keyboard[0][0].callback_data;
 await f.press(cancel);await f.message('۵ عصر');assert.equal(f.active(),undefined);
 await f.message('فردا تمرین دارم');
 f.sql.prepare('UPDATE mu_telegram_drafts SET expires=? WHERE id=?').run(Date.now()-1,f.active().id);
 await f.message('۵ عصر');assert.equal(f.active().editing,quickQuestionState);
 await f.message('فردا کلاس دارم');await f.message('/menu@RoozBot');
 await f.message('۵ عصر');assert.equal(f.active(),undefined);
 await f.press('q:'+first.id+':save');
 assert.deepEqual(f.events(),[]);
});
test('Separate users can fill overlapping quick-add previews; each confirmation saves only that user’s event',async t=>{
 const f=fixture(t);
 await f.message('فردا دندون‌پزشکی دارم',101);
 await f.message('پس‌فردا تمرین دارم',102);
 const a=JSON.parse(f.active('a').body),b=JSON.parse(f.active('b').body);
 assert.equal(a.title,'دندون‌پزشکی');
 assert.equal(b.title,'تمرین');
 assert.notEqual(a.date,b.date);
 await f.message('۶ عصر',102);
 const bSave=f.last().reply_markup.inline_keyboard[0][0].callback_data;
 assert.deepEqual(JSON.parse(f.active('a').body),a);
 const bReady=JSON.parse(f.active('b').body);assert.equal(bReady.start,'18:00');
 await f.message('۹ صبح',101);
 const aSave=f.last().reply_markup.inline_keyboard[0][0].callback_data;
 assert.deepEqual(JSON.parse(f.active('b').body),bReady);
 assert.deepEqual(f.events(),[]);
 await f.press(aSave,101);
 assert.equal(f.events().length,1);
 assert.deepEqual(JSON.parse(f.active('b').body),bReady);
 await f.press(bSave,102);
 const byOwner=Object.fromEntries(f.events().map(row=>[row.owner,row]));
 assert.equal(f.events().length,2);
 assert.deepEqual([byOwner.a.date,byOwner.a.start,byOwner.a.title],[a.date,'09:00',a.title]);
 assert.deepEqual([byOwner.b.date,byOwner.b.start,byOwner.b.title],[b.date,'18:00',b.title]);
});
