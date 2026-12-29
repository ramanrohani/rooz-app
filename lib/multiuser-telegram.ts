import {telegramOmitted,disabledTelegramResponse,LIMITED_TELEGRAM_CODE} from './staging-integration-mode';
import {telegramEventAllowedSql} from './telegram-event-privacy';
import {eventReminderTimes} from './event-reminders';
import {telegramNoticePolicy} from './notifications';
import {currentUser,readBody,digest,randomToken,rateLimit,reply,sessionToken,type MultiEnv} from './multiuser-auth';
import {coupleFor,dataRequest} from './multiuser-data';
import {expandEvents,nextMilestone} from './features';
import {today} from './calendar';
import {telegramDate} from './telegram';
import {telegramQuickUpdate} from './telegram-quick';
import {telegramAssistantUpdate,sendDailyDigest} from './telegram-assistant';
import {runCycleReminders} from './cycle-reminders';
import {runGoalReminders} from './goal-reminders';
import {recordStagingFailure} from './staging-monitoring';

const transportVersion='callback-recovery-v1';
class TelegramNetworkError extends Error {
 constructor(readonly failure:'timeout'|'abort'|'dns'|'connection'|'redirect'|'fetch_failed'){
  super('TELEGRAM_NETWORK_ERROR');
 }
}
function telegramNetworkFailure(error:unknown){
 if(!(error instanceof Error))return 'fetch_failed';
 if(error.name==='TimeoutError')return 'timeout';
 if(error.name==='AbortError')return 'abort';
 const message=error.message;
 if(/\bDNS\b|\bENOTFOUND\b|\bEAI_AGAIN\b/i.test(message))return 'dns';
 if(/\bredirect/i.test(message))return 'redirect';
 if(/connect|socket|\bTLS\b|network/i.test(message))return 'connection';
 return 'fetch_failed';
}
async function telegramWebhookActive(db:D1Database){
 const mode=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-webhook-active'").first<{count:number}>();
 return mode?.count===1;
}
function telegramConnectionFailure(error:unknown){
 const code=errorCode(error);
 if(code===401||code===403)return reply({error:'اعتبار ربات تلگرام تأیید نشد.',code:'TELEGRAM_BOT_AUTH_FAILED'},503);
 if(error instanceof TelegramNetworkError)return reply({error:'سرور روزاما به تلگرام دسترسی ندارد؛ کمی بعد دوباره تلاش کن.',code:'TELEGRAM_NETWORK_ERROR'},502);
 return reply({error:'تلگرام پاسخ مورد انتظار را نداد؛ کمی بعد دوباره تلاش کن.',code:'TELEGRAM_API_ERROR'},502);
}
const errorCode=(error:unknown)=>error instanceof Error&&error.message==='TELEGRAM_POLL_CONFLICT'?409:error instanceof Error&&/^TELEGRAM_API_\d{3}$/.test(error.message)?Number(error.message.slice(-3)):500;
export function sendTelegramCampaign(env:MultiEnv,chat_id:string,text:string){
 return call(env,'sendMessage',{chat_id,text,link_preview_options:{is_disabled:true}});
}
async function call<T=unknown>(env:MultiEnv,method:string,body:unknown){
 if(telegramOmitted(env))throw Error(LIMITED_TELEGRAM_CODE);
 const startedAt=Date.now();let code=0;
 let stage='request_setup',httpStatus:number|null=null;
 try{
  if(!env.TELEGRAM_BOT_TOKEN)throw Error('تلگرام تنظیم نشده است.');
  // One fetch only: do not retry or follow redirects after an ambiguous send.
  const signal=AbortSignal.timeout(method==='answerCallbackQuery'?1500:10000);
  stage='fetch';
  let response:Response;
  try{
   response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN.trim()+'/'+method,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  }catch(error){throw new TelegramNetworkError(telegramNetworkFailure(error))}
  httpStatus=response.status;
  if(response.status>=300&&response.status<400)throw new TelegramNetworkError('redirect');
  stage='decode';
  const result=await response.json().catch(()=>null) as {ok?:boolean;result:T}|null;
  if(result)stage='telegram_response';
  if(!response.ok||result?.ok!==true)throw Error(response.status===409?'TELEGRAM_POLL_CONFLICT':`TELEGRAM_API_${response.ok?502:response.status}`);
  return result.result;
 }catch(error){
  code=errorCode(error);
  if(env.APP_ENV==='staging'){
   const label=method==='getUpdates'?'Staging Telegram polling failure':'Staging Telegram API failure';
   console.warn(label,{method,stage,httpStatus,code,networkFailure:error instanceof TelegramNetworkError?error.failure:null});
  }
  // Acknowledgement only dismisses Telegram's spinner. In minute-based polling
  // its query may already have expired; it must never gate the authorized action.
  // The handler still validates ownership/expiry and sends a visible result.
  if(method==='answerCallbackQuery'){console.warn('Telegram callback acknowledgement failed',code);return false}
  throw error;
 }finally{
  console.info('Telegram API timing',JSON.stringify({method,startedAt,durationMs:Date.now()-startedAt,code}));
 }
}
const digits=(value:string)=>value.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
export type TelegramIncomingUpdate={
 update_id:number;
 message?:{text?:string;date?:number;chat?:{id?:string|number;type?:string};from?:{id?:string|number}};
 callback_query?:{id?:string;data?:string;message?:{chat?:{id?:string|number;type?:string}};from?:{id?:string|number}};
};
// A callback toast is independent of committing the Telegram update. Start it
// after authenticating the webhook, before D1 processing; failures never gate
// the authorized action or acknowledge the webhook HTTP request.
export function startTelegramCallbackAck(env:MultiEnv,update:TelegramIncomingUpdate):Promise<unknown>|null{
 if(telegramOmitted(env))return null;
 const callback=update.callback_query;
 if(callback?.message?.chat?.type!=='private'||String(callback.from?.id)!==String(callback.message.chat.id))return null;
 return call(env,'answerCallbackQuery',{callback_query_id:callback.id});
}
// Shared by polling during rollout and by the webhook after cutover. The
// webhook HTTP response waits for the complete handler and its durable writes.
export async function processTelegramIncoming(env:MultiEnv,update:TelegramIncomingUpdate,ack:Promise<unknown>|null=null,transport:'webhook'|'poll'='poll'){
 if(telegramOmitted(env))throw Error(LIMITED_TELEGRAM_CODE);
 const db=env.DB,m=update.message,startedAt=Date.now();let telegramApiMs=0;
 const callback=update.callback_query;
 const privateCallback=callback?.message?.chat?.type==='private'&&String(callback.from?.id)===String(callback.message.chat.id);
 const send=async(method:string,body:Record<string,unknown>)=>{
  const start=Date.now();try{
   const result=method==='answerCallbackQuery'&&ack?await ack:await call(env,method,body);
    if(method==='answerCallbackQuery'&&(ack||result===false)&&body.text&&privateCallback)await call(env,'sendMessage',{chat_id:callback?.message?.chat?.id,text:body.text});
   return result;
  }finally{telegramApiMs+=Date.now()-start}
 };
 try{
  const chat=m?.chat||callback?.message?.chat;
  if(chat?.type==='private'&&chat.id!=null&&env.OPS_TELEGRAM_ALLOWED&&
     !await env.OPS_TELEGRAM_ALLOWED(String(chat.id)))return;
  const match=typeof m?.text==='string'?m.text.match(/^\/start(?:@\w+)? ([a-f0-9]{64})$/):null;
   if(match&&m?.chat?.type==='private'&&String(m.chat.id)===String(m.from?.id)){
    try{await db.prepare('UPDATE mu_telegram SET chat_id=?,link_hash=NULL,link_expires=NULL WHERE link_hash=? AND link_expires>?').bind(String(m.chat.id),await digest(match[1]),Date.now()).run()}catch{ /* A chat can belong to only one account. */ }
  }
  if(!await telegramAssistantUpdate(env,update,send))await telegramQuickUpdate(env,update,send);
 }catch(error){
  console.error('Telegram update failed',errorCode(error));
  const chat=m?.chat||callback?.message?.chat,actor=m?.from||callback?.from;
  if(chat?.type==='private'&&String(chat.id)===String(actor?.id))try{
   const {rateLimit}=await import('./multiuser-auth');
   if(await rateLimit(env,'telegram-update-error:'+update.update_id,1,300000))await call(env,'sendMessage',{chat_id:chat.id,text:'پردازش کامل نشد؛ درخواست برای تلاش دوباره نگه داشته شد. پیش از ثبت دوباره، نتیجه را در تقویم بررسی کن.'});
  }catch{ /* Preserve the original failure; never log payloads or credentials. */ }
  throw error;
 }finally{
  // The early acknowledgement may still be in flight for an unrecognized
  // callback. Wait for it before returning so it survives the request.
  if(ack)await ack;
   const messageDate=m?.date;
   console.info('Telegram update timing',JSON.stringify({kind:callback?'callback':'message',startedAt,finishedAt:Date.now(),durationMs:Date.now()-startedAt,telegramApiMs,queueLagMs:typeof messageDate==='number'&&Number.isFinite(messageDate)&&messageDate>0?Math.max(0,startedAt-messageDate*1000):null,transport}));
 }
}
export async function telegramRequestMulti(req:Request,env:MultiEnv){
 if(telegramOmitted(env))return disabledTelegramResponse();
 const cookie=req.headers.get('cookie')||'';
 const user=await currentUser(cookie,env);if(!user)return reply({error:'وارد حساب شو.'},401);
 if(req.method==='GET'&&new URL(req.url).searchParams.has('moods')){
  const response=await dataRequest(req,env),data:any=await response.json();return reply({moods:data.moods||[]});
 }
 const db=env.DB,account=await db.prepare('SELECT chat_id FROM mu_telegram WHERE user_id=?').bind(user.id).first<any>();
 if(req.method==='GET'){
  const rows=(await db.prepare("SELECT key,count,expires FROM mu_limits WHERE key IN ('telegram-offset','telegram-lease','telegram-last-poll','telegram-last-message-lag','telegram-last-poll-error')").all<any>()).results;
  const status=Object.fromEntries(rows.map(row=>[row.key,row]));
  return reply({transportVersion,configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!account?.chat_id,polling:{offset:status['telegram-offset']?.count||0,lastPollAt:status['telegram-last-poll']?.count||null,lastMessageLagMs:status['telegram-last-message-lag']?.count??null,leaseUntil:status['telegram-lease']?.expires||0,lastErrorCode:status['telegram-last-poll-error']?.count||null}});
 }
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'درخواست نامعتبر'},403);
 const b:any=await readBody(req);if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'درخواست نامعتبر'},400);
 if((b.action==='connect'||b.action==='test')&&!await rateLimit(env,'telegram-account:'+b.action+':'+user.id,4,60000)){
  return reply({error:'کمی بعد دوباره تلاش کن.'},429);
 }
 if(b.action==='mood'){
  const saved=await dataRequest(new Request(new URL('/api/calendar',req.url),{method:'POST',headers:req.headers,body:JSON.stringify(b)}),env);
  if(!saved.ok)return saved;
 }
 if(b.action==='disconnect'){await db.prepare('DELETE FROM mu_telegram WHERE user_id=?').bind(user.id).run();return reply({ok:true})}
 if(b.action==='connect'){
  const active=await telegramWebhookActive(db);
  let username:string;
  try {
   const hook=await call<{url?:string}>(env,'getWebhookInfo',{});
   const expected=env.APP_ORIGIN?env.APP_ORIGIN+'/api/telegram/webhook':'';
   if(hook&&hook.url&&hook.url!==expected)return reply({error:'این ربات به نشانی دریافت پیام دیگری وصل است.',code:'TELEGRAM_WEBHOOK_CONFLICT'},409);
   if(!hook||typeof hook.url!=='string'||active!==Boolean(hook.url)||active&&!env.TELEGRAM_WEBHOOK_SECRET){
    return reply({error:'دریافت پیام تلگرام هنوز فعال نیست؛ کمی بعد دوباره تلاش کن.',code:'TELEGRAM_TRANSPORT_NOT_READY'},503);
   }
   const bot=await call<{username?:string}>(env,'getMe',{});
   if(!bot||typeof bot.username!=='string'||!/^\w{5,32}$/.test(bot.username))return telegramConnectionFailure(null);
   username=bot.username;
  }catch(error){return telegramConnectionFailure(error)}
  const token=randomToken();
  const now=Date.now();
  const linked=await db.prepare(`INSERT INTO mu_telegram(user_id,link_hash,link_expires)
   SELECT user_id,?,? FROM mu_sessions WHERE hash=? AND user_id=? AND expires>?
   ON CONFLICT(user_id) DO UPDATE SET link_hash=excluded.link_hash,link_expires=excluded.link_expires`)
   .bind(await digest(token),now+600000,await digest(sessionToken(cookie)??''),user.id,now).run();
  if(!linked.meta.changes)return reply({error:'وارد حساب شو.'},401);
  return reply({url:'https://t.me/'+username+'?start='+token});
 }
 if(b.action==='check'){
  const rows=await db.prepare("SELECT key,count FROM mu_limits WHERE key IN ('telegram-webhook-active','telegram-last-poll-error')").all<{key:string;count:number}>();
  const state=Object.fromEntries(rows.results.map(row=>[row.key,row.count]));
  const serviceError=state['telegram-webhook-active']!==1&&Boolean(state['telegram-last-poll-error'])
   ?'دریافت پیام از تلگرام دچار اختلال است. کمی بعد دوباره تلاش کن.':'';
  return reply({configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!account?.chat_id,serviceError});
 }
 if(b.action==='test'){
  if(!account?.chat_id)return reply({error:'ابتدا تلگرام را وصل کن.'},400);
  try{
   await call(env,'sendMessage',{chat_id:account.chat_id,text:'روز | اتصال آزمایشی برقرار است.'});return reply({ok:true});
  }catch(error){return telegramConnectionFailure(error)}
 }
 if(b.action==='mood'||b.action==='remind_partner'){
  const couple=await coupleFor(env,user.id);
  if(!couple)return reply({error:'پارتنر متصل نیست.'},400);
  const target=await db.prepare('SELECT t.chat_id,m.user_id FROM mu_members m JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND t.chat_id IS NOT NULL').bind(couple.space_id,user.id).first<any>();
  if(!target)return reply({error:'پارتنر تلگرام را وصل نکرده است.'},400);
  if(!await rateLimit(env,'partner-message:'+user.id,1,300000))return reply({error:'پنج دقیقه بعد دوباره امتحان کن.'},429);
  let text='روز | '+user.name+' می‌گه: '+b.mood;
  if(b.action==='remind_partner'){
   const records=(await db.prepare(`SELECT r.body,r.id FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id WHERE r.owner_id=? AND r.kind='events' AND m.user_id=? AND ${telegramEventAllowedSql}`).bind(target.user_id,target.user_id).all<any>()).results;
   const day=new Date(Date.now()+12600000).toISOString().slice(0,10);
   const end=new Date(Date.now()+366*86400000).toISOString().slice(0,10);
   const next=expandEvents(records.map(r=>({...JSON.parse(r.body),id:r.id})),day,end).filter(e=>e.invitation_status!=='declined'&&Date.parse(e.date+'T'+e.start+':00+03:30')>Date.now())[0];
   if(!next)return reply({error:'برنامهٔ بعدی پیدا نشد.'},404);
   text='روز | '+user.name+' برنامهٔ بعدی‌ات را یادآوری کرد:\n'+next.title+'\n'+telegramDate(next.date)+'، ساعت '+digits(next.start);
  }
  await call(env,'sendMessage',{chat_id:target.chat_id,text});return reply({ok:true});
 }
 return reply({error:'عملیات نامعتبر'},400);
}
export async function runTelegramMulti(env:MultiEnv){
 if(telegramOmitted(env))return;
 if(!env.TELEGRAM_BOT_TOKEN)return;
 const db=env.DB,now=Date.now();
 const webhookActive=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-webhook-active'").first<{count:number}>();
 if(webhookActive?.count!==1){
 const pollOwner=crypto.getRandomValues(new Uint32Array(1))[0],claim=await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-lease',?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=excluded.expires WHERE expires<?").bind(pollOwner,now+180000,now).run();
 if(claim.meta.changes){
 try{
  const state=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-offset'").first<any>();
  // Telegram remembers allowed_updates from earlier polling calls. The legacy
  // bot requested only messages, so callbacks must be explicitly re-enabled.
  let offset=state?.count||0,lastLag:number|null=null;
  for(let batch=0;batch<4;batch++){
   const updates=await call<TelegramIncomingUpdate[]>(env,'getUpdates',{offset,timeout:0,limit:50,allowed_updates:['message','callback_query']});
   if(!Array.isArray(updates))throw Error('TELEGRAM_API_502');

   for(const update of updates){
    const m=update.message;
    // After rollback, Telegram may replay an update previously completed by
    // the webhook. The mode row remains present even when its count is zero.
    const completedByWebhook=webhookActive&&await db.prepare("SELECT status FROM mu_telegram_updates WHERE update_id=?").bind(update.update_id).first<{status:string}>();
    if(completedByWebhook?.status!=='done')await processTelegramIncoming(env,update);
   await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-offset',?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count").bind(update.update_id+1).run();
   offset=update.update_id+1;
   if(typeof m?.date==='number'&&Number.isFinite(m.date)&&m.date>0)lastLag=Math.max(0,Date.now()-m.date*1000);
   }
   if(updates.length<50)break;
  }
  await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-last-poll',?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count").bind(Date.now()).run();
  await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-last-poll-error',0,0) ON CONFLICT(key) DO UPDATE SET count=0").run();
  if(lastLag!==null)await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-last-message-lag',?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count").bind(lastLag).run();
 }catch(error){
  const code=errorCode(error);
  await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-last-poll-error',?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count").bind(code).run();
  console.error('Telegram polling failed:',code);
 }
 finally{await db.prepare("UPDATE mu_limits SET expires=0 WHERE key='telegram-lease' AND count=?").bind(pollOwner).run()}
 }
 }
 try{await runCycleReminders(env,(chat_id,text)=>call(env,'sendMessage',{chat_id,text}))}catch{console.error('Cycle reminder run failed')}
  try{await runGoalReminders(env,(chat_id,text,reply_markup)=>call(env,'sendMessage',{chat_id,text,...(reply_markup?{reply_markup}:{})}))}catch{console.error('Goal reminder run failed')}
 await runTelegramReminders(env);
}
// mu_deliveries records dispatch claims before transport, including uncertain outcomes.
// Never expire these fences or recycle a snooze claim after an ambiguous send.
export async function runTelegramReminders(env:MultiEnv){
 if(telegramOmitted(env))return;
 const db=env.DB,now=Date.now();
 const owner=crypto.getRandomValues(new Uint32Array(1))[0],claim=await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-reminder-lease',?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=excluded.expires WHERE expires<?").bind(owner,now+180000,now).run();
 if(!claim.meta.changes)return;
 try{
  let cursorUpdated=-1,cursorId='';
  while(true){
  const rows=(await db.prepare(`SELECT r.*,t.chat_id FROM mu_records r JOIN mu_telegram t ON t.user_id=r.owner_id JOIN mu_members m ON m.user_id=r.owner_id AND m.space_id=r.space_id JOIN mu_spaces s ON s.id=r.space_id WHERE s.active=1 AND t.chat_id IS NOT NULL AND r.kind IN ('events','personal_tasks') AND ${telegramEventAllowedSql} AND (r.updated>? OR (r.updated=? AND r.id>?)) ORDER BY r.updated,r.id LIMIT 100`).bind(cursorUpdated,cursorUpdated,cursorId).all<any>()).results;
  const day=(n:number)=>new Date(n+12600000).toISOString().slice(0,10);
  if(!rows.length)break;
  const last=rows[rows.length-1];cursorUpdated=last.updated;cursorId=last.id;
  for(const row of rows){
   const body=JSON.parse(row.body),deliveries:{id:string;at:number;text:string}[]=[];
   if(row.kind==='personal_tasks'&&!body.done)for(let i=0;i<body.reminder_count;i++){
    const at=Date.parse(body.remind_at)+i*body.interval_minutes*60000;
    deliveries.push({id:row.id+':'+i,at,text:'کار شخصی '+digits(String(i+1))+' از '+digits(String(body.reminder_count))+'\n'+body.title});
   }
   if(row.kind==='events'&&env.NOTIFICATIONS_ENABLED==='true'){
    for(const {at,occurrence:e} of eventReminderTimes({...body,id:row.id},now-900000,now)){
     const id=body.reminders?row.id+':due:'+at:row.id+':'+e.date+':'+e.start+':'+e.reminder_minutes;
     deliveries.push({id,at,text:e.title+'\n'+telegramDate(e.date)+'، ساعت '+digits(e.start)});
    }
   }
   else if(row.kind==='events'&&body.reminder_minutes&&body.invitation_status!=='declined')for(const e of expandEvents([{...body,id:row.id}],day(now-86400000),day(now+86400000))){
    const at=Date.parse(e.date+'T'+e.start+':00+03:30')-e.reminder_minutes!*60000;
    deliveries.push({id:row.id+':'+e.date+':'+e.start+':'+e.reminder_minutes,at,text:e.title+'\n'+telegramDate(e.date)+'، ساعت '+digits(e.start)});
   }
   for(const item of deliveries){
    if(item.at>now||item.at<=now-900000)continue;
    const targets=[{chat_id:row.chat_id,user_id:row.owner_id}];
    if(body.shared&&body.invitation_status==='accepted'){
     const partner=await db.prepare('SELECT t.chat_id,m.user_id FROM mu_members m JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>?').bind(row.space_id,row.owner_id).first<any>();
     if(partner?.chat_id)targets.push(partner);
    }
    for(const target of targets){
     if(!(await telegramNoticePolicy(env,target.user_id,row.kind==='personal_tasks'?'tasks':'events',now)).allow)continue;
     const id=target.user_id+':'+item.id;
     if(!(await db.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run()).meta.changes)continue;
     const snoozeId=crypto.randomUUID().replaceAll('-',''),message='روز | یادآوری\n'+item.text;
     const draft=await db.prepare(`INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing)
      SELECT ?,?,?,?,?,2 WHERE EXISTS(SELECT 1 FROM mu_telegram WHERE user_id=? AND chat_id=?)
      AND EXISTS(SELECT 1 FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id AND s.active=1
       JOIN mu_members m ON m.space_id=r.space_id AND m.user_id=? WHERE r.id=? AND ${telegramEventAllowedSql})`)
      .bind(snoozeId,target.user_id,String(target.chat_id),JSON.stringify({action_type:'snooze',text:message,source_record_id:row.id,category:row.kind==='personal_tasks'?'tasks':'events'}),now+86400000,target.user_id,String(target.chat_id),target.user_id,row.id).run();
     if(!draft.meta.changes)continue;
     try{await call(env,'sendMessage',{chat_id:target.chat_id,text:message,reply_markup:{inline_keyboard:[[{text:'⏰ ۱۰ دقیقه بعد',callback_data:`a:${snoozeId}:confirm`},...(row.kind==='personal_tasks'?[{text:'✅ انجام شد',callback_data:`t:${row.id}:toggle`}]:[])] ]}})}catch(error){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=?').bind(snoozeId).run();throw error}
    }
   }
  }
  }
  const due=(await db.prepare("SELECT id,user_id,chat_id,body FROM mu_telegram_drafts WHERE editing=3 AND json_extract(body,'$.due')<=? AND expires>? LIMIT 100").bind(now,now).all<any>()).results;
  for(const row of due){
   const draftBody=JSON.parse(row.body);
   if(!(await telegramNoticePolicy(env,row.user_id,draftBody.category==='tasks'?'tasks':'events',now)).allow)continue;
   const claim=await db.prepare(`UPDATE mu_telegram_drafts SET editing=4 WHERE id=? AND editing=3
    AND EXISTS(SELECT 1 FROM mu_telegram t WHERE t.user_id=mu_telegram_drafts.user_id AND t.chat_id=mu_telegram_drafts.chat_id)
    AND EXISTS(
     SELECT 1 FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id AND s.active=1
     JOIN mu_members m ON m.space_id=r.space_id AND m.user_id=mu_telegram_drafts.user_id
     WHERE r.id=json_extract(mu_telegram_drafts.body,'$.source_record_id') AND ${telegramEventAllowedSql})`).bind(row.id).run();if(!claim.meta.changes)continue;
   try{await call(env,'sendMessage',{chat_id:row.chat_id,text:JSON.parse(row.body).text});await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND editing=4').bind(row.id).run()}
   catch{recordStagingFailure('provider_reminder_failed')}
  }
  const tehran=new Date(now+12600000).toISOString();
  if(tehran.slice(11,16)>='08:00'&&tehran.slice(11,16)<'08:05'){
   const accounts=(await db.prepare("SELECT t.user_id,t.chat_id FROM mu_telegram t JOIN mu_limits p ON p.key='telegram-digest:'||t.user_id AND p.count=1 WHERE t.chat_id IS NOT NULL LIMIT 100").all<any>()).results;
   for(const a of accounts){if(!(await telegramNoticePolicy(env,a.user_id,'summaries',now)).allow)continue;const id='digest:'+a.user_id+':'+tehran.slice(0,10);if(!(await db.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run()).meta.changes)continue;
    try{await sendDailyDigest(env,a.user_id,a.chat_id,(method,body)=>call(env,method,body))}
    catch{console.error('Telegram digest failed')}
   }
   const anniversaries=(await db.prepare("SELECT r.id,r.body,t.user_id,t.chat_id FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id JOIN mu_telegram t ON t.user_id=m.user_id WHERE r.kind='milestones' AND s.kind='couple' AND s.active=1 AND t.chat_id IS NOT NULL LIMIT 200").all<any>()).results;
   for(const row of anniversaries){const milestone={...JSON.parse(row.body),id:row.id};if(nextMilestone(milestone,today())?.days!==0)continue;
    if(!(await telegramNoticePolicy(env,row.user_id,'anniversaries',now)).allow)continue;
    const id='anniversary:'+row.user_id+':'+row.id+':'+tehran.slice(0,10);if(!(await db.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run()).meta.changes)continue;
    try{await call(env,'sendMessage',{chat_id:row.chat_id,text:'روز | امروز '+milestone.title+' است.'})}
    catch{console.error('Telegram anniversary reminder failed')}
   }
  }
  await db.batch([db.prepare('DELETE FROM mu_sessions WHERE expires<?').bind(now),db.prepare('DELETE FROM mu_tokens WHERE expires<?').bind(now),db.prepare('DELETE FROM mu_telegram_drafts WHERE expires<?').bind(now)]);
 }finally{await db.prepare("UPDATE mu_limits SET expires=0 WHERE key='telegram-reminder-lease' AND count=?").bind(owner).run()}
}
