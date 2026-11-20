import {currentUser,readBody,digest,randomToken,reply,type MultiEnv} from './multiuser-auth';
import {coupleFor,dataRequest} from './multiuser-data';
import {expandEvents} from './features';
import {telegramDate} from './telegram';
import {telegramQuickUpdate} from './telegram-quick';
import {telegramAssistantUpdate} from './telegram-assistant';

async function call(env:MultiEnv,method:string,body:unknown){
 if(!env.TELEGRAM_BOT_TOKEN)throw Error('تلگرام تنظیم نشده است.');
 const response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const result:any=await response.json();if(!result.ok)throw Error('تلگرام پاسخ نداد.');return result.result;
}
const digits=(value:string)=>value.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
export async function telegramRequestMulti(req:Request,env:MultiEnv){
 const user=await currentUser(req.headers.get('cookie')||'',env);if(!user)return reply({error:'وارد حساب شو.'},401);
 if(req.method==='GET'&&new URL(req.url).searchParams.has('moods')){
  const response=await dataRequest(req,env),data:any=await response.json();return reply({moods:data.moods||[]});
 }
 const db=env.DB,account=await db.prepare('SELECT chat_id FROM mu_telegram WHERE user_id=?').bind(user.id).first<any>();
 if(req.method==='GET')return reply({configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!account?.chat_id});
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'درخواست نامعتبر'},403);
 const b:any=await readBody(req);if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'درخواست نامعتبر'},400);
 if(b.action==='mood'){
  const saved=await dataRequest(new Request(new URL('/api/calendar',req.url),{method:'POST',headers:req.headers,body:JSON.stringify(b)}),env);
  if(!saved.ok)return saved;
 }
 if(b.action==='disconnect'){await db.prepare('DELETE FROM mu_telegram WHERE user_id=?').bind(user.id).run();return reply({ok:true})}
 if(b.action==='connect'){
  const hook=await call(env,'getWebhookInfo',{});if(hook.url)return reply({error:'ربات Staging باید مستقل و بدون webhook باشد.'},409);
  const bot=await call(env,'getMe',{}),token=randomToken();
  await db.prepare('INSERT INTO mu_telegram(user_id,link_hash,link_expires) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET link_hash=excluded.link_hash,link_expires=excluded.link_expires').bind(user.id,await digest(token),Date.now()+600000).run();
  return reply({url:'https://t.me/'+bot.username+'?start='+token});
 }
 if(b.action==='check')return reply({configured:!!env.TELEGRAM_BOT_TOKEN,connected:!!account?.chat_id});
 if(b.action==='test'){
  if(!account?.chat_id)return reply({error:'ابتدا تلگرام را وصل کن.'},400);
  await call(env,'sendMessage',{chat_id:account.chat_id,text:'روز | اتصال آزمایشی برقرار است.'});return reply({ok:true});
 }
 if(b.action==='mood'||b.action==='remind_partner'){
  const couple=await coupleFor(env,user.id);
  if(!couple)return reply({error:'پارتنر متصل نیست.'},400);
  const target=await db.prepare('SELECT t.chat_id,m.user_id FROM mu_members m JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND t.chat_id IS NOT NULL').bind(couple.space_id,user.id).first<any>();
  if(!target)return reply({error:'پارتنر تلگرام را وصل نکرده است.'},400);
  const {rateLimit}=await import('./multiuser-auth');
  if(!await rateLimit(env,'partner-message:'+user.id,1,300000))return reply({error:'پنج دقیقه بعد دوباره امتحان کن.'},429);
  let text='روز | '+user.name+' می‌گه: '+b.mood;
  if(b.action==='remind_partner'){
   const records=(await db.prepare("SELECT r.body,r.id FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id WHERE r.owner_id=? AND r.kind='events' AND m.user_id=?").bind(target.user_id,target.user_id).all<any>()).results;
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
 if(!env.TELEGRAM_BOT_TOKEN)return;
 const db=env.DB,now=Date.now();
 const claim=await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-lease',1,?) ON CONFLICT(key) DO UPDATE SET expires=excluded.expires WHERE expires<?").bind(now+180000,now).run();
 if(!claim.meta.changes)return;
 try{
  const state=await db.prepare("SELECT count FROM mu_limits WHERE key='telegram-offset'").first<any>();
  // Telegram remembers allowed_updates from earlier polling calls. The legacy
  // bot requested only messages, so callbacks must be explicitly re-enabled.
  const updates=await call(env,'getUpdates',{offset:state?.count||0,timeout:0,limit:50,allowed_updates:['message','callback_query']});
  for(const update of updates){
   const m=update.message,match=typeof m?.text==='string'?m.text.match(/^\/start(?:@\w+)? ([a-f0-9]{64})$/):null;
   if(match&&m.chat?.type==='private'&&String(m.chat.id)===String(m.from?.id)){
    try{await db.prepare('UPDATE mu_telegram SET chat_id=?,link_hash=NULL,link_expires=NULL WHERE link_hash=? AND link_expires>?').bind(String(m.chat.id),await digest(match[1]),now).run()}catch{ /* A chat can belong to only one account. */ }
   }
    try{const send=(method:string,body:any)=>call(env,method,body);if(!await telegramAssistantUpdate(env,update,send))await telegramQuickUpdate(env,update,send)}catch{console.error('Telegram update failed');break}
   await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES('telegram-offset',?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count").bind(update.update_id+1).run();
  }
  let cursorUpdated=-1,cursorId='';
  while(true){
  const rows=(await db.prepare("SELECT r.*,t.chat_id FROM mu_records r JOIN mu_telegram t ON t.user_id=r.owner_id JOIN mu_members m ON m.user_id=r.owner_id AND m.space_id=r.space_id JOIN mu_spaces s ON s.id=r.space_id WHERE s.active=1 AND t.chat_id IS NOT NULL AND r.kind IN ('events','personal_tasks') AND (r.updated>? OR (r.updated=? AND r.id>?)) ORDER BY r.updated,r.id LIMIT 100").bind(cursorUpdated,cursorUpdated,cursorId).all<any>()).results;
  const day=(n:number)=>new Date(n+12600000).toISOString().slice(0,10);
  if(!rows.length)break;
  const last=rows[rows.length-1];cursorUpdated=last.updated;cursorId=last.id;
  for(const row of rows){
   const body=JSON.parse(row.body),deliveries:{id:string;at:number;text:string}[]=[];
   if(row.kind==='personal_tasks'&&!body.done)for(let i=0;i<body.reminder_count;i++){
    const at=Date.parse(body.remind_at)+i*body.interval_minutes*60000;
    deliveries.push({id:row.id+':'+i,at,text:'کار شخصی '+digits(String(i+1))+' از '+digits(String(body.reminder_count))+'\n'+body.title});
   }
   if(row.kind==='events'&&body.reminder_minutes&&body.invitation_status!=='declined')for(const e of expandEvents([{...body,id:row.id}],day(now-86400000),day(now+86400000))){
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
     const id=target.user_id+':'+item.id;
     if(await db.prepare('SELECT 1 FROM mu_deliveries WHERE id=?').bind(id).first())continue;
     await call(env,'sendMessage',{chat_id:target.chat_id,text:'روز | یادآوری\n'+item.text});
     await db.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run();
    }
   }
  }
  }
  await db.batch([db.prepare('DELETE FROM mu_sessions WHERE expires<?').bind(now),db.prepare('DELETE FROM mu_tokens WHERE expires<?').bind(now),db.prepare('DELETE FROM mu_deliveries WHERE sent_at<?').bind(now-90*86400000),db.prepare('DELETE FROM mu_telegram_drafts WHERE expires<?').bind(now)]);
 }finally{await db.prepare("UPDATE mu_limits SET expires=0 WHERE key='telegram-lease'").run()}
}
