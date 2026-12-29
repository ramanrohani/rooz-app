import {telegramOmitted} from './staging-integration-mode';
import {telegramEventAllowedSql} from './telegram-event-privacy';
import {add,key,today,freeSlots,minutes} from './calendar';
import {quickParse,normalize,expandEvents} from './features';
import {parseTelegramQuick,telegramQuickUpdate,telegramQuickPreview,quickQuestionState,isQuickUndoRequest} from './telegram-quick';
import {coupleFor} from './multiuser-data';
import {rateLimit,type MultiEnv} from './multiuser-auth';

type Send=(method:string,body:any)=>Promise<any>;
type Pending={action_type:'event_edit'|'event_delete'|'event_proposal'|'task_edit'|'task_delete'|'snooze';record_id:string;revision:number;replacement?:any;waiting?:boolean;text?:string;minutes?:number;source_record_id?:string};
type CreateFlow={action_type:'create_event';step:'date'|'date_text'|'time'|'time_text'|'title'|'reminder';date?:string;start?:string;title?:string};
const say=(send:Send,chat:string,text:string,buttons?:any[][])=>send('sendMessage',{chat_id:chat,text,...(buttons?{reply_markup:{inline_keyboard:buttons}}:{})});
const dateOf=(s:string)=>quickParse('ساعت ۱۲ ظهر برنامه '+s);
const userSql="SELECT t.user_id FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.chat_id=? AND u.verified=1";
const visibleSql=`SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.kind='events' AND m.user_id=? AND s.active=1 AND (r.owner_id=? OR (s.kind='couple' AND json_extract(r.body,'$.shared')=1 AND json_extract(r.body,'$.visibility')='details')) AND ${telegramEventAllowedSql}`;
const ownSql=`SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.id=? AND r.owner_id=? AND r.kind='events' AND m.user_id=? AND s.active=1 AND ${telegramEventAllowedSql}`;
const taskSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.id=? AND m.user_id=? AND s.active=1 AND ((r.kind='personal_tasks' AND r.owner_id=?) OR (r.kind='tasks' AND s.kind='couple'))";
// Apply the date window before the bounded fetch. Uncertain/unsupported
// recurrence is retained for completeness checking rather than discarded.
const availabilityDate="json_extract(r.body,'$.date')";
const availabilityEnd="json_extract(r.body,'$.end_date')";
const availabilityRule="COALESCE(json_extract(r.body,'$.repeat_rule'),'none')";
const availabilityUntil="json_extract(r.body,'$.repeat_until')";
const malformedDate=(field:string)=>`(date(${field}) IS NULL OR ${field}<>date(${field}))`;
const optionalMalformedDate=(field:string)=>`(COALESCE(${field},'')<>'' AND ${malformedDate(field)})`;
const availabilityWindow=`
 AND COALESCE(json_extract(r.body,'$.invitation_status'),'')<>'declined'
 AND COALESCE(json_extract(r.body,'$.transparency'),'')<>'transparent'
 AND (${malformedDate(availabilityDate)} OR (${availabilityDate}<=?
  AND (json_extract(r.body,'$.recurrence_unsupported')=1
   OR ${availabilityRule} NOT IN ('','none','daily','daily_except_friday','weekly','monthly')
   OR (${availabilityRule} IN ('daily','daily_except_friday','weekly','monthly')
    AND (COALESCE(${availabilityUntil},'')='' OR ${optionalMalformedDate(availabilityUntil)} OR ${availabilityUntil}>=?))
   OR ${availabilityDate}>=? OR ${availabilityEnd}>=? OR ${optionalMalformedDate(availabilityEnd)})))`;
const availabilityUnavailable='امکان بررسی کامل زمان‌های آزاد نیست. زمان آزاد را از روی این پاسخ قطعی در نظر نگیر.';
const calendarDate=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function availabilityOccurrences(rows:{id:string;body:string}[],from:string,to:string,limit:number){
 if(rows.length>limit)return null;
 try{
  const records=rows.map(row=>({...JSON.parse(row.body),id:row.id})).filter(e=>e.invitation_status!=='declined'&&e.transparency!=='transparent');
  if(records.some(e=>!calendarDate(e.date)||e.end_date&&!calendarDate(e.end_date)||e.repeat_until&&!calendarDate(e.repeat_until)||
    !['','none','daily','daily_except_friday','weekly','monthly','custom_rrule'].includes(e.repeat_rule||'')))return null;
  // Request a complete expansion and check its completeness status before
  // counting intervals. No truncated result may be presented as free time.
  const expanded=expandEvents(records,from,to,true);
  if(expanded.incompleteRecurrence||expanded.some(e=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.start)||!/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(e.end)||minutes(e.end)<=minutes(e.start)))return null;
  return expanded;
 }catch{return null}
}
async function verifiedAvailability(env:MultiEnv,scopeQuery:string,scopeArgs:string[],from:string,to:string,limit:number){
 try{
  const rows=(await env.DB.prepare(`${scopeQuery} ${availabilityWindow} ORDER BY r.updated DESC LIMIT ?`).bind(...scopeArgs,to,from,from,from,limit+1).all<{id:string;body:string}>()).results;
  return availabilityOccurrences(rows,from,to,limit);
 }catch{return null}
}
async function taskById(env:MultiEnv,user:string,id:string){return env.DB.prepare(taskSql).bind(id,user,user).first<any>()}
async function listTasks(env:MultiEnv,user:string,chat:string,send:Send,completed=false,overdue=false,todayOnly=false){
 const day=key(today()),rows=(await env.DB.prepare("SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE m.user_id=? AND s.active=1 AND ((r.kind='personal_tasks' AND r.owner_id=?) OR (r.kind='tasks' AND s.kind='couple')) ORDER BY r.updated DESC LIMIT 100").bind(user,user).all<any>()).results.filter((r:any)=>{const task=JSON.parse(r.body),remindDay=task.remind_at?new Date(Date.parse(task.remind_at)+12600000).toISOString().slice(0,10):'';return Boolean(task.done)===completed&&(!overdue||task.due&&task.due<day||task.remind_at&&Date.parse(task.remind_at)<Date.now())&&(!todayOnly||task.due===day||remindDay===day)});
 if(!rows.length){await say(send,chat,completed?'کار انجام‌شده‌ای پیدا نشد.':'کاری در فهرستت نیست.',[[{text:'➕ کار جدید',callback_data:'m:new_task'},{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return}
 await say(send,chat,`${completed?'کارهای انجام‌شده':'کارهای انجام‌نشده'}\n`+rows.slice(0,25).map((r:any,i:number)=>{const v=JSON.parse(r.body);return `${i+1}. ${v.title}${v.due?' · '+v.due:''}`}).join('\n'),[...rows.slice(0,12).map((r:any)=>[{text:'جزئیات · '+JSON.parse(r.body).title.slice(0,42),callback_data:`t:${r.id}:view`}]),[{text:'➕ کار جدید',callback_data:'m:new_task'},{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
}
async function taskDetail(env:MultiEnv,user:string,chat:string,id:string,send:Send){
 const r=await taskById(env,user,id);if(!r){await say(send,chat,'این کار در دسترس نیست.');return}
 const v=JSON.parse(r.body),buttons:any[][]=[];
 if(r.kind==='personal_tasks'||r.kind==='tasks')buttons.push([{text:v.done?'↩️ بازگرداندن':'✅ انجام شد',callback_data:`t:${id}:toggle`}]);
 if(r.kind==='personal_tasks'||v.assignee===user)buttons.push([{text:'🔔 یادآوری مجدد',callback_data:`t:${id}:remind`}]);
 if(r.owner_id===user)buttons.push([{text:'✏️ ویرایش',callback_data:`t:${id}:edit`},{text:'🗑 حذف',callback_data:`t:${id}:delete`}]);
 buttons.push([{text:'↩️ کارها',callback_data:'b:tasks'}]);
 await say(send,chat,`${v.title}\n${v.due?'مهلت: '+v.due+'\n':''}${v.remind_at?'یادآوری: '+v.remind_at+'\n':''}${v.done?'انجام شده':'انجام نشده'}`,buttons);
}
async function menu(env:MultiEnv,user:string,chat:string,send:Send){
 if(telegramOmitted(env))return;
 const paired=!!await coupleFor(env,user);
 const buttons=[[{text:'📅 برنامه امروز'},{text:'➕ رویداد جدید'}],[{text:'✅ کارهای من'},{text:'🔔 یادآوری‌ها'}]];
 if(paired)buttons.push([{text:'❤️ زمان مشترک'}]);
 buttons.push([{text:'⚙️ تنظیمات'}]);
 await send('sendMessage',{chat_id:chat,text:'روز · از دکمه‌های پایین چت استفاده کن یا برنامه‌ات را با یک جملهٔ فارسی بنویس.',reply_markup:{keyboard:buttons,resize_keyboard:true,is_persistent:true,input_field_placeholder:'برنامه‌ات را بنویس…'}});
}
async function startCreate(env:MultiEnv,user:string,chat:string,send:Send){
 await env.DB.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,2,5,6,?)').bind(user,chat,quickQuestionState).run();
 const id=crypto.randomUUID().replaceAll('-','');await env.DB.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,?,5)').bind(id,user,chat,JSON.stringify({action_type:'create_event',step:'date'}),Date.now()+600000).run();
 await say(send,chat,'رویداد را برای چه روزی ثبت کنم؟',[[{text:'امروز',callback_data:`w:${id}:today`},{text:'فردا',callback_data:`w:${id}:tomorrow`},{text:'تاریخ دیگر',callback_data:`w:${id}:other`}],[{text:'❌ لغو',callback_data:`w:${id}:cancel`},{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
}
async function startTask(env:MultiEnv,user:string,chat:string,send:Send){
 await env.DB.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,2,5,6,?)').bind(user,chat,quickQuestionState).run();
 await env.DB.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,?,6)').bind(crypto.randomUUID().replaceAll('-',''),user,chat,JSON.stringify({action_type:'create_task'}),Date.now()+600000).run();
 await say(send,chat,'عنوان کار را بنویس؛ اگر خواستی مهلت و یادآوری را هم بگو. مثلاً «فردا ساعت ۸ شب قبض را پرداخت کنم».',[[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
}
async function createPrompt(send:Send,chat:string,id:string,flow:CreateFlow){
 if(flow.step==='time')await say(send,chat,`برای ${flow.date} چه ساعتی؟`,[[{text:'۹ صبح',callback_data:`w:${id}:t9`},{text:'۱۲ ظهر',callback_data:`w:${id}:t12`}],[{text:'۵ عصر',callback_data:`w:${id}:t17`},{text:'۸ شب',callback_data:`w:${id}:t20`}],[{text:'ساعت دیگر',callback_data:`w:${id}:custom`},{text:'❌ لغو',callback_data:`w:${id}:cancel`}]]);
 else if(flow.step==='title')await say(send,chat,'عنوان رویداد را بنویس. می‌توانی متن فارسی تایپ کنی.',[[{text:'❌ لغو',callback_data:`w:${id}:cancel`},{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
 else if(flow.step==='reminder')await say(send,chat,'چند دقیقه قبل یادآوری کنم؟',[[{text:'بدون یادآوری',callback_data:`w:${id}:r0`},{text:'۵ دقیقه',callback_data:`w:${id}:r5`}],[{text:'۱۵ دقیقه',callback_data:`w:${id}:r15`},{text:'۳۰ دقیقه',callback_data:`w:${id}:r30`},{text:'۶۰ دقیقه',callback_data:`w:${id}:r60`}],[{text:'❌ لغو',callback_data:`w:${id}:cancel`}]]);
 else await say(send,chat,flow.step==='date_text'?'تاریخ را شمسی یا میلادی بنویس؛ مثلاً ۱۴۰۵/۰۹/۰۱.':'ساعت را با صبح یا شب بنویس؛ مثلاً «ساعت ۸ شب».',[[{text:'❌ لغو',callback_data:`w:${id}:cancel`},{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
}
async function finishCreate(env:MultiEnv,user:string,chat:string,id:string,flow:CreateFlow,reminder:number,send:Send){
 const parsed=parseTelegramQuick(`${flow.date} ساعت ${flow.start} ${flow.start?.startsWith('12:')?'ظهر':Number(flow.start?.slice(0,2))<12?'صبح':''} ${flow.title}`);
 if(!parsed.draft||parsed.draft.kind!=='event'){await say(send,chat,parsed.error||'زمان رویداد معتبر نیست. دوباره شروع کن.');return}
 const quickId=crypto.randomUUID().replaceAll('-','');parsed.draft.title=flow.title!;parsed.draft.reminder_minutes=reminder;
 const result=await env.DB.batch([env.DB.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=5 AND expires>? RETURNING id').bind(id,user,chat,Date.now()),env.DB.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) SELECT ?,?,?,?,?,0 WHERE changes()=1').bind(quickId,user,chat,JSON.stringify(parsed.draft),Date.now()+600000)]);
 if(result[1].meta.changes)await telegramQuickPreview(env,quickId,chat,user,send);else await say(send,chat,'این فرم منقضی شده است؛ از منو دوباره شروع کن.');
}
async function createStep(env:MultiEnv,user:string,chat:string,row:any,choice:string,send:Send){
 const flow:CreateFlow=JSON.parse(row.body);if(flow.action_type!=='create_event')return false;
 if(choice==='cancel'||choice==='لغو'){await env.DB.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(row.id,user).run();await say(send,chat,'ثبت رویداد لغو شد.');return true}
 if(flow.step==='date'){
  if(choice==='other'){flow.step='date_text';await env.DB.prepare('UPDATE mu_telegram_drafts SET body=? WHERE id=? AND user_id=?').bind(JSON.stringify(flow),row.id,user).run();await createPrompt(send,chat,row.id,flow);return true}
  if(choice==='today'||choice==='tomorrow')flow.date=key(add(today(),choice==='tomorrow'?1:0));
  else{await createPrompt(send,chat,row.id,flow);return true}
  flow.step='time';
 }else if(flow.step==='date_text'){
  const parsed=dateOf(choice);if(parsed.error||parsed.warnings?.some(w=>w.includes('تاریخ مشخص نشده'))||!parsed.draft||parsed.draft.date<key(today())){await say(send,chat,parsed.error||'یک تاریخ معتبر و آینده بنویس.');return true}
  flow.date=parsed.draft.date;flow.step='time';
 }else if(flow.step==='time'||flow.step==='time_text'){
  if(choice==='custom'){flow.step='time_text';await env.DB.prepare('UPDATE mu_telegram_drafts SET body=? WHERE id=? AND user_id=?').bind(JSON.stringify(flow),row.id,user).run();await createPrompt(send,chat,row.id,flow);return true}
  const preset:Record<string,string>={t9:'09:00',t12:'12:00',t17:'17:00',t20:'20:00'};
  if(preset[choice])flow.start=preset[choice];else{const value=choice.startsWith('ساعت')?choice:'ساعت '+choice,parsed=parseTelegramQuick(`${flow.date} ${value} برنامه`);if(!parsed.draft){await say(send,chat,parsed.error||'ساعت را با صبح یا شب بنویس.');return true}flow.start=parsed.draft.start}
  flow.step='title';
 }else if(flow.step==='title'){
  if(!choice.trim()||choice.length>100){await say(send,chat,'عنوان را کوتاه‌تر و روشن‌تر بنویس.');return true}
  flow.title=choice.trim();flow.step='reminder';
 }else if(flow.step==='reminder'){
  const digits=normalize(choice).match(/^(?:r)?(0|5|15|30|60)(?:\s*دقیقه)?$/),none=/^(بدون یادآوری|ندارد)$/.test(choice);
  if(!digits&&!none){await say(send,chat,'یکی از فاصله‌های یادآوری را انتخاب کن یا عدد ۰، ۵، ۱۵، ۳۰ یا ۶۰ را بنویس.');return true}
  await finishCreate(env,user,chat,row.id,flow,none?0:Number(digits![1]),send);return true;
 }
 await env.DB.prepare('UPDATE mu_telegram_drafts SET body=? WHERE id=? AND user_id=? AND editing=5').bind(JSON.stringify(flow),row.id,user).run();await createPrompt(send,chat,row.id,flow);return true;
}
async function pending(env:MultiEnv,user:string,chat:string,body:Pending){const id=crypto.randomUUID().replaceAll('-','');await env.DB.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) VALUES(?,?,?,?,?,2)').bind(id,user,chat,JSON.stringify(body),Date.now()+600000).run();return id}
async function eventById(env:MultiEnv,user:string,id:string,own=false){return env.DB.prepare(own?ownSql:visibleSql+' AND r.id=?').bind(...(own?[id,user,user]:[user,user,id])).first<any>()}
async function listEvents(env:MultiEnv,user:string,chat:string,send:Send,from:string,to:string){
 const rows=(await env.DB.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results;
 const events=expandEvents(rows.map((r:any)=>({...JSON.parse(r.body),id:r.id,owner_id:r.owner_id})),from,to).filter((e:any)=>e.invitation_status!=='declined');
 if(!events.length){await say(send,chat,'برای این بازه برنامه‌ای ثبت نشده است.',[[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return}
 await say(send,chat,`برنامه‌ها · ${from===to?from:from+' تا '+to}\n`+events.slice(0,25).map((e:any,i:number)=>`${i+1}. ${e.date}، ${e.start} · ${e.title}`).join('\n')+(events.length>25?'\nبرای نمایش دقیق‌تر یک تاریخ بفرست.':''),[...events.slice(0,12).map((e:any)=>[{text:`جزئیات · ${e.date} · ${e.title.slice(0,26)}`,callback_data:`e:${e.id}:view`}]),[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);
}
async function eventDetail(env:MultiEnv,user:string,chat:string,id:string,send:Send){
 const r=await eventById(env,user,id);if(!r){await say(send,chat,'این برنامه دیگر در دسترس نیست.');return}
 const e=JSON.parse(r.body),own=r.owner_id===user;
 const buttons=own?[[{text:'✏️ ویرایش',callback_data:`e:${id}:edit`},{text:'🗑 حذف',callback_data:`e:${id}:delete`},{text:'🔔 تنظیم یادآوری',callback_data:`e:${id}:remind`}]]:[];
 if(!own&&e.shared&&e.invitation_status==='pending')buttons.push([{text:'✅ قبول',callback_data:`e:${id}:accept`},{text:'❌ رد',callback_data:`e:${id}:decline`},{text:'🕒 زمان دیگر',callback_data:`e:${id}:propose`}]);
 if(own&&e.invitation_status==='proposed')buttons.push([{text:'✅ پذیرش زمان تازه',callback_data:`e:${id}:accept`}]);
 buttons.push([{text:'↩️ برنامه امروز',callback_data:'b:events'}]);
 await say(send,chat,`${e.title}\n${e.date} · ${e.start} تا ${e.end}${e.notes?'\n'+e.notes:''}${e.repeat_rule&&e.repeat_rule!=='none'?'\nتکرار: '+e.repeat_rule:''}${own?'':'\nبرنامهٔ مشترک'}`,buttons);
}
async function notifyShared(env:MultiEnv,space:string,from:string,text:string,send:Send){
 const partner=await env.DB.prepare('SELECT t.chat_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND s.active=1 AND t.chat_id IS NOT NULL').bind(space,from).first<any>();
 if(partner?.chat_id)try{await say(send,String(partner.chat_id),text)}catch{console.error('Telegram shared event notification failed')}
}
async function actionPreview(env:MultiEnv,user:string,chat:string,body:Pending,send:Send){
 const task=body.action_type.startsWith('task_'),r=task?await taskById(env,user,body.record_id):await eventById(env,user,body.record_id,true);if(!r||r.owner_id!==user||r.revision!==body.revision){await say(send,chat,'این مورد تغییر کرده است؛ دوباره آن را باز کن.');return}
 const e=JSON.parse(r.body),id=await pending(env,user,chat,body);
 await say(send,chat,body.action_type.endsWith('_delete')?`«${e.title}» حذف شود؟`:task?`تغییر «${e.title}» به «${body.replacement?.title}»؟`:`تغییر «${e.title}» به «${body.replacement?.title}» در ${body.replacement?.date} ساعت ${body.replacement?.start}؟${e.reminder_minutes!==body.replacement?.reminder_minutes?'\nیادآوری: '+(body.replacement?.reminder_minutes?body.replacement.reminder_minutes+' دقیقه قبل':'خاموش'):''}`,[[{text:'✅ تأیید',callback_data:`a:${id}:confirm`},{text:'❌ لغو',callback_data:`a:${id}:cancel`}]]);
}
export async function telegramAssistantUpdate(env:MultiEnv,update:any,send:Send):Promise<boolean>{
 if(telegramOmitted(env))return false;
 const msg=update.message,callback=update.callback_query,chat=msg?.chat||callback?.message?.chat,actor=msg?.from||callback?.from;
 if(!chat||chat.type!=='private'||String(chat.id)!==String(actor?.id))return false;
 const chatId=String(chat.id),account=await env.DB.prepare(userSql).bind(chatId).first<any>();if(!account)return false;
 const user=account.user_id,db=env.DB,raw=msg?.text||'',s=normalize(raw);
 if(msg&&isQuickUndoRequest(s)){await telegramQuickUpdate(env,update,send);return true}
 const mainKeys=new Set(['📅 برنامه امروز','➕ رویداد جدید','✅ کارهای من','🔔 یادآوری ها','❤️ زمان مشترک','⚙️ تنظیمات']);
 if(msg&&(mainKeys.has(s)||s==='منو'||s==='سلام'||/^\/(?:menu|start)(?:@\w+)?(?:\s|$)/u.test(s)))await db.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,2,5,6,?)').bind(user,chatId,quickQuestionState).run();
 if(callback){
  const v=String(callback.data||'').match(/^e:([a-f0-9-]{36}):(view|edit|delete|remind|accept|decline|propose)$/),t=String(callback.data||'').match(/^t:([a-f0-9-]{36}):(view|edit|delete|toggle|remind)$/),a=String(callback.data||'').match(/^a:([a-f0-9]{32}):(confirm|cancel)$/),m=String(callback.data||'').match(/^m:(today|tasks|new|new_task|reminders|couple|settings|digest_on|digest_off)$/),b=String(callback.data||'').match(/^b:(menu|events|tasks)$/),w=String(callback.data||'').match(/^w:([a-f0-9]{32}):(today|tomorrow|other|t9|t12|t17|t20|custom|r0|r5|r15|r30|r60|cancel)$/),rem=String(callback.data||'').match(/^r:([a-f0-9-]{36}):(0|5|15|30|60)$/),u=String(callback.data||'').match(/^u:([a-f0-9-]{36}):(10|30)$/);
  const goalAction=String(callback.data||'').match(/^g:([a-f0-9-]{36}):(done|cancel)$/);
  if(!v&&!t&&!a&&!m&&!b&&!w&&!rem&&!u&&!goalAction)return false;
  if(!await rateLimit(env,'telegram-buttons:'+user,60,60000)){await send('answerCallbackQuery',{callback_query_id:callback.id,text:'کمی بعد دوباره تلاش کن.'});return true}
  await send('answerCallbackQuery',{callback_query_id:callback.id});
  if(goalAction){
   const session=await db.prepare("SELECT s.*,g.unit,g.space_id FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id JOIN mu_spaces space ON space.id=g.space_id AND space.active=1 JOIN mu_members member ON member.space_id=g.space_id AND member.user_id=? WHERE s.id=?").bind(user,goalAction[1]).first<{id:string;goal_id:string;status:string;unit:string;start:string;end:string;revision:number}>();
   if(!session||session.status!=='scheduled'){await say(send,chatId,'این جلسه دیگر در دسترس نیست.');return true}
   const status=goalAction[2]==='done'?'completed':'cancelled',now=Date.now();
   const update=db.prepare("UPDATE mu_goal_sessions SET status=?,revision=revision+1 WHERE id=? AND status='scheduled' AND revision=?").bind(status,session.id,session.revision);
   const outcome=status==='completed'&&session.unit==='minute'?(await db.batch([update,db.prepare("INSERT OR IGNORE INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,source,session_id,created_at) SELECT ?,?,?,?,?,'session',?,? WHERE EXISTS(SELECT 1 FROM mu_goal_sessions WHERE id=? AND status='completed')").bind(crypto.randomUUID(),session.goal_id,user,minutes(session.end)-minutes(session.start),now,session.id,now,session.id)]))[0]:await update.run();
   await say(send,chatId,outcome.meta.changes?status==='completed'?'انجام جلسه ثبت شد.':'جلسه رد شد؛ زمان‌های بعدی دوباره محاسبه می‌شوند.':'این جلسه قبلاً تغییر کرده است.');return true;
  }
  if(b){await db.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,2,5,6,?)').bind(user,chatId,quickQuestionState).run();if(b[1]==='menu')await menu(env,user,chatId,send);else if(b[1]==='events')await listEvents(env,user,chatId,send,key(today()),key(today()));else await listTasks(env,user,chatId,send);return true}
  if(w){const draft=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=5 AND expires>?').bind(w[1],user,chatId,Date.now()).first<any>();if(!draft){await say(send,chatId,'این فرم منقضی شده است؛ از منو دوباره شروع کن.');return true}await createStep(env,user,chatId,draft,w[2],send);return true}
  if(rem){const record=await eventById(env,user,rem[1],true);if(!record){await say(send,chatId,'این برنامه دیگر در دسترس نیست.');return true}await actionPreview(env,user,chatId,{action_type:'event_edit',record_id:record.id,revision:record.revision,replacement:{...JSON.parse(record.body),reminder_minutes:Number(rem[2])}},send);return true}
  if(u){const task=await taskById(env,user,u[1]);if(!task||JSON.parse(task.body).done||task.kind==='tasks'&&JSON.parse(task.body).assignee!==user){await say(send,chatId,'این کار دیگر در دسترس نیست.');return true}const id=await pending(env,user,chatId,{action_type:'snooze',record_id:task.id,revision:task.revision,text:'روز | یادآوری کار\n'+JSON.parse(task.body).title,minutes:Number(u[2])});await say(send,chatId,`${u[2]} دقیقه دیگر «${JSON.parse(task.body).title}» را یادآوری کنم؟`,[[{text:'✅ تأیید',callback_data:`a:${id}:confirm`},{text:'❌ لغو',callback_data:`a:${id}:cancel`}]]);return true}
  if(m){const op=m[1];if(op==='today'){await listEvents(env,user,chatId,send,key(today()),key(today()));return true}if(op==='tasks'){await listTasks(env,user,chatId,send);return true}if(op==='new'){await startCreate(env,user,chatId,send);return true}if(op==='new_task'){await startTask(env,user,chatId,send);return true}if(op==='couple'){if(!await coupleFor(env,user)){await say(send,chatId,'اتصال دونفره فعال نیست.');return true}await say(send,chatId,'برای دیدن وقت آزاد مشترک، بگو «فردا با پارتنرم وقت آزاد داریم؟».',[[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return true}if(op==='settings'||op==='reminders'){const pref=await db.prepare('SELECT count FROM mu_limits WHERE key=?').bind('telegram-digest:'+user).first<any>();await say(send,chatId,`خلاصهٔ برنامهٔ صبح: ${pref?.count?'روشن':'خاموش'}`,[[{text:'🔔 روشن',callback_data:'m:digest_on'},{text:'🔕 خاموش',callback_data:'m:digest_off'}],[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return true}await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES(?,?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=0").bind('telegram-digest:'+user,op==='digest_on'?1:0).run();await say(send,chatId,op==='digest_on'?'خلاصهٔ صبح فعال شد.':'خلاصهٔ صبح خاموش شد.',[[{text:'↩️ تنظیمات',callback_data:'m:settings'}]]);return true}
  if(t){const [,id,op]=t,r=await taskById(env,user,id);if(!r){await say(send,chatId,'این کار در دسترس نیست.');return true}
   if(op==='view'){await taskDetail(env,user,chatId,id,send);return true}
   if(op==='remind'){const task=JSON.parse(r.body);if(task.done||r.kind==='tasks'&&task.assignee!==user){await say(send,chatId,'یادآوری این کار برای تو فعال نیست.');return true}await say(send,chatId,'چه زمانی دوباره یادآوری کنم؟',[[{text:'۱۰ دقیقه بعد',callback_data:`u:${id}:10`},{text:'۳۰ دقیقه بعد',callback_data:`u:${id}:30`}],[{text:'↩️ برگشت',callback_data:`t:${id}:view`}]]);return true}
   if(op==='toggle'){
    const body=JSON.parse(r.body);body.done=body.done?0:1;
    const update=await db.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(JSON.stringify(body),Date.now(),id,r.revision,user).run();
    await say(send,chatId,update.meta.changes?body.done?'انجام‌شده ثبت شد.':'کار به فهرست انجام‌نشده‌ها برگشت.':'این کار تغییر کرده است.');return true;
   }
   if(r.owner_id!==user){await say(send,chatId,'فقط سازندهٔ کار می‌تواند آن را ویرایش یا حذف کند.');return true}
   if(op==='edit'){await pending(env,user,chatId,{action_type:'task_edit',record_id:id,revision:r.revision,waiting:true});await say(send,chatId,'عنوان جدید را بنویس؛ برای تغییر یادآوری هم می‌توانی «کار: فردا ساعت ۸ شب ...» بفرستی.');}
   else await actionPreview(env,user,chatId,{action_type:'task_delete',record_id:id,revision:r.revision},send);
   return true;
  }
  if(v){const [,id,action]=v;if(action==='view')await eventDetail(env,user,chatId,id,send);else if(['accept','decline','propose'].includes(action)){
   const r=await eventById(env,user,id),e=r&&JSON.parse(r.body);
   const allowed=r&&e.shared&&r.owner_id!==user&&e.invitation_status==='pending'||r&&r.owner_id===user&&e.invitation_status==='proposed'&&action==='accept';
   if(!allowed){await say(send,chatId,'این دعوت دیگر معتبر نیست.');return true}
   if(action==='propose'){await pending(env,user,chatId,{action_type:'event_proposal',record_id:id,revision:r.revision,waiting:true});await say(send,chatId,'تاریخ و ساعت پیشنهادی را بفرست؛ مثلاً «پنجشنبه ساعت ۵ عصر».');return true}
   const next={...e,invitation_status:action==='accept'?'accepted':'declined'};
   if(e.invitation_status==='proposed'&&action==='accept')Object.assign(next,{date:e.proposed_date,start:e.proposed_start,end:e.proposed_end,proposed_date:'',proposed_start:'',proposed_end:'',proposal_by:''});
   const updated=await db.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(JSON.stringify(next),Date.now(),id,r.revision,user).run();
   await say(send,chatId,updated.meta.changes?action==='accept'?'دعوت پذیرفته شد.':'دعوت رد شد.':'این دعوت تغییر کرده است.');if(updated.meta.changes)await notifyShared(env,r.space_id,user,`${e.title}: ${action==='accept'?'دعوت پذیرفته شد.':'دعوت رد شد.'}`,send);return true;
  }else{
   const r=await eventById(env,user,id,true);if(!r){await say(send,chatId,'این برنامه دیگر در دسترس نیست.');return true}
   if(action==='remind')await say(send,chatId,'چند دقیقه قبل برنامه یادآوری کنم؟',[[{text:'بدون یادآوری',callback_data:`r:${id}:0`},{text:'۵ دقیقه',callback_data:`r:${id}:5`},{text:'۱۵ دقیقه',callback_data:`r:${id}:15`}],[{text:'۳۰ دقیقه',callback_data:`r:${id}:30`},{text:'۶۰ دقیقه',callback_data:`r:${id}:60`}],[{text:'↩️ برگشت',callback_data:`e:${id}:view`}]]);
   else if(action==='edit'){await pending(env,user,chatId,{action_type:'event_edit',record_id:id,revision:r.revision,waiting:true});await say(send,chatId,'جملهٔ کامل برنامهٔ جدید را با تاریخ و ساعت بفرست؛ یا «عنوان: ...» و «توضیحات: ...» بنویس.',[[{text:'❌ لغو',callback_data:'b:events'}]]);}
   else await actionPreview(env,user,chatId,{action_type:'event_delete',record_id:id,revision:r.revision},send);
  }return true}
  const [,id,action]=a!;const d=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>?').bind(id,user,chatId,Date.now()).first<any>();
  if(!d){await say(send,chatId,'این درخواست منقضی یا قبلاً انجام شده است.');return true}
  const p:Pending=JSON.parse(d.body);if(!['event_edit','event_delete','event_proposal','task_edit','task_delete','snooze'].includes(p.action_type)){await say(send,chatId,'درخواست نامعتبر است.');return true}
  if(action==='cancel'){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(id,user).run();await say(send,chatId,'لغو شد.');return true}
  if(p.action_type==='snooze'){
   if(p.source_record_id&&!(await eventById(env,user,p.source_record_id)||await taskById(env,user,p.source_record_id))){await say(send,chatId,'این یادآوری دیگر در دسترس نیست.');return true}
   if(!p.source_record_id&&!p.record_id){await say(send,chatId,'این یادآوری دیگر در دسترس نیست.');return true}
   if(p.record_id){const record=await taskById(env,user,p.record_id);if(!record||record.revision!==p.revision||JSON.parse(record.body).done||record.kind==='tasks'&&JSON.parse(record.body).assignee!==user){await say(send,chatId,'این کار تغییر کرده یا انجام شده است.');return true}}
   const due=Date.now()+(p.minutes||10)*60000,token=crypto.randomUUID().replaceAll('-','');
   const result=await db.batch([
    db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>? RETURNING id').bind(id,user,chatId,Date.now()),
    db.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) SELECT ?,?,?,?,?,3 WHERE changes()=1').bind(token,user,chatId,JSON.stringify({action_type:'snooze_due',text:String(p.text||'').slice(0,1500),due,source_record_id:p.source_record_id||p.record_id}),due+86400000)
   ]);
   await say(send,chatId,result[1].meta.changes?`${p.minutes||10} دقیقه دیگر دوباره یادآوری می‌کنم.`:'این درخواست قبلاً انجام شده است.');return true;
  }
  if(p.waiting||['event_edit','task_edit','event_proposal'].includes(p.action_type)&&!p.replacement){await say(send,chatId,'ابتدا تغییر را بنویس.');return true}
  const isTask=p.action_type.startsWith('task_'),proposal=p.action_type==='event_proposal',r=isTask?await taskById(env,user,p.record_id):await eventById(env,user,p.record_id,!proposal);
  if(!r||!proposal&&r.owner_id!==user||proposal&&(r.owner_id===user||!JSON.parse(r.body).shared||JSON.parse(r.body).invitation_status!=='pending')||r.revision!==p.revision){await say(send,chatId,'این مورد تغییر کرده است؛ دوباره آن را باز کن.');return true}
  if(proposal){const e={...JSON.parse(r.body),invitation_status:'proposed',proposed_date:p.replacement?.date,proposed_start:p.replacement?.start,proposed_end:p.replacement?.end,proposal_by:user};
   const result=await db.batch([db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND editing=2 AND expires>? RETURNING id').bind(id,user,Date.now()),db.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND revision=? AND changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(JSON.stringify(e),Date.now(),r.id,r.revision,user)]);
   await say(send,chatId,result[1].meta.changes?'زمان پیشنهادی فرستاده شد.':'درخواست دیگر معتبر نیست.');if(result[1].meta.changes)await notifyShared(env,r.space_id,user,`زمان جایگزین برای ${e.title}: ${e.proposed_date} ساعت ${e.proposed_start}`,send);return true;
  }
  const result=await db.batch([
   db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>? RETURNING id').bind(id,user,chatId,Date.now()),
   p.action_type.endsWith('_delete')
    ?db.prepare("DELETE FROM mu_records WHERE id=? AND owner_id=? AND revision=? AND changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(r.id,user,r.revision,user)
    :db.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND owner_id=? AND revision=? AND changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=mu_records.space_id AND s.active=1)").bind(JSON.stringify(p.replacement),Date.now(),r.id,user,r.revision,user)
  ]);
  await say(send,chatId,result[1].meta.changes?'انجام شد و در تقویم روز هم ثبت شد.':'درخواست دیگر معتبر نیست.');
  if(result[1].meta.changes&&!isTask&&JSON.parse(r.body).shared)await notifyShared(env,r.space_id,user,p.action_type==='event_delete'?'برنامهٔ مشترک لغو شد: '+JSON.parse(r.body).title:'برنامهٔ مشترک تغییر کرد: '+p.replacement?.title,send);
  return true;
 }
 if(typeof raw!=='string')return false;
 if(/^\/(?:menu|start)(?:@\w+)?(?:\s|$)/u.test(s)||s==='منو'||s==='سلام'){await menu(env,user,chatId,send);return true}
 if(mainKeys.has(s)){
  if(!await rateLimit(env,'telegram-assistant:'+user,30,60000)){await say(send,chatId,'کمی بعد دوباره تلاش کن.');return true}
  if(s==='📅 برنامه امروز'){await listEvents(env,user,chatId,send,key(today()),key(today()));return true}
  if(s==='➕ رویداد جدید'){await startCreate(env,user,chatId,send);return true}
  if(s==='✅ کارهای من'){await listTasks(env,user,chatId,send);return true}
  if(s==='❤️ زمان مشترک'){if(!await coupleFor(env,user)){await say(send,chatId,'اتصال دونفره فعال نیست.');return true}await say(send,chatId,'برای دیدن وقت آزاد مشترک، بگو «فردا با پارتنرم وقت آزاد داریم؟».',[[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return true}
  const pref=await db.prepare('SELECT count FROM mu_limits WHERE key=?').bind('telegram-digest:'+user).first<any>();await say(send,chatId,`خلاصهٔ برنامهٔ صبح: ${pref?.count?'روشن':'خاموش'}`,[[{text:'🔔 روشن',callback_data:'m:digest_on'},{text:'🔕 خاموش',callback_data:'m:digest_off'}],[{text:'↩️ منوی اصلی',callback_data:'b:menu'}]]);return true;
 }
 const wizard=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=5 AND expires>? ORDER BY expires DESC LIMIT 1').bind(user,chatId,Date.now()).first<any>();
 if(wizard)return createStep(env,user,chatId,wizard,raw.trim(),send);
 const taskWizard=await db.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=6 AND expires>? ORDER BY expires DESC LIMIT 1').bind(user,chatId,Date.now()).first<any>();
 if(taskWizard){
  const parsed=parseTelegramQuick(/^کار\s*[:：]/.test(s)?raw:'کار: '+raw);
  if(!parsed.draft||parsed.draft.kind!=='task'){await say(send,chatId,parsed.error||'عنوان و زمان کار را روشن‌تر بگو.');return true}
  const id=crypto.randomUUID().replaceAll('-','');
  const result=await db.batch([db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND editing=6 AND expires>? RETURNING id').bind(taskWizard.id,user,Date.now()),db.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) SELECT ?,?,?,?,?,0 WHERE changes()=1').bind(id,user,chatId,JSON.stringify(parsed.draft),Date.now()+600000)]);
  if(result[1].meta.changes)await telegramQuickPreview(env,id,chatId,user,send);else await say(send,chatId,'این فرم منقضی شده است؛ از منو دوباره شروع کن.');return true;
 }
 const awaiting=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=2 AND expires>? ORDER BY expires DESC LIMIT 1').bind(user,chatId,Date.now()).first<any>();
 if(awaiting){
  const p:Pending=JSON.parse(awaiting.body);if(!['event_edit','task_edit','event_proposal'].includes(p.action_type)||!p.waiting)return false;
  const task=p.action_type==='task_edit',proposal=p.action_type==='event_proposal',r=task?await taskById(env,user,p.record_id):await eventById(env,user,p.record_id,!proposal);if(!r||!proposal&&r.owner_id!==user||proposal&&(r.owner_id===user||!JSON.parse(r.body).shared)||r.revision!==p.revision){await say(send,chatId,'این مورد تغییر کرده است؛ دوباره آن را باز کن.');return true}
  const e=JSON.parse(r.body),next={...e};
  if(/^عنوان\s*[:：]/.test(s)){next.title=s.replace(/^عنوان\s*[:：]\s*/,'').slice(0,task?150:100);if(!next.title){await say(send,chatId,'عنوان را بنویس.');return true}}
  else if(/^توضیحات\s*[:：]/.test(s))next.notes=s.replace(/^توضیحات\s*[:：]\s*/,'').slice(0,3000);
  else if(proposal){const parsed=parseTelegramQuick(s+' برنامه');if(!parsed.draft){await say(send,chatId,parsed.error||'تاریخ و ساعت روشن‌تری بگو.');return true}Object.assign(next,{date:parsed.draft.date,start:parsed.draft.start,end:parsed.draft.end})}
  else if(task){const parsed=parseTelegramQuick(s.startsWith('کار')?s:'کار: '+s);if(parsed.draft?.kind==='task'){next.title=parsed.draft.title;next.due=parsed.draft.date;next.remind_at=parsed.draft.date&&parsed.draft.start&&parsed.draft.reminder_minutes?new Date(Date.parse(parsed.draft.date+'T'+parsed.draft.start+':00+03:30')-parsed.draft.reminder_minutes*60000).toISOString():'';next.reminder_count=parsed.draft.reminder_minutes?1:0}else if(s.length<=150){next.title=s}else{await say(send,chatId,'عنوان کوتاه‌تری بنویس.');return true}}
  else{const parsed=parseTelegramQuick(s);if(!parsed.draft||parsed.draft.kind!=='event'){await say(send,chatId,parsed.error||'جملهٔ کامل رویداد را بفرست.');return true}Object.assign(next,{title:parsed.draft.title,date:parsed.draft.date,start:parsed.draft.start,end:parsed.draft.end,repeat_rule:parsed.draft.repeat_rule,repeat_until:parsed.draft.repeat_until,reminder_minutes:parsed.draft.reminder_minutes})}
  await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(awaiting.id,user).run();
  if(proposal){const id=await pending(env,user,chatId,{...p,replacement:next,waiting:false});await say(send,chatId,`زمان جایگزین ${next.date} ساعت ${next.start} را پیشنهاد کنم؟`,[[{text:'✅ بله',callback_data:`a:${id}:confirm`},{text:'❌ لغو',callback_data:`a:${id}:cancel`}]]);return true}
  await actionPreview(env,user,chatId,{...p,replacement:next,waiting:false},send);return true;
 }
 if(!await rateLimit(env,'telegram-assistant:'+user,30,60000)){await say(send,chatId,'کمی بعد دوباره تلاش کن.');return true}
 if(s==='یادآوری‌ها'||s==='تنظیمات'||s==='/settings'){const pref=await db.prepare('SELECT count FROM mu_limits WHERE key=?').bind('telegram-digest:'+user).first<any>();await say(send,chatId,`خلاصهٔ برنامهٔ صبح: ${pref?.count?'روشن':'خاموش'}`,[[{text:'🔔 روشن',callback_data:'m:digest_on'},{text:'🔕 خاموش',callback_data:'m:digest_off'}]]);return true}
 if(/این هفته.*سرم خلوته/.test(s)){
  const start=today(),from=key(start),to=key(add(start,6)),limit=200;
  const events=await verifiedAvailability(env,`SELECT r.id,r.body FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id JOIN mu_spaces s ON s.id=r.space_id WHERE r.owner_id=? AND m.user_id=? AND r.kind='events' AND s.active=1 AND ${telegramEventAllowedSql}`,[user,user],from,to,limit);
  if(!events){await say(send,chatId,availabilityUnavailable);return true}
  const days=Array.from({length:7},(_,i)=>key(add(start,i))),scores=days.map(day=>({day,busy:events.filter((e:any)=>e.date===day).reduce((sum:number,e:any)=>sum+Math.max(0,Math.min(1440,Number(e.end.slice(0,2))*60+Number(e.end.slice(3)))-Math.max(360,Number(e.start.slice(0,2))*60+Number(e.start.slice(3)))),0)}));
  const min=Math.min(...scores.map(x=>x.busy));await say(send,chatId,`خلوت‌ترین روزهای این هفته: ${scores.filter(x=>x.busy===min).map(x=>x.day).join('، ')}. فقط برنامه‌های حساب خودت بررسی شدند.`);return true;
 }
 if(/وقت آزاد|سرم خلوته|زمان آزاد/.test(s)){
  const couple=await coupleFor(env,user);if(!couple){await say(send,chatId,'برای زمان آزاد مشترک، از تنظیمات روز پارتنر را وصل کن.');return true}
  const candidate=dateOf(s);if(candidate.error||candidate.warnings?.some(w=>w.includes('تاریخ مشخص نشده'))){await say(send,chatId,'روز موردنظر را بگو؛ مثلاً «جمعه وقت آزاد داریم؟».');return true}
  const day=candidate.draft!.date,members=(await db.prepare('SELECT user_id FROM mu_members WHERE space_id=? AND kind=\'couple\' LIMIT 2').bind(couple.space_id).all<any>()).results;if(members.length!==2){await say(send,chatId,'اتصال دونفره فعال نیست.');return true}
  const limit=250;
  const busy=await verifiedAvailability(env,`SELECT r.body,r.id FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id WHERE r.kind='events' AND s.active=1 AND ${telegramEventAllowedSql} AND ((s.kind='solo' AND r.owner_id IN (?,?)) OR (s.kind='couple' AND r.space_id=?))`,[members[0].user_id,members[1].user_id,couple.space_id],day,day,limit);
  if(!busy){await say(send,chatId,availabilityUnavailable);return true}
  const slots=freeSlots(members as any,busy as any,day,30).slice(0,6);await say(send,chatId,slots.length?`زمان‌های آزاد مشترک ${day}:\n`+slots.map(([a,b])=>`${String(Math.floor(a/60)).padStart(2,'0')}:${String(a%60).padStart(2,'0')} تا ${String(Math.floor(b/60)).padStart(2,'0')}:${String(b%60).padStart(2,'0')}`).join('\n'):'برای این روز وقت آزاد مشترک پیدا نشد.');return true;
 }
 if(/^(کارهای من|کارهای امروز|کارهای انجام نشده|کارهای انجام‌نشده|کارهای عقب افتاده|کارهای عقب‌افتاده|کارهای تکمیل شده|کارهای تکمیل‌شده)$/.test(s)||/کارهای عقب افتاده/.test(s)){await listTasks(env,user,chatId,send,/تکمیل/.test(s),/عقب افتاده/.test(s),/امروز/.test(s));return true}
 if(/^\/(?:menu|start)(?:@\w+)?(?:\s|$)/u.test(s)||s==='منو'||s==='سلام'){await menu(env,user,chatId,send);return true}
 if(/یادم بنداز/.test(s)&&!/قبل یادم بنداز/.test(s)){
  if(!/ساعت\s*[0-9۰-۹]/.test(s)){await say(send,chatId,'چه ساعتی یادآوری کنم؟ جمله را با تاریخ و ساعت بفرست.');return true}
  const text='کار: '+s.replace('یادم بنداز','').trim();await telegramQuickUpdate(env,{message:{chat,from:actor,text}},send);return true;
 }
 const base=today();let from='',to='';
 if(/^(?:برنامه(?: های|‌های| ها|‌ها|‌ام)?|چه برنامه ای|چه برنامه‌ای)/.test(s)||/چه برنامه ای دارم/.test(s)){
  if(/این هفته/.test(s)){from=key(base);to=key(add(base,6))}else if(/فردا/.test(s)){from=key(add(base,1));to=from}else if(/امروز/.test(s)){from=key(base);to=from}else{
   const parsed=dateOf(s);if(parsed.error||parsed.warnings?.some(w=>w.includes('تاریخ مشخص نشده'))){await say(send,chatId,'تاریخ را بگو؛ مثلاً «برنامه ۱۴۰۵/۰۹/۰۱» یا «برنامه امروز».');return true}from=parsed.draft!.date;to=from
  }
  await listEvents(env,user,chatId,send,from,to);return true;
 }
 if(/رو کنسل کن$/.test(s)||/رو حذف کن$/.test(s)){
  const term=s.replace(/رو (کنسل|حذف) کن$/,'').replace(/^(قرار|برنامه)\s*/,'').trim();
  const rows=(await db.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results.filter((r:any)=>{const title=normalize(JSON.parse(r.body).title);return r.owner_id===user&&(title.includes(term)||term.length>3&&term.endsWith('م')&&title.includes(term.slice(0,-1)))});
  if(rows.length!==1){await say(send,chatId,rows.length?'چند برنامه پیدا شد؛ از فهرست برنامه‌ها یکی را باز کن.':'برنامه‌ای با این عنوان پیدا نشد.');return true}
  await actionPreview(env,user,chatId,{action_type:'event_delete',record_id:rows[0].id,revision:rows[0].revision},send);return true;
 }
 if(/رو بنداز/.test(s)){
  const [term,destination]=s.split(/رو بنداز\s*/);if(!destination){await say(send,chatId,'زمان جدید را بگو.');return true}
  const hasTime=/ساعت\s*(?:\d|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده)/.test(destination);
  const parsed=hasTime?parseTelegramQuick(destination+' برنامه'):dateOf(destination);
  if(!parsed.draft||!hasTime&&'warnings' in parsed&&parsed.warnings?.some((w:string)=>w.includes('تاریخ مشخص نشده'))){await say(send,chatId,parsed.error||'روز جدید را روشن‌تر بگو.');return true}
  const keyword=term.replace(/(فردام|امروزم|فردا|امروز|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه|جمعه)$/,'').trim();
  const rows=(await db.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results.filter((r:any)=>r.owner_id===user&&keyword.length>=2&&normalize(JSON.parse(r.body).title).includes(keyword));
  if(rows.length!==1){await say(send,chatId,rows.length?'چند برنامه پیدا شد؛ یکی را از فهرست باز و ویرایش کن.':'برنامه‌ای با این عنوان پیدا نشد.');return true}
  const r=rows[0],e=JSON.parse(r.body);await actionPreview(env,user,chatId,{action_type:'event_edit',record_id:r.id,revision:r.revision,replacement:{...e,date:parsed.draft.date,start:hasTime?parsed.draft.start:e.start,end:hasTime?parsed.draft.end:e.end}},send);return true;
 }
 return false;
}
export async function sendDailyDigest(env:MultiEnv,user:string,chat:string,send:Send){
 const day=key(today()),events=(await env.DB.prepare(visibleSql+' ORDER BY r.updated DESC LIMIT 120').bind(user,user).all<any>()).results;
 const selected=expandEvents(events.map((r:any)=>({...JSON.parse(r.body),id:r.id})),day,day).filter((e:any)=>e.invitation_status!=='declined');
 const tasks=(await env.DB.prepare("SELECT r.body FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND s.active=1 AND r.kind='personal_tasks' AND r.owner_id=? ORDER BY r.updated DESC LIMIT 30").bind(user,user).all<any>()).results.map((r:any)=>JSON.parse(r.body)).filter((t:any)=>!t.done);
 await say(send,chat,`صبح بخیر! خلاصهٔ ${day}\n${selected.length?'برنامه‌ها:\n'+selected.slice(0,10).map((e:any)=>`• ${e.start} ${e.title}`).join('\n'):'برنامه‌ای نداری.'}\n${tasks.length?'کارهای باز:\n'+tasks.slice(0,10).map((t:any)=>`• ${t.title}`).join('\n'):'کار باز نداری.'}`);
}
