import {telegramDate} from './telegram';
import {quickParse,normalize} from './features';
import {today,add,key,minutes} from './calendar';
import {coupleFor} from './multiuser-data';
import {rateLimit} from './multiuser-auth';
import type {MultiEnv} from './multiuser-auth';

type Draft={kind:'event'|'task';title:string;date:string;start:string;end:string;repeat_rule:string;repeat_until:string;reminder_minutes:number};
const digit=(s:string)=>s.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
export function parseTelegramQuick(input:string,base=today()):{draft?:Draft;error?:string}{
 let s=digit(normalize(input));if(s.length>300)return{error:'پیام را کوتاه‌تر بنویس.'};
 const task=/^(?:تسک|کار)\s*[:：-]?\s*/.test(s);
 if(task)s=s.replace(/^(?:تسک|کار)\s*[:：-]?\s*/,'');
 const recurring=/هر\s*(جمعه|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه)/.test(s);
 if(!/(امروز|فردا|پس فردا|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه|جمعه|\d{4}[-/]\d{1,2}[-/]\d{1,2})/.test(s)&&!task)return{error:'روز برنامه را مشخص کن؛ مثلاً «فردا ساعت ۸ شب ...».'};
 const remind=s.match(/(?:نیم\s*ساعت|(?:۵|5|۱۵|15|۳۰|30|۶۰|60)\s*دقیقه|(?:یک|۱|1)\s*ساعت|(?:یک|۱|1)\s*روز)\s*قبل\s*(?:یادم\s*بنداز|یادآوری\s*کن)/);
 let reminder=0;if(remind){if(/نیم|۳۰|30/.test(remind[0]))reminder=30;else if(/۱۵|15/.test(remind[0]))reminder=15;else if(/۵|5/.test(remind[0]))reminder=5;else if(/روز/.test(remind[0]))reminder=1440;else reminder=60;s=s.replace(remind[0],'').replace(/[،,]\s*$/,'').trim()}
 else if(/یادم بنداز|یادآوری کن/.test(s))return{error:'زمان یادآوری را مشخص کن؛ مثلاً «۳۰ دقیقه قبل یادم بنداز».'};
 if(task&&!/ساعت\s*(?:\d|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده)/.test(s)){
  let due='';if(/امروز|فردا|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه|جمعه|\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)){
   const parsed=quickParse(s+' ساعت ۱۲ ظهر',base);if(parsed.error)return{error:parsed.error};due=parsed.draft!.date;
  }
  const title=s.replace(/^(پس فردا|فردا|امروز|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه|جمعه|\d{4}[-/]\d{1,2}[-/]\d{1,2})\s*/,'').trim();if(!title)return{error:'عنوان کار را بنویس.'};
  if(recurring)return{error:'تکرار کار هنوز پشتیبانی نمی‌شود؛ برای رویداد تکرارشونده جمله را بدون «تسک» بفرست.'};
  if(reminder)return{error:'برای یادآوری کار، تاریخ و ساعت را هم بنویس.'};
  return{draft:{kind:'task',title,date:due,start:'',end:'',repeat_rule:'none',repeat_until:'',reminder_minutes:0}};
 }
 const rawTime=s.match(/ساعت\s*(\d{1,2})(?::(\d{2}))?/);if(rawTime&&Number(rawTime[1])<12&&!/(صبح|ظهر|عصر|شب)/.test(s))return{error:'ساعت صبح است یا شب؟ آن را در جمله مشخص کن.'};
 const parsed=quickParse(s,base);if(parsed.error)return{error:parsed.error};
 if(parsed.warnings?.some(w=>/ساعت کمتر از ۱۲/.test(w))&&!/(صبح|ظهر|عصر|شب|شام|بعد از ظهر)/.test(s))return{error:'ساعت صبح است یا شب؟ آن را در جمله مشخص کن.'};
 if(parsed.warnings?.some(w=>/تاریخ مشخص نشده/.test(w)))return{error:'روز رویداد را مشخص کن.'};
 const e=parsed.draft!;
 if(recurring&&e.date===key(base)&&minutes(e.start)<=minutes(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())))e.date=key(add(base,7));
 let title=e.title.replace(/^(هر\s*)?(جمعه|شنبه|یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه)\s*/,'').replace(/[,،]\s*$/,'').trim();
 if(title.endsWith('دارم'))title=title.slice(0,-'دارم'.length).trimEnd();
 if(!title||title==='برنامهٔ جدید')return{error:'عنوان برنامه را مشخص کن.'};
 if(e.date<key(base)||e.date===key(base)&&minutes(e.start)<=minutes(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())))return{error:'برای برنامه زمان آینده را وارد کن.'};
 return{draft:{kind:task?'task':'event',title,date:e.date,start:e.start,end:e.end,repeat_rule:recurring?'weekly':'none',repeat_until:recurring?key(add(base,365)):'',reminder_minutes:task?(reminder||15):reminder}};
}
export async function telegramQuickUpdate(env:MultiEnv,update:any,send:(method:string,body:any)=>Promise<any>){
 const db=env.DB,now=Date.now(),message=update.message,callback=update.callback_query;
 const chat=message?.chat||callback?.message?.chat,actor=message?.from||callback?.from;
 if(chat?.type!=='private'||String(chat.id)!==String(actor?.id))return;
 const account=await db.prepare('SELECT t.user_id,u.name FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.chat_id=? AND u.verified=1').bind(String(chat.id)).first<any>();
 if(!account){if(message?.text&&(!message.text.startsWith('/')||/^\/start(?:@\w+)?(?:\s|$)/.test(message.text)))await send('sendMessage',{chat_id:chat.id,text:'ابتدا از تنظیمات روز، تلگرام را به حسابت وصل کن.'});return}
 if(callback){
  const match=typeof callback.data==='string'?callback.data.match(/^q:([a-f0-9]{32}):(save|edit|cancel|solo|shared)$/):null;
  if(!match)return;
  if(!await rateLimit(env,'telegram-buttons:'+account.user_id,60,60000)){await send('answerCallbackQuery',{callback_query_id:callback.id,text:'کمی بعد دوباره تلاش کن.'});return}
  await send('answerCallbackQuery',{callback_query_id:callback.id});
  const [_,id,action]=match,d=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND expires>?').bind(id,account.user_id,String(chat.id),now).first<any>();
  if(!d){await send('sendMessage',{chat_id:chat.id,text:'این پیش‌نویس منقضی شده یا قبلاً ثبت شده است.'});return}
  if(action==='cancel'){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(id,account.user_id).run();await send('sendMessage',{chat_id:chat.id,text:'لغو شد.'});return}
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
  const saveStartedAt=Date.now();
  const result=await db.batch([
   db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND expires>? AND editing=0 RETURNING id').bind(id,account.user_id,String(chat.id),now),
   db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.space_id=? AND s.active=1)").bind(rid,scope,account.user_id,kind,JSON.stringify(body),now,account.user_id,scope)
  ]);
  console.info('Telegram event persistence timing',JSON.stringify({durationMs:Date.now()-saveStartedAt,saved:!!result[1].meta.changes}));
  await send('sendMessage',{chat_id:chat.id,text:result[1].meta.changes?'در روز ثبت شد.':'این پیش‌نویس دیگر معتبر نیست.'});
  if(result[1].meta.changes&&d.shared&&couple&&kind==='events'){
   const partner=await db.prepare('SELECT t.chat_id FROM mu_members m JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND t.chat_id IS NOT NULL').bind(couple.space_id,account.user_id).first<any>();
   if(partner?.chat_id)try{await send('sendMessage',{chat_id:partner.chat_id,text:`دعوت برنامهٔ مشترک: ${draft.title}\n${telegramDate(draft.date)} · ${draft.start.replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)])}`,reply_markup:{inline_keyboard:[[{text:'✅ قبول',callback_data:`e:${rid}:accept`},{text:'❌ رد',callback_data:`e:${rid}:decline`},{text:'🕒 زمان دیگر',callback_data:`e:${rid}:propose`}]]}})}catch{console.error('Telegram partner invitation delivery failed')}
  }
  return;
 }
 if(typeof message?.text!=='string'||message.text.startsWith('/'))return;
 if(!await (await import('./multiuser-auth')).rateLimit(env,'telegram-quick:'+account.user_id,20,60000))return;
 const editing=await db.prepare('SELECT id FROM mu_telegram_drafts WHERE user_id=? AND chat_id=? AND editing=1 AND expires>? ORDER BY expires DESC LIMIT 1').bind(account.user_id,String(chat.id),now).first<any>();
 const parsed=parseTelegramQuick(message.text);
 if(parsed.error){await send('sendMessage',{chat_id:chat.id,text:parsed.error});return}
 const id=editing?.id||crypto.randomUUID().replaceAll('-','');
 if(editing)await db.prepare('UPDATE mu_telegram_drafts SET body=?,editing=0,shared=0,expires=? WHERE id=? AND user_id=?').bind(JSON.stringify(parsed.draft),now+600000,id,account.user_id).run();
 else await db.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires) VALUES(?,?,?,?,?)').bind(id,account.user_id,String(chat.id),JSON.stringify(parsed.draft),now+600000).run();
 await telegramQuickPreview(env,id,chat.id,account.user_id,send);
}
export async function telegramQuickPreview(env:MultiEnv,id:string,chat:string|number,userId:string,send:(method:string,body:any)=>Promise<any>){
 const d=await env.DB.prepare('SELECT body,shared FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(id,userId).first<any>();if(!d)return;
 const v:Draft=JSON.parse(d.body),couple=v.kind==='event'&&await coupleFor(env,userId);
 const buttons=[[{text:'✅ ثبت',callback_data:`q:${id}:save`},{text:'✏️ ویرایش',callback_data:`q:${id}:edit`},{text:'❌ لغو',callback_data:`q:${id}:cancel`}]];
 if(couple)buttons.push([{text:d.shared?'◯ شخصی':'● شخصی',callback_data:`q:${id}:solo`},{text:d.shared?'● مشترک':'◯ مشترک',callback_data:`q:${id}:shared`}]);
 await send('sendMessage',{chat_id:chat,text:`پیش‌نمایش ${v.kind==='task'?'کار':'رویداد'} ${d.shared?'مشترک':'شخصی'}\n${v.title}\n${v.date?telegramDate(v.date):'بدون تاریخ'} ${(v.start||'').replace(/[0-9]/g,n=>'۰۱۲۳۴۵۶۷۸۹'[Number(n)])}${v.repeat_rule==='weekly'?' · هر هفته':''}${v.reminder_minutes?' · یادآوری '+v.reminder_minutes+' دقیقه قبل':''}\nپس از بررسی، ثبت را بزن.`,reply_markup:{inline_keyboard:buttons}});
}
