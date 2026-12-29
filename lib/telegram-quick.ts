import {telegramOmitted} from './staging-integration-mode';
import {telegramUndoReadinessQuery,validTelegramUndoSchema} from './telegram-undo-schema.mjs';
import {telegramDate} from './telegram';
import {quickParse,normalize} from './features';
import {today,add,key,minutes,clock,parse,tehranDateKey} from './calendar';
import {coupleFor} from './multiuser-data';
import {digest,rateLimit} from './multiuser-auth';
import type {MultiEnv} from './multiuser-auth';

type Draft={kind:'event'|'task';title:string;date:string;start:string;end:string;repeat_rule:string;repeat_until:string;reminder_minutes:number};
type ClockPart={hour:number;minute:number;period?:string};
type TimeInput={start:ClockPart;end?:ClockPart};
type PendingQuick={kind:Draft['kind'];title:string;date:string;time?:TimeInput;periodHint?:string;correction?:boolean;durationMinutes?:number;repeat_until:string;reminder_minutes:number};
type QuickResult={draft?:Draft;pending?:PendingQuick;error?:string};
export const quickQuestionState=7;
const draftLifetime=10*60*1000;
const dayName='پنج\\s*شنبه|چهار\\s*شنبه|سه\\s*شنبه|دو\\s*شنبه|یک\\s*شنبه|شنبه|جمعه';
const dateValue='\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|پس\\s*فردا|فردا|امروز|(?:(?:هفته\\s+(?:بعد|آینده))\\s+)?(?:'+dayName+')(?:\\s+هفته\\s+(?:بعد|آینده))?';
const dateToken=new RegExp('(?<![\\p{L}\\p{N}/-])(?:هر\\s+(?=(?:'+dayName+')(?![\\p{L}])))?(?:'+dateValue+')(?![\\p{L}\\p{N}/-])','gu');
const numberWords=['','یک','دو','سه','چهار','پنج','شش','هفت','هشت','نه','ده','یازده','دوازده'];
const hour='\\d{1,2}|'+numberWords.slice(1).sort((a,b)=>b.length-a.length).join('|');
const period='بعد\\s*از\\s*ظهر|بعدازظهر|صبح|ظهر|عصر|شب|بامداد|نیمه\\s*شب';
const minutePart='(?::(\\d{2})|(\\s+و\\s+نیم))?';
const clockPart='('+hour+')'+minutePart+'(?:\\s+('+period+')(?![\\p{L}]))?';
const separator='\\s*(?:تا|الی|[-–])\\s*(?:ساعت\\s+)?';
const range='(?:'+separator+clockPart+')?';
const strictClock=new RegExp('^(?:ساعت\\s+)?'+clockPart+range+'$','u');
const partOnly=new RegExp('^(?:'+period+')$','u');
const measure='(?<![\\p{L}\\p{N}:/-])(?:ساعت\\s+'+clockPart+range+'|'+clockPart+separator+clockPart+'|(?:'+hour+')'+minutePart+'\\s+(?:'+period+'))(?![\\p{L}\\p{N}:/-])';
const timeToken=new RegExp(measure,'gu');
const polish=(s:string)=>s.replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)&15)).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
const comparable=(s:string)=>s.replace(/‌/g,' ');
const titleEnds=/(?:^|\s)(?:دارم|داریم|دارم میرم|قراره برم)$/u;
const explicitIntent=/(?:^|[\s،,:])(?:لطفاً\s+|لطفا\s+)?(?:(?:رویداد|قرار|برنامه)\s*[:：]|(?:تو(?:ی)?|در)\s+تقویم\s+(?:بذار|بزار|ثبت کن)|(?:اضافه|ثبت)\s+کن)(?=$|[\s،,:])/gu;
const conversationalQuestion=/(?:[؟?]|^(?:آیا|چطور|چجوری|میشه|می شه|چرا|کِی|کی|آخه|امیدوارم|فکر کنم|شاید|احتمالا|احتمالاً|اگه|اگر|خبر داری)(?:\s|$)|(?:میشه|می شه|چطوره|چطوری|خوبه|حاضری|میای|می آی|بریم|باهام میای)[.!؟?]*$)/u;
const cleanEdges=(s:string)=>{
 let start=0,end=s.length;
 while(start<end&&/[\s،,:؛.]/u.test(s[start]))start++;
 while(end>start&&/[\s،,:؛.!]/u.test(s[end-1]))end--;
 return s.slice(start,end);
};
const timeNow=(now:Date)=>minutes(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now));
function resolveDay(raw:string,base:Date){
 const day=raw.replace(/^هر\s+/,'').replace(/پس\s*فردا/,'پس فردا');
 return quickParse(day+' ساعت ۱۲ ظهر برنامه',base);
}
function readTime(text:string):TimeInput|undefined{
 const m=strictClock.exec(text);
 if(!m)return;
 const part=(h:string,min?:string,half?:string,p?:string)=>({hour:/^\d/.test(h)?Number(h):numberWords.indexOf(h),minute:half?30:Number(min||0),period:p});
 const start=part(m[1],m[2],m[3],m[4]),end=m[5]?part(m[5],m[6],m[7],m[8]):undefined;
 // In «۵ تا ۷ عصر» the trailing period describes the whole range.
 if(end?.period&&start.hour<=12&&!start.period)start.period=end.period;
 return {start,...(end&&{end})};
}
const isEvening=(p:string)=>/^(?:بعد\s*از\s*ظهر|عصر|شب)$/.test(p);
const isMidnight=(p:string)=>/^(?:نیمه\s*شب|بامداد)$/.test(p);
function clockMinute(part:ClockPart):number|undefined{
 let {hour}=part;const {minute,period:p}=part;
 if(hour<0||hour>23||minute>59)return Number.NaN;
 if(!p&&hour>=1&&hour<=12)return undefined;
 if(p&&hour<=12){
  if(isEvening(p)&&hour<12)hour+=12;
  else if(hour===12&&(p==='صبح'||p==='شب'||isMidnight(p)))hour=0;
  else if(p==='ظهر'&&hour!==12)return Number.NaN;
 }else if(p&&((hour<12&&isEvening(p))||(hour>=13&&!isEvening(p))))return Number.NaN;
 return hour*60+minute;
}
function quickQuestion(p:PendingQuick){
 if(!p.date)return 'برای چه روزی؟ مثلاً «فردا» یا «۱۴۰۵/۱۰/۰۱».';
 if(p.time&&(clockMinute(p.time.start)===undefined||p.time.end&&clockMinute(p.time.end)===undefined))
  return 'ساعت صبح است یا شب؟ مثلاً «صبح»، «عصر» یا ساعت کامل «۱۷:۰۰».';
 return 'چه ساعتی؟ مثلاً «۵ عصر» یا «۱۷:۰۰».';
}
function finishQuick(p:PendingQuick,base:Date,now:Date):QuickResult{
 if(p.date&&p.date<key(base))return {error:'برای برنامه زمان آینده را وارد کن.'};
 if(!p.time){
  if(p.kind==='task'){
   if(p.reminder_minutes)return{error:'برای یادآوری کار، تاریخ و ساعت را هم بنویس.'};
   if(p.repeat_until)return{error:'تکرار کار هنوز پشتیبانی نمی‌شود؛ برای رویداد تکرارشونده جمله را بدون «تسک» بفرست.'};
   return{draft:{kind:'task',title:p.title,date:p.date,start:'',end:'',repeat_rule:'none',repeat_until:'',reminder_minutes:0}};
  }
  return{pending:p,error:quickQuestion(p)};
 }
 const start=clockMinute(p.time.start),end=p.time.end?clockMinute(p.time.end):start===undefined?undefined:start+(p.durationMinutes??60);
 if(Number.isNaN(start)||Number.isNaN(end))return{error:'بازهٔ ساعت معتبر نیست؛ ساعت و دقیقه را بررسی کن.'};
 if(start===undefined||end===undefined||!p.date)return{pending:p,error:quickQuestion(p)};
 if(end>=1440||end<=start)return{error:'بازهٔ ساعت معتبر نیست؛ شروع و پایان باید در همان روز باشند.'};
 let date=p.date;
 if(p.correction&&p.repeat_until&&date>p.repeat_until)return{error:'روز جدید بعد از پایان تکرار رویداد است.'};
 if(date===key(base)&&start<=timeNow(now)){
  if(p.repeat_until&&!p.correction)date=key(add(base,7));
  else return{error:'برای برنامه زمان آینده را وارد کن.'};
 }
 return{draft:{kind:p.kind,title:p.title,date,start:clock(start),end:clock(end),repeat_rule:p.repeat_until?'weekly':'none',repeat_until:p.repeat_until,reminder_minutes:p.kind==='task'?(p.reminder_minutes||15):p.reminder_minutes}};
}

export function parseTelegramQuick(input:string,base=today(),now=new Date()):QuickResult{
 let text=polish(input);
 if(text.length>300)return{error:'پیام را کوتاه‌تر بنویس.'};
 const task=/^(?:تسک|کار)(?=$|[\s:：-])/.test(text);
 if(task)text=text.replace(/^(?:تسک|کار)\s*[:：-]?\s*/,'');
 const s=comparable(text);
 if(!task&&conversationalQuestion.test(s))return{};
 const remind=s.match(/(?:نیم\s*ساعت|(?:5|15|30|60)\s*دقیقه|(?:یک|1)\s*(?:روز|ساعت))\s*قبل\s*(?:یادم\s*بنداز|یادآوری\s*کن)/u);
 let reminder=0;
 if(remind){reminder=/روز/.test(remind[0])?1440:/نیم/.test(remind[0])?30:/دقیقه/.test(remind[0])?Number(remind[0].match(/\d+/)![0]):60;
  text=text.slice(0,remind.index)+text.slice(remind.index!+remind[0].length);
 }else if(/یادم بنداز|یادآوری کن/.test(s))return{error:'زمان یادآوری را مشخص کن؛ مثلاً «۳۰ دقیقه قبل یادم بنداز».'};
 let periodHint:string|undefined;
 const normalized=comparable(text),days=[...normalized.matchAll(dateToken)];
 if(days.length>1)return{error:'فقط یک روز برای این برنامه مشخص کن.'};
 const day=days[0],recurring=Boolean(day?.[0].startsWith('هر '));
 let date='';
 if(day){
  const result=resolveDay(day[0],base);
  if(result.error)return{error:result.error};
  date=result.draft!.date;
  const after=day.index!+day[0].length;
  const following=comparable(text.slice(after));
  const hint=following.match(new RegExp('^\\s+('+period+')(?![\\p{L}])(?=\\s+.+)','u'));
  // «فردا عصر دندون‌پزشکی دارم» already gives the period; only ask for the hour.
  // Common title phrases such as «شب یلدا» and «صبح بخیر» are not clock hints.
  if(hint&&!/^\s+(?:یلدا|بخیر)(?![\p{L}])/u.test(following.slice(hint[0].length)))periodHint=hint[1];
  text=text.slice(0,day.index)+' '+text.slice(after+(periodHint?hint![0].length:0));
 }
 const clocks=[...comparable(text).matchAll(timeToken)];
 if(clocks.length>1)return{error:'فقط یک ساعت یا بازه برای این برنامه مشخص کن.'};
 const timeMatch=clocks[0],time=timeMatch?readTime(timeMatch[0]):undefined;
 if(periodHint&&time&&!time.start.period&&time.start.hour<=12){time.start.period=periodHint;if(time.end&&!time.end.period&&time.end.hour<=12)time.end.period=periodHint;}
 if(timeMatch)text=text.slice(0,timeMatch.index)+' '+text.slice(timeMatch.index!+timeMatch[0].length);
 let title=cleanEdges(text.replace(/\s+/g,' ').trim());
 const hasIntent=task||titleEnds.test(comparable(title));
 const cleanTitle=title.replace(explicitIntent,'');
 const requested=cleanTitle!==title;
 title=cleanEdges(cleanTitle.replace(titleEnds,'').trim());
 // Incomplete free text needs an explicit cue to create a plan. Full old-style
 // date/time entries remain supported, but a question or bare slot is not a title.
 if(!task&&!requested&&!(date&&time)&&!(hasIntent&&(date||time)))return{};
 if(!title||title==='برنامهٔ جدید')return{error:'عنوان برنامه را مشخص کن.'};
 if(!time&&/(?:^|\s)ساعت(?:\s|$)/.test(comparable(title)))
  return{error:'ساعت را روشن‌تر بنویس؛ مثلاً «۵ عصر» یا «۱۷:۰۰».'};
 return finishQuick({kind:task?'task':'event',title,date,time,periodHint,repeat_until:recurring?key(add(base,365)):'',reminder_minutes:reminder},base,now);
}

function resolveQuickAnswer(p:PendingQuick,input:string,now:Date):QuickResult|undefined{
 const s=cleanEdges(normalize(input)),base=parse(tehranDateKey(now));
 if(!p.date){
  const day=[...s.matchAll(dateToken)][0];
  if(!day||day[0]!==s||s.startsWith('هر '))return;
  const resolved=resolveDay(s,base);
  if(resolved.error)return {error:resolved.error};
  return finishQuick({...p,date:resolved.draft!.date},base,now);
 }
 if(partOnly.test(s)&&p.time){
  const mark=(part:ClockPart)=>clockMinute(part)===undefined?{...part,period:s}:part;
  return finishQuick({...p,time:{start:mark(p.time.start),...(p.time.end&&{end:mark(p.time.end)})}},base,now);
 }
 const time=readTime(s);
 if(time&&p.periodHint&&!time.start.period&&time.start.hour<=12){time.start.period=p.periodHint;if(time.end&&!time.end.period&&time.end.hour<=12)time.end.period=p.periodHint;}
 if(time)return finishQuick({...p,time},base,now);
 return;
}

type QuickSend=(method:string,body:Record<string,unknown>)=>Promise<unknown>;
type PreviewRow={id:string;editing:number;body:string;shared:number};
type UndoReceipt={source_record_id:string;space_id:string;body_hash:string;saved_at:number};
const undoLifetime=2*60*1000;
async function undoReady(env:MultiEnv){
 // This optional capability must never disable ordinary Quick Add, including
 // on installations predating the provider's migration receipt table.
 try {
  const {results}=await env.DB.prepare(telegramUndoReadinessQuery).all();
  return validTelegramUndoSchema(results);
 } catch { return false }
}
const localUnchanged=`owner_id=? AND space_id=? AND kind='events' AND revision=1 AND updated=?
 AND json_extract(body,'$.shared')=0 AND json_extract(body,'$.invitation_status')='none'
 AND json_extract(body,'$.repeat_rule')='none' AND json_extract(body,'$.reminder_minutes')=0
 AND json_extract(body,'$.external_source') IS NULL AND json_extract(body,'$.google_sync') IS NULL
 AND EXISTS(SELECT 1 FROM mu_spaces s JOIN mu_members m ON m.space_id=s.id WHERE s.id=mu_records.space_id AND s.kind='solo' AND s.active=1 AND m.user_id=mu_records.owner_id AND m.kind='solo')
 AND EXISTS(SELECT 1 FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.user_id=mu_records.owner_id AND t.chat_id=? AND u.verified=1)
 AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=mu_records.owner_id AND o.suspended=1)
 AND NOT EXISTS(SELECT 1 FROM mu_account_deletions d WHERE d.user_id=mu_records.owner_id)
 AND NOT EXISTS(SELECT 1 FROM mu_gcal_connections c WHERE c.user_id=mu_records.owner_id)
 AND NOT EXISTS(SELECT 1 FROM mu_gcal_event_mappings m WHERE m.rooz_record_kind='events' AND m.rooz_event_id=mu_records.id)
 AND NOT EXISTS(SELECT 1 FROM mu_gcal_outbox o WHERE o.rooz_record_kind='events' AND o.rooz_event_id=mu_records.id)`;
const unavailableUndo='ثبت آخر دیگر قابل لغو نیست؛ اگر لازم است، رویداد را در تقویم باز کن.';
async function quickUndo(env:MultiEnv,user:string,chat:string|number,send:QuickSend,action:'undo'|'undo_ok'|'undo_keep',id?:string){
 const now=Date.now(),db=env.DB;
 const tell=(text:string)=>send('sendMessage',{chat_id:chat,text});
 if(!await undoReady(env)){await tell(unavailableUndo);return}
 const row=await db.prepare(`SELECT id,body,editing,expires FROM mu_telegram_drafts
  WHERE user_id=? AND chat_id=? AND editing IN (8,9) AND expires>? ${id?'AND id=?':''}
  ORDER BY expires DESC LIMIT 1`).bind(user,String(chat),now,...(id?[id]:[]))
  .first<{id:string;body:string;editing:number;expires:number}>();
 if(!row){await tell(unavailableUndo);return}
 if(action==='undo_keep'){
  if(row.editing!==9){await tell(unavailableUndo);return}
  await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=9')
   .bind(row.id,user,String(chat)).run();
  await tell('باشه، رویداد باقی ماند.');return;
 }
 if(action==='undo_ok'&&row.editing!==9){await tell(unavailableUndo);return}
 const rec:UndoReceipt=JSON.parse(row.body);
 const args=[rec.source_record_id,user,rec.space_id,rec.saved_at,String(chat)] as const;
 const event=await db.prepare('SELECT body FROM mu_records WHERE id=? AND '+localUnchanged).bind(...args).first<{body:string}>();
 if(!event||await digest(event.body)!==rec.body_hash){await tell(unavailableUndo);return}
 if(action==='undo_ok'){
  const [del]=await db.batch([
   db.prepare(`DELETE FROM mu_records WHERE id=? AND ${localUnchanged} AND body=?
    AND EXISTS(SELECT 1 FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=9 AND expires>? AND body=?)`)
    .bind(...args,event.body,row.id,user,String(chat),Date.now(),row.body),
   db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=9').bind(row.id,user,String(chat))
  ]);
  await tell(del.meta.changes?'ثبت آخر لغو شد.':unavailableUndo);return;
 }
 // Rotate the confirmation token: a previously displayed Yes button cannot
 // delete anything after a new offer, relink, cancel, expiry, or newer save.
 const nextId=crypto.randomUUID().replaceAll('-','');
 const result=await db.prepare('UPDATE mu_telegram_drafts SET id=?,editing=9 WHERE id=? AND user_id=? AND chat_id=? AND editing IN (8,9) AND expires>?')
  .bind(nextId,row.id,user,String(chat),Date.now()).run();
 if(!result.meta.changes){await tell(unavailableUndo);return}
 const {title,date,start}=JSON.parse(event.body);
 await send('sendMessage',{chat_id:chat,text:`ثبت «${title}» در ${telegramDate(date)} ساعت ${persianDigits(start)} لغو شود؟ این کار فقط همین رویداد شخصی را حذف می‌کند.`,reply_markup:{inline_keyboard:[[{text:'بله، همین رویداد',callback_data:`q:${nextId}:undo_ok`},{text:'نه، نگه دار',callback_data:`q:${nextId}:undo_keep`}]]}});
}
const undoIntent=/^(?:لغو ثبت آخر|لغو آخرین ثبت|ثبت آخر رو لغو کن)$/u;
const persianDigits=(s:string)=>s.replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)]);
function canonicalPart(value:string):ClockPart{
 const [hour,minute]=value.split(':').map(Number);
 return {hour,minute,period:hour===12?'ظهر':hour<12?'صبح':undefined};
}
export const isQuickUndoRequest=(s:string)=>undoIntent.test(s);
function correctionCommand(input:string):{slot:'date'|'time';value:string}|undefined{
 const s=cleanEdges(normalize(input));
 if(/[؟?]/.test(s))return;
 const valueAfter=(prefix:string)=>{
  const rest=s.slice(prefix.length).trimStart();
  return cleanEdges(rest[0]===':'||rest[0]==='：'?rest.slice(1):rest);
 };
 // normalize() collapses whitespace, so a bounded prefix match plus a
 // single tail scan avoids competing repetitions over the same input.
 const date=s.match(/^(?:بندازش(?: (?:برای|به))?|تاریخش|روزش)(?=$|[ :：])/u);
 if(date)return{slot:'date',value:valueAfter(date[0])};
 const time=s.match(/^ساعتش(?=$|[ :：])/u);
 if(time)return{slot:'time',value:valueAfter(time[0])};
 if(!/^نه[ ،,:؛]/u.test(s))return;
 const v=cleanEdges(s.slice(2));
 const day=[...v.matchAll(dateToken)][0];
 if(day?.[0]===v&&!v.startsWith('هر '))return{slot:'date',value:v};
 if(/^ساعت(?=$|\s)/u.test(v)||readTime(v))return{slot:'time',value:v};
}
async function correctPreview(env:MultiEnv,user:string,chat:string|number,request:NonNullable<ReturnType<typeof correctionCommand>>,wallTime:Date,send:QuickSend){
 const now=+wallTime,db=env.DB,base=parse(tehranDateKey(wallTime));
 const tell=(text:string)=>send('sendMessage',{chat_id:chat,text});
 const row=await db.prepare(`SELECT id,body,editing,shared FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (0,1,?) AND expires>?
  ORDER BY expires DESC,rowid DESC LIMIT 1`).bind(user,String(chat),quickQuestionState,now).first<PreviewRow>();
 if(!row||row.editing!==0){await tell('برای اصلاح، اول یک پیش‌نمایش رویداد باز کن یا سؤال فعلی را جواب بده.');return}
 const draft:Draft=JSON.parse(row.body);
 if(draft.kind!=='event'){await tell('اصلاح ساعت یا روز با جملهٔ کوتاه فقط برای پیش‌نمایش رویداد است.');return}
 const p:PendingQuick={...draft,correction:true,durationMinutes:minutes(draft.end)-minutes(draft.start),time:{start:canonicalPart(draft.start),end:canonicalPart(draft.end)}};
 let result:QuickResult;
 if(request.slot==='time'){
  p.time=readTime(request.value);
  result=finishQuick(p,base,wallTime);
 }else{
  p.date='';
  const resolved=resolveQuickAnswer(p,request.value,wallTime);
  result=resolved?.draft||resolved?.pending?resolved:{pending:p,error:resolved?.error??quickQuestion(p)};
 }
 if(!result.draft&&!result.pending){await tell(result.error||'زمان جدید را روشن‌تر بنویس.');return}
 const id=crypto.randomUUID().replaceAll('-',''),editing=result.pending?quickQuestionState:0;
 const changed=await db.prepare('UPDATE mu_telegram_drafts SET id=?,body=?,editing=?,expires=? WHERE id=? AND user_id=? AND chat_id=? AND editing=0 AND body=? AND shared=? AND expires>?')
  .bind(id,JSON.stringify(result.pending??result.draft),editing,now+draftLifetime,row.id,user,String(chat),row.body,row.shared,now).run();
 if(!changed.meta.changes)return;
 if(result.pending)await sendQuickQuestion(id,chat,result.pending,send);
 else await telegramQuickPreview(env,id,chat,user,send);
}

export async function telegramQuickUpdate(env:MultiEnv,update:any,send:(method:string,body:any)=>Promise<any>){
 if(telegramOmitted(env))return false;
 const db=env.DB,now=Date.now(),message=update.message,callback=update.callback_query;
 const chat=message?.chat||callback?.message?.chat,actor=message?.from||callback?.from;
 if(chat?.type!=='private'||String(chat.id)!==String(actor?.id))return;
 const account=await db.prepare('SELECT t.user_id,u.name FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.chat_id=? AND u.verified=1').bind(String(chat.id)).first<any>();
 if(!account){if(message?.text&&(!message.text.startsWith('/')||/^\/start(?:@\w+)?(?:\s|$)/.test(message.text)))await send('sendMessage',{chat_id:chat.id,text:'ابتدا از تنظیمات روز، تلگرام را به حسابت وصل کن.'});return}
 if(callback){
  const match=typeof callback.data==='string'?callback.data.match(/^q:([a-f0-9]{32}):(save|edit|cancel|solo|shared|undo|undo_ok|undo_keep)$/):null;
  if(!match)return;
  if(!await rateLimit(env,'telegram-buttons:'+account.user_id,60,60000)){await send('answerCallbackQuery',{callback_query_id:callback.id,text:'کمی بعد دوباره تلاش کن.'});return}
  await send('answerCallbackQuery',{callback_query_id:callback.id});
  const [,id,action]=match;
  if(action==='undo'||action==='undo_ok'||action==='undo_keep'){await quickUndo(env,account.user_id,chat.id,send,action,id);return}
  const d=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND expires>? AND editing IN (0,1,?)').bind(id,account.user_id,String(chat.id),now,quickQuestionState).first<any>();
  if(!d){await send('sendMessage',{chat_id:chat.id,text:'این پیش‌نویس منقضی شده یا قبلاً ثبت شده است.'});return}
  if(action==='cancel'){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=?').bind(id,account.user_id,String(chat.id)).run();await send('sendMessage',{chat_id:chat.id,text:'لغو شد.'});return}
  if(d.editing===quickQuestionState){await sendQuickQuestion(id,chat.id,JSON.parse(d.body),send);return}
  if(action==='edit'){await db.prepare('UPDATE mu_telegram_drafts SET editing=1 WHERE id=? AND user_id=?').bind(id,account.user_id).run();await send('sendMessage',{chat_id:chat.id,text:'جملهٔ اصلاح‌شده را بفرست؛ دوباره پیش‌نمایش می‌دهم.'});return}
  const couple=await coupleFor(env,account.user_id);
  if(action==='shared'&&!couple){await send('sendMessage',{chat_id:chat.id,text:'فضای دونفرهٔ فعال نداری.'});return}
  if(action==='shared'||action==='solo')await db.prepare('UPDATE mu_telegram_drafts SET shared=? WHERE id=? AND user_id=?').bind(action==='shared'?1:0,id,account.user_id).run();
  if(action==='shared'||action==='solo'){await telegramQuickPreview(env,id,chat.id,account.user_id,send);return}
  if(d.editing){await send('sendMessage',{chat_id:chat.id,text:'ابتدا جملهٔ اصلاح‌شده را بفرست، یا از /menu به منو برگرد.'});return}
  const draft:Draft=JSON.parse(d.body),scope=d.shared?couple?.space_id:(await db.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(account.user_id).first<any>())?.space_id;
  if(!scope){await send('sendMessage',{chat_id:chat.id,text:'دسترسی این فضا تغییر کرده است.'});return}
  const kind=draft.kind==='task'?'personal_tasks':'events';if(d.shared&&kind!=='events')return;
  const body=kind==='events'?{title:draft.title,date:draft.date,start:draft.start,end:draft.end,notes:'',category:'personal',color:'#baa6da',visibility:'details',shared:d.shared,repeat_rule:draft.repeat_rule,repeat_until:draft.repeat_until,reminder_minutes:draft.reminder_minutes,invitation_status:d.shared?'pending':'none'}:{title:draft.title,due:draft.date,remind_at:draft.reminder_minutes&&draft.date&&draft.start?new Date(Date.parse(draft.date+'T'+draft.start+':00+03:30')-draft.reminder_minutes*60000).toISOString():'',reminder_count:draft.reminder_minutes?1:0,interval_minutes:60,done:0};
  const rid=crypto.randomUUID();
  const eventBody=JSON.stringify(body);
  const mayUndo=kind==='events'&&!d.shared&&draft.repeat_rule==='none'&&!draft.reminder_minutes&&await undoReady(env);
  const undoId=mayUndo?crypto.randomUUID().replaceAll('-',''):'';
  const saveStartedAt=Date.now();
  const result=await db.batch([
   db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND expires>? AND editing=0 AND body=? AND shared=? RETURNING id').bind(id,account.user_id,String(chat.id),now,d.body,d.shared),
   db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=? AND s.active=1)").bind(rid,scope,account.user_id,kind,eventBody,now,account.user_id,scope),
   // Invalidate prior offers even if this newer save is a task or shared event.
   db.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (8,9) AND EXISTS(SELECT 1 FROM mu_records WHERE id=? AND owner_id=?)')
    .bind(account.user_id,String(chat.id),rid,account.user_id),
   ...(mayUndo?[db.prepare(`INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing)
    SELECT ?,?,?,?,?,8 WHERE EXISTS(SELECT 1 FROM mu_records WHERE id=? AND ${localUnchanged})`)
     .bind(undoId,account.user_id,String(chat.id),JSON.stringify({source_record_id:rid,space_id:scope,body_hash:await digest(eventBody),saved_at:now}),now+undoLifetime,rid,account.user_id,scope,now,String(chat.id))]:[])
  ]);
  console.info('Telegram event persistence timing',JSON.stringify({durationMs:Date.now()-saveStartedAt,saved:!!result[1].meta.changes}));
  await send('sendMessage',{chat_id:chat.id,text:result[1].meta.changes?'در روز ثبت شد.':'این پیش‌نویس دیگر معتبر نیست.',
   ...(result[3]?.meta.changes&&{reply_markup:{inline_keyboard:[[{text:'لغو ثبت آخر',callback_data:`q:${undoId}:undo`}]]}})});
  if(result[1].meta.changes&&d.shared&&couple&&kind==='events'){
   const partner=await db.prepare('SELECT t.chat_id FROM mu_members m JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND t.chat_id IS NOT NULL').bind(couple.space_id,account.user_id).first<any>();
   if(partner?.chat_id)try{await send('sendMessage',{chat_id:partner.chat_id,text:`دعوت برنامهٔ مشترک: ${draft.title}\n${telegramDate(draft.date)} · ${draft.start.replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)])}`,reply_markup:{inline_keyboard:[[{text:'✅ قبول',callback_data:`e:${rid}:accept`},{text:'❌ رد',callback_data:`e:${rid}:decline`},{text:'🕒 زمان دیگر',callback_data:`e:${rid}:propose`}]]}})}catch{console.error('Telegram partner invitation delivery failed')}
  }
  return;
 }
 if(typeof message?.text!=='string')return;
 const input=normalize(message.text);
 if(/^(?:\/cancel(?:@\w+)?|لغو)$/u.test(input)){
  const cancelled=await db.prepare('DELETE FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=? AND expires>?').bind(account.user_id,String(chat.id),quickQuestionState,now).run();
  if(cancelled.meta.changes)await send('sendMessage',{chat_id:chat.id,text:'لغو شد.'});
  return;
 }
 if(input.startsWith('/'))return;
 if(!await rateLimit(env,'telegram-quick:'+account.user_id,20,60000))return;
 if(isQuickUndoRequest(input)){await quickUndo(env,account.user_id,chat.id,send,'undo');return}
 const wallTime=new Date(now),base=parse(tehranDateKey(wallTime));
 const correction=correctionCommand(input);
 if(correction){await correctPreview(env,account.user_id,chat.id,correction,wallTime,send);return}
 const active=await db.prepare('SELECT id,editing,body,shared FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,?) AND expires>? ORDER BY expires DESC LIMIT 1').bind(account.user_id,String(chat.id),quickQuestionState,now).first<PreviewRow>();
 const pending:PendingQuick|undefined=active?.editing===quickQuestionState?JSON.parse(active.body):undefined;
 const directAnswer=pending?resolveQuickAnswer(pending,message.text,wallTime):undefined;
 const parsed=directAnswer??(pending?.correction?{}:parseTelegramQuick(message.text,base,wallTime));
 if(!parsed.draft&&!parsed.pending){
  if(pending)await sendQuickQuestion(active!.id,chat.id,pending,send,parsed.error);
  else if(parsed.error)await send('sendMessage',{chat_id:chat.id,text:parsed.error});
  return;
 }
 const nextEditing=parsed.pending?quickQuestionState:0;
 // A new confirmation keyboard is separate from the outstanding question.
 const id=(!pending||parsed.pending?active?.id:undefined)||crypto.randomUUID().replaceAll('-','');
 const body=JSON.stringify(parsed.pending??parsed.draft);
 if(active){
  const changed=await db.prepare('UPDATE mu_telegram_drafts SET id=?,body=?,editing=?,shared=?,expires=? WHERE id=? AND user_id=? AND chat_id=? AND editing=? AND body=? AND shared=? AND expires>?')
   .bind(id,body,nextEditing,pending?.correction?active.shared:0,now+draftLifetime,active.id,account.user_id,String(chat.id),active.editing,active.body,active.shared,now).run();
  if(!changed.meta.changes)return;
 }else{
  const changed=await db.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing IN (1,?) AND expires>?)')
   .bind(id,account.user_id,String(chat.id),body,now+draftLifetime,nextEditing,account.user_id,String(chat.id),quickQuestionState,now).run();
  if(!changed.meta.changes)return;
 }
 if(parsed.pending)await sendQuickQuestion(id,chat.id,parsed.pending,send);
 else await telegramQuickPreview(env,id,chat.id,account.user_id,send);
}
async function sendQuickQuestion(id:string,chat:string|number,p:PendingQuick,send:(method:string,body:Record<string,unknown>)=>Promise<unknown>,error?:string){
 const question=quickQuestion(p);
 const recap=p.date?' · '+telegramDate(p.date):'';
 await send('sendMessage',{chat_id:chat,text:`«${p.title}»${recap}\n${error&&error!==question?error+'\n':''}${question}`,reply_markup:{inline_keyboard:[[{text:'❌ لغو',callback_data:`q:${id}:cancel`}]]}});
}
export async function telegramQuickPreview(env:MultiEnv,id:string,chat:string|number,userId:string,send:(method:string,body:any)=>Promise<any>){
 if(telegramOmitted(env))return false;
 const d=await env.DB.prepare('SELECT body,shared FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=0 AND expires>?').bind(id,userId,String(chat),Date.now()).first<{body:string;shared:number}>();if(!d)return;
 const v:Draft=JSON.parse(d.body),couple=v.kind==='event'&&await coupleFor(env,userId);
 const buttons=[[{text:'✅ ثبت',callback_data:`q:${id}:save`},{text:'✏️ ویرایش',callback_data:`q:${id}:edit`},{text:'❌ لغو',callback_data:`q:${id}:cancel`}]];
 if(couple)buttons.push([{text:d.shared?'◯ شخصی':'● شخصی',callback_data:`q:${id}:solo`},{text:d.shared?'● مشترک':'◯ مشترک',callback_data:`q:${id}:shared`}]);
 await send('sendMessage',{chat_id:chat,text:`پیش‌نمایش ${v.kind==='task'?'کار':'رویداد'} ${d.shared?'مشترک':'شخصی'}\n${v.title}\n${v.date?telegramDate(v.date):'بدون تاریخ'} ${v.start?'ساعت '+persianDigits(v.start)+(v.kind==='event'?' تا '+persianDigits(v.end):''):''}${v.repeat_rule==='weekly'?' · هر هفته':''}${v.reminder_minutes?' · یادآوری '+v.reminder_minutes+' دقیقه قبل':''}\nپس از بررسی، ثبت را بزن.`,reply_markup:{inline_keyboard:buttons}});
}
