import {telegramOmitted,disabledTelegramResponse,LIMITED_TELEGRAM_CODE,type StagingIntegrationModeEnv} from './staging-integration-mode';
import {sessionUser, type InternalConfig} from './internal-auth';
import {expandEvents} from './features';
import {type Event} from './calendar';
export type TelegramEnv=StagingIntegrationModeEnv&InternalConfig&{DB:D1Database;TELEGRAM_BOT_TOKEN?:string};
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
export async function telegramCall(env:TelegramEnv,method:string,body:unknown){
 if(telegramOmitted(env))throw Error(LIMITED_TELEGRAM_CODE);
 if(!env.TELEGRAM_BOT_TOKEN)throw Error('TELEGRAM_NOT_CONFIGURED');
 const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const value:any=await r.json();if(!r.ok||!value.ok)throw Error(value.error_code===401?'BOT_TOKEN_INVALID':value.error_code===409?'BOT_POLLING_CONFLICT':value.error_code===403?'BOT_BLOCKED':'TELEGRAM_REQUEST_FAILED');return value.result;
}
export function telegramDate(date:string){
 return new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Tehran'}).format(new Date(date+'T12:00:00+03:30'));
}
export async function telegramDisplayName(db:D1Database,userId:string){
 const member=await db.prepare('SELECT name FROM members WHERE id=?').bind(userId).first<{name:string}>();
 return member?.name?.trim()||(userId==='internal:raman'?'رامان':'باران');
}
const persianTime=(time:string)=>time.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
export async function telegramRequest(req:Request,env:TelegramEnv){
 if(telegramOmitted(env))return disabledTelegramResponse();
 const user=await sessionUser(req.headers.get('cookie')||'',env);if(!user)return json({error:'ابتدا وارد حساب روز شو.'},401);
 const db=env.DB;if(!db)return json({error:'ذخیره‌سازی در دسترس نیست.'},503);
 try{
 if(req.method==='GET'&&new URL(req.url).searchParams.has('moods'))return json({moods:(await db.prepare('SELECT user_id,mood,updated_at FROM user_moods').all()).results});
 if(req.method==='GET'){const row=await db.prepare('SELECT chat_id FROM telegram_accounts WHERE user_id=?').bind(user.userId).first();return json({configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!row})}
 if(req.method!=='POST')return json({error:'روش نامعتبر'},405);
 if(req.headers.get('origin')!==new URL(req.url).origin)return json({error:'درخواست نامعتبر'},403);
 const b:any=await req.json();
 if(b.action==='disconnect'){await db.batch([db.prepare('DELETE FROM telegram_accounts WHERE user_id=?').bind(user.userId),db.prepare('DELETE FROM telegram_links WHERE user_id=?').bind(user.userId)]);return json({ok:true})}
 if(b.action==='check'){await runTelegram(env);const row=await db.prepare('SELECT chat_id FROM telegram_accounts WHERE user_id=?').bind(user.userId).first();return json({configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!row})}
 if(b.action==='connect'){
 const hook=await telegramCall(env,'getWebhookInfo',{});if(hook.url)return json({error:'این ربات به سرویس دیگری با webhook وصل است. برای روز یک ربات جدید در BotFather بساز و توکن آن را در نصب وارد کن.',code:'BOT_WEBHOOK_ACTIVE'},409);
 const bot=await telegramCall(env,'getMe',{});const token=crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'');
 await db.prepare('INSERT INTO telegram_links(user_id,token_hash,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at').bind(user.userId,await digest(token),Date.now()+600000).run();
 return json({url:`https://t.me/${bot.username}?start=${token}`});
 }
 if(b.action==='mood'){
 const labels=['دلم بغل می‌خواد','دلم خیلی تنگ شده، لطفاً همو ببینیم','غم اومده خونه‌م، انگشت رو در می‌زنه','خیلی دوستت دارم','خوشحالم'];if(!labels.includes(b.mood))return json({error:'حس‌وحال معتبر نیست.'},400);
 await db.prepare('INSERT INTO user_moods(user_id,mood,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET mood=excluded.mood,updated_at=excluded.updated_at').bind(user.userId,b.mood,new Date().toISOString()).run();
 const pid=user.userId==='internal:raman'?'internal:baran':'internal:raman',account=await db.prepare('SELECT chat_id FROM telegram_accounts WHERE user_id=?').bind(pid).first<{chat_id:string}>();if(!account)return json({error:'پارتنرت هنوز تلگرام را وصل نکرده است.'},400);
 const emojis=['🤗','🥺','🌧️','❤️','😊'],label=labels.indexOf(b.mood);await telegramCall(env,'sendMessage',{chat_id:account.chat_id,text:`${emojis[label]} ${await telegramDisplayName(db,user.userId)} می‌گه: ${b.mood}`,reply_markup:{inline_keyboard:[[{text:'باز کردن روز',url:'https://raman.life'}]]}});return json({ok:true});
 }
 if(b.action==='remind_partner'){
 const partnerId=user.userId==='internal:raman'?'internal:baran':'internal:raman';
 const account=await db.prepare('SELECT chat_id FROM telegram_accounts WHERE user_id=?').bind(partnerId).first<{chat_id:string}>();if(!account)return json({error:'پارتنرت هنوز تلگرام را متصل نکرده است.'},400);
 const now=Date.now(),rows=(await db.prepare('SELECT * FROM events WHERE owner_id=?').bind(partnerId).all<Event>()).results;
 const event=nextPartnerEvent(rows,now);if(!event)return json({error:'پارتنرت در ۳۶۶ روز آینده برنامه‌ای ثبت نکرده است.'},404);
 const id='manual:'+user.userId,claim=crypto.randomUUID();
 const result=await db.prepare('INSERT INTO telegram_manual_limits(user_id,sent_at,claim) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET sent_at=excluded.sent_at,claim=excluded.claim WHERE telegram_manual_limits.sent_at<?').bind(id,now,claim,now-300000).run();
 if(!result.meta.changes)return json({error:'یادآوری قبلی تازه ارسال شده؛ پنج دقیقه بعد دوباره امتحان کن.'},429);
 try{await telegramCall(env,'sendMessage',{chat_id:account.chat_id,text:`روز | ${await telegramDisplayName(db,user.userId)} برنامهٔ بعدی‌ات را یادآوری کرد:\n${event.title}\n${telegramDate(event.date)}، ساعت ${persianTime(event.start)} به وقت تهران`,reply_markup:{inline_keyboard:[[{text:'باز کردن روز',url:'https://raman.life'}]]}})}catch(e){await db.prepare('DELETE FROM telegram_manual_limits WHERE user_id=? AND claim=?').bind(id,claim).run();throw e}
 return json({ok:true});
 }
 if(b.action==='test'){const account=await db.prepare('SELECT chat_id FROM telegram_accounts WHERE user_id=?').bind(user.userId).first<{chat_id:string}>();if(!account)return json({error:'اول تلگرام را وصل کن.'},400);await telegramCall(env,'sendMessage',{chat_id:account.chat_id,text:'روز | اتصال برقرار است. یادآوری‌های تقویمت را اینجا دریافت می‌کنی.'});return json({ok:true})}
 return json({error:'درخواست نامعتبر'},400);
 }catch(e){const code=e instanceof Error?e.message:'';const messages:Record<string,string>={BOT_TOKEN_INVALID:'توکن ربات نامعتبر است؛ آن را با نصب‌کننده دوباره تنظیم کن.',BOT_POLLING_CONFLICT:'ربات در سرویس دیگری فعال است؛ از یک ربات اختصاصی استفاده کن.',BOT_BLOCKED:'ربات مسدود شده؛ در تلگرام Unblock و Start را بزن.',TELEGRAM_NOT_CONFIGURED:'توکن ربات هنوز در کلادفلر تنظیم نشده.'};return json({error:messages[code]||'تلگرام پاسخ نداد یا جدول‌های اتصال آماده نیستند. نصب آپدیت را بررسی کن.',code:messages[code]?code:'TELEGRAM_UNAVAILABLE'},503)}
}
export function dueReminders(rows:Event[],now:number){
 const day=(n:number)=>new Date(n+12600000).toISOString().slice(0,10);
 return expandEvents(rows,day(now-86400000),day(now+2*86400000)).filter(e=>{
 if(!e.reminder_minutes||e.invitation_status==='declined')return false;
 const start=Date.parse(`${e.date}T${e.start}:00+03:30`),due=start-e.reminder_minutes*60000;
 return due<=now&&due>now-15*60000&&start>now;
 });
}
export async function runTelegram(env:TelegramEnv,now=Date.now()){
 if(telegramOmitted(env))return;
 if(!env.TELEGRAM_BOT_TOKEN||!env.DB)return;
 const db=env.DB,lock=crypto.randomUUID();
 const claimed=await db.prepare("UPDATE telegram_state SET lease=?,lease_until=? WHERE id=1 AND lease_until<?").bind(lock,now+180000,now).run();if(!claimed.meta.changes)return;
 try{
 const state=await db.prepare('SELECT update_offset FROM telegram_state WHERE id=1').first<{update_offset:number}>();
 const updates=await telegramCall(env,'getUpdates',{offset:state?.update_offset||0,limit:50,timeout:0,allowed_updates:['message']});
 for(const u of updates){
 const m=u.message,match=typeof m?.text==='string'?m.text.match(/^\/start(?:@\w+)? ([a-f0-9]{64})$/):null;
 if(m?.chat?.type==='private'&&String(m.from?.id)===String(m.chat.id)&&match){
 const hash=await digest(match[1]);
 // Atomic batch binds a private chat and consumes its unexpired token together.
 const linked=await db.batch([
 db.prepare('INSERT INTO telegram_accounts(user_id,chat_id) SELECT user_id,? FROM telegram_links WHERE token_hash=? AND expires_at>? AND NOT EXISTS(SELECT 1 FROM telegram_accounts WHERE chat_id=? AND user_id<>telegram_links.user_id) ON CONFLICT(user_id) DO UPDATE SET chat_id=excluded.chat_id').bind(String(m.chat.id),hash,Date.now(),String(m.chat.id)),
 db.prepare('DELETE FROM telegram_links WHERE token_hash=?').bind(hash)
 ]);
 try{await telegramCall(env,'sendMessage',{chat_id:String(m.chat.id),text:linked[0].meta.changes?'روز | حساب تلگرام با موفقیت وصل شد. به تنظیمات روز برگرد و پیام آزمایشی بفرست.':'لینک اتصال منقضی یا قبلاً استفاده شده، یا این تلگرام به حساب دیگری وصل است. از تنظیمات روز لینک تازه بگیر.'})}catch{}
 }
 await db.prepare('UPDATE telegram_state SET update_offset=? WHERE id=1').bind(u.update_id+1).run();
 }
 const accounts=(await db.prepare('SELECT user_id,chat_id FROM telegram_accounts').all<{user_id:string;chat_id:string}>()).results;
 const rows=(await db.prepare('SELECT * FROM events').all<Event>()).results;
 for(const event of dueReminders(rows,now))for(const a of accounts){
 if(a.user_id!==event.owner_id&&!(event.shared&&['none','accepted'].includes(event.invitation_status||'none')))continue;
 const id=[a.user_id,event.id,event.date,event.start,event.reminder_minutes].join('|');
 // Durable pre-send fence: ambiguous outcomes and expired Cron leases never resend.
 const claim=await db.prepare('INSERT OR IGNORE INTO telegram_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run();if(!claim.meta.changes)continue;
 const title=a.user_id!==event.owner_id&&event.visibility==='busy'?'برنامهٔ مشترک':event.title;
 try{await telegramCall(env,'sendMessage',{chat_id:a.chat_id,text:`روز | یادآوری\n${title}\n${telegramDate(event.date)}، ساعت ${persianTime(event.start)} به وقت تهران`,reply_markup:{inline_keyboard:[[{text:'باز کردن روز',url:'https://raman.life'}]]}});
 }catch{console.error("Telegram reminder delivery failed") }
 }

 const personalTasks=(await db.prepare('SELECT * FROM personal_tasks WHERE done=0 AND reminder_count>0').all<{id:string;owner_id:string;title:string;remind_at:string;reminder_count:number;interval_minutes:number}>()).results;
 for(const task of personalTasks){
  const account=accounts.find(account=>account.user_id===task.owner_id);
  if(!account)continue;
  for(let index=0;index<task.reminder_count;index++){
   const due=Date.parse(task.remind_at)+index*task.interval_minutes*60000;
   if(due>now||due<=now-15*60000)continue;
   const id='personal:'+task.id+':'+index;
   if(await db.prepare('SELECT id FROM telegram_deliveries WHERE id=?').bind(id).first())continue;
   const current=await db.prepare('SELECT done FROM personal_tasks WHERE id=?').bind(task.id).first<{done:number}>();
   if(!current||current.done)break;
   const claim=await db.prepare('INSERT OR IGNORE INTO telegram_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run();if(!claim.meta.changes)continue;
   const local=new Date(due+12600000).toISOString();
   try{
    await telegramCall(env,'sendMessage',{chat_id:account.chat_id,text:'روز | یادآوری کار شخصی '+persianTime(String(index+1))+' از '+persianTime(String(task.reminder_count))+'\n'+task.title+'\n'+telegramDate(local.slice(0,10))+'، ساعت '+persianTime(local.slice(11,16))+' به وقت تهران'});
   }catch{console.error('Personal task reminder delivery failed')}
  }
 }
 await db.prepare('DELETE FROM telegram_links WHERE expires_at<?').bind(now).run();
 // Keep dispatch fences: a later schedule edit must not recycle an occurrence.
 }finally{await db.prepare('UPDATE telegram_state SET lease_until=0 WHERE id=1 AND lease=?').bind(lock).run()}
}

export function nextPartnerEvent(rows:Event[],now:number){
 const day=(n:number)=>new Date(n+12600000).toISOString().slice(0,10);
 return expandEvents(rows,day(now),day(now+366*86400000)).filter(e=>e.invitation_status!=='declined'&&Date.parse(`${e.date}T${e.start}:00+03:30`)>=now).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))[0];
}
