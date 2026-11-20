import {add,key,today} from './calendar';
import {quickParse,normalize,expandEvents} from './features';
import {parseTelegramQuick} from './telegram-quick';
import {rateLimit,type MultiEnv} from './multiuser-auth';

type Send=(method:string,body:any)=>Promise<any>;
type Pending={action_type:'event_edit'|'event_delete';record_id:string;revision:number;replacement?:any;waiting?:boolean};
const say=(send:Send,chat:string,text:string,buttons?:any[][])=>send('sendMessage',{chat_id:chat,text,...(buttons?{reply_markup:{inline_keyboard:buttons}}:{})});
const dateOf=(s:string)=>quickParse('ساعت ۱۲ ظهر برنامه '+s);
const userSql="SELECT t.user_id FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.chat_id=? AND u.verified=1";
const visibleSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.kind='events' AND m.user_id=? AND s.active=1 AND (r.owner_id=? OR (s.kind='couple' AND json_extract(r.body,'$.shared')=1 AND json_extract(r.body,'$.visibility')='details'))";
const ownSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.id=? AND r.owner_id=? AND r.kind='events' AND m.user_id=? AND s.active=1";
async function pending(env:MultiEnv,user:string,chat:string,body:Pending){const id=crypto.randomUUID().replaceAll('-','');await env.DB.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,?,2)').bind(id,user,chat,JSON.stringify(body),Date.now()+600000).run();return id}
async function eventById(env:MultiEnv,user:string,id:string,own=false){return env.DB.prepare(own?ownSql:visibleSql+' AND r.id=?').bind(...(own?[id,user,user]:[user,user,id])).first<any>()}
async function listEvents(env:MultiEnv,user:string,chat:string,send:Send,from:string,to:string){
 const rows=(await env.DB.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results;
 const events=expandEvents(rows.map((r:any)=>({...JSON.parse(r.body),id:r.id,owner_id:r.owner_id})),from,to).filter((e:any)=>e.invitation_status!=='declined');
 if(!events.length){await say(send,chat,'برای این بازه برنامه‌ای ثبت نشده است.');return}
 await say(send,chat,`برنامه‌ها · ${from===to?from:from+' تا '+to}\n`+events.slice(0,25).map((e:any,i:number)=>`${i+1}. ${e.date}، ${e.start} · ${e.title}`).join('\n')+(events.length>25?'\nبرای نمایش دقیق‌تر یک تاریخ بفرست.':''),events.slice(0,12).map((e:any)=>[{text:`${e.date} · ${e.title.slice(0,32)}`,callback_data:`e:${e.id}:view`}]));
}
async function eventDetail(env:MultiEnv,user:string,chat:string,id:string,send:Send){
 const r=await eventById(env,user,id);if(!r){await say(send,chat,'این برنامه دیگر در دسترس نیست.');return}
 const e=JSON.parse(r.body),own=r.owner_id===user;
 const buttons=own?[[{text:'✏️ ویرایش',callback_data:`e:${id}:edit`},{text:'🗑 حذف',callback_data:`e:${id}:delete`}]]:[];
 await say(send,chat,`${e.title}\n${e.date} · ${e.start} تا ${e.end}${e.notes?'\n'+e.notes:''}${e.repeat_rule&&e.repeat_rule!=='none'?'\nتکرار: '+e.repeat_rule:''}${own?'':'\nبرنامهٔ مشترک'}`,buttons);
}
async function actionPreview(env:MultiEnv,user:string,chat:string,body:Pending,send:Send){
 const r=await eventById(env,user,body.record_id,true);if(!r||r.revision!==body.revision){await say(send,chat,'این برنامه تغییر کرده است؛ دوباره آن را باز کن.');return}
 const e=JSON.parse(r.body),id=await pending(env,user,chat,body);
 await say(send,chat,body.action_type==='event_delete'?`حذف «${e.title}» در ${e.date}؟`:`تغییر «${e.title}» به «${body.replacement?.title}» در ${body.replacement?.date} ساعت ${body.replacement?.start}؟`,[[{text:'✅ تأیید',callback_data:`a:${id}:confirm`},{text:'❌ لغو',callback_data:`a:${id}:cancel`}]]);
}
export async function telegramAssistantUpdate(env:MultiEnv,update:any,send:Send):Promise<boolean>{
 const msg=update.message,callback=update.callback_query,chat=msg?.chat||callback?.message?.chat,actor=msg?.from||callback?.from;
 if(!chat||chat.type!=='private'||String(chat.id)!==String(actor?.id))return false;
 const chatId=String(chat.id),account=await env.DB.prepare(userSql).bind(chatId).first<any>();if(!account)return false;
 const user=account.user_id,db=env.DB,raw=msg?.text||'',s=normalize(raw);
 if(callback){
  const v=String(callback.data||'').match(/^e:([a-f0-9-]{36}):(view|edit|delete)$/),a=String(callback.data||'').match(/^a:([a-f0-9]{32}):(confirm|cancel)$/);
  if(!v&&!a)return false;
  await send('answerCallbackQuery',{callback_query_id:callback.id});
  if(v){const [,id,action]=v;if(action==='view')await eventDetail(env,user,chatId,id,send);else{
   const r=await eventById(env,user,id,true);if(!r){await say(send,chatId,'این برنامه دیگر در دسترس نیست.');return true}
   if(action==='edit'){await pending(env,user,chatId,{action_type:'event_edit',record_id:id,revision:r.revision,waiting:true});await say(send,chatId,'جملهٔ کامل برنامهٔ جدید را با تاریخ و ساعت بفرست؛ یا «عنوان: ...» و «توضیحات: ...» بنویس.');}
   else await actionPreview(env,user,chatId,{action_type:'event_delete',record_id:id,revision:r.revision},send);
  }return true}
  const [,id,action]=a;const d=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>?').bind(id,user,chatId,Date.now()).first<any>();
  if(!d){await say(send,chatId,'این درخواست منقضی یا قبلاً انجام شده است.');return true}
  const p:Pending=JSON.parse(d.body);if(!['event_edit','event_delete'].includes(p.action_type)){await say(send,chatId,'درخواست نامعتبر است.');return true}
  if(action==='cancel'){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(id,user).run();await say(send,chatId,'لغو شد.');return true}
  if(p.waiting||p.action_type==='event_edit'&&!p.replacement){await say(send,chatId,'ابتدا تغییر را بنویس.');return true}
  const r=await eventById(env,user,p.record_id,true);
  if(!r||r.revision!==p.revision){await say(send,chatId,'برنامه تغییر کرده است؛ دوباره آن را باز کن.');return true}
  const result=await db.batch([
   db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>? RETURNING id').bind(id,user,chatId,Date.now()),
   p.action_type==='event_delete'
    ?db.prepare("DELETE FROM mu_records WHERE id=? AND owner_id=? AND revision=? AND changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(r.id,user,r.revision,user)
    :db.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND owner_id=? AND revision=? AND changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(JSON.stringify(p.replacement),Date.now(),r.id,user,r.revision,user)
  ]);
  await say(send,chatId,result[1].meta.changes?'انجام شد و در تقویم روز هم ثبت شد.':'درخواست دیگر معتبر نیست.');return true;
 }
 if(typeof raw!=='string')return false;
 const awaiting=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=2 AND expires>? ORDER BY expires DESC LIMIT 1').bind(user,chatId,Date.now()).first<any>();
 if(awaiting){
  const p:Pending=JSON.parse(awaiting.body);if(p.action_type!=='event_edit'||!p.waiting)return false;
  const r=await eventById(env,user,p.record_id,true);if(!r||r.revision!==p.revision){await say(send,chatId,'برنامه تغییر کرده است؛ دوباره آن را باز کن.');return true}
  const e=JSON.parse(r.body),next={...e};
  if(/^عنوان\s*[:：]/.test(s)){next.title=s.replace(/^عنوان\s*[:：]\s*/,'').slice(0,100);if(!next.title){await say(send,chatId,'عنوان را بنویس.');return true}}
  else if(/^توضیحات\s*[:：]/.test(s))next.notes=s.replace(/^توضیحات\s*[:：]\s*/,'').slice(0,3000);
  else{const parsed=parseTelegramQuick(s);if(!parsed.draft||parsed.draft.kind!=='event'){await say(send,chatId,parsed.error||'جملهٔ کامل رویداد را بفرست.');return true}Object.assign(next,{title:parsed.draft.title,date:parsed.draft.date,start:parsed.draft.start,end:parsed.draft.end,repeat_rule:parsed.draft.repeat_rule,repeat_until:parsed.draft.repeat_until,reminder_minutes:parsed.draft.reminder_minutes})}
  await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(awaiting.id,user).run();await actionPreview(env,user,chatId,{...p,replacement:next,waiting:false},send);return true;
 }
 if(!await rateLimit(env,'telegram-assistant:'+user,30,60000)){await say(send,chatId,'کمی بعد دوباره تلاش کن.');return true}
 if(s==='/start'||s==='/menu'||s==='منو'){await say(send,chatId,'روز · چه کاری انجام بدم؟',[[{text:'📅 برنامه امروز',callback_data:'m:today'},{text:'✅ کارهای من',callback_data:'m:tasks'}]]);return true}
 const base=today();let from='',to='';
 if(/^(?:برنامه(?: های|‌های| ها|‌ها|‌ام)?|چه برنامه ای|چه برنامه‌ای)/.test(s)||/چه برنامه‌ای دارم/.test(s)){
  if(/این هفته/.test(s)){from=key(base);to=key(add(base,6))}else if(/فردا/.test(s)){from=key(add(base,1));to=from}else if(/امروز/.test(s)){from=key(base);to=from}else{
   const parsed=dateOf(s);if(parsed.error||parsed.warnings?.some(w=>w.includes('تاریخ مشخص نشده'))){await say(send,chatId,'تاریخ را بگو؛ مثلاً «برنامه ۱۴۰۵/۰۹/۰۱» یا «برنامه امروز».');return true}from=parsed.draft!.date;to=from
  }
  await listEvents(env,user,chatId,send,from,to);return true;
 }
 if(/رو کنسل کن$/.test(s)||/رو حذف کن$/.test(s)){
  const term=s.replace(/رو (کنسل|حذف) کن$/,'').replace(/^(قرار|برنامه)\s*/,'').trim();
  const rows=(await db.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results.filter((r:any)=>r.owner_id===user&&normalize(JSON.parse(r.body).title).includes(term));
  if(rows.length!==1){await say(send,chatId,rows.length?'چند برنامه پیدا شد؛ از فهرست برنامه‌ها یکی را باز کن.':'برنامه‌ای با این عنوان پیدا نشد.');return true}
  await actionPreview(env,user,chatId,{action_type:'event_delete',record_id:rows[0].id,revision:rows[0].revision},send);return true;
 }
 if(/رو بنداز/.test(s)){
  const [term,destination]=s.split(/رو بنداز\s*/);if(!destination){await say(send,chatId,'زمان جدید را بگو.');return true}
  const parsed=parseTelegramQuick(destination+' برنامه');if(!parsed.draft){await say(send,chatId,parsed.error||'زمان جدید را روشن‌تر بگو.');return true}
  const rows=(await db.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results.filter((r:any)=>r.owner_id===user&&normalize(JSON.parse(r.body).title).includes(term.replace(/^(جلسه|قرار|برنامه)\s*/,'').trim()));
  if(rows.length!==1){await say(send,chatId,rows.length?'چند برنامه پیدا شد؛ یکی را از فهرست باز و ویرایش کن.':'برنامه‌ای با این عنوان پیدا نشد.');return true}
  const r=rows[0],e=JSON.parse(r.body);await actionPreview(env,user,chatId,{action_type:'event_edit',record_id:r.id,revision:r.revision,replacement:{...e,date:parsed.draft.date,start:parsed.draft.start,end:parsed.draft.end}},send);return true;
 }
 return false;
}
