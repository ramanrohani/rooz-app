import {add,key,today,freeSlots} from './calendar';
import {quickParse,normalize,expandEvents} from './features';
import {parseTelegramQuick} from './telegram-quick';
import {telegramQuickUpdate} from './telegram-quick';
import {coupleFor} from './multiuser-data';
import {rateLimit,type MultiEnv} from './multiuser-auth';

type Send=(method:string,body:any)=>Promise<any>;
type Pending={action_type:'event_edit'|'event_delete'|'event_proposal'|'task_edit'|'task_delete'|'snooze';record_id:string;revision:number;replacement?:any;waiting?:boolean;text?:string};
const say=(send:Send,chat:string,text:string,buttons?:any[][])=>send('sendMessage',{chat_id:chat,text,...(buttons?{reply_markup:{inline_keyboard:buttons}}:{})});
const dateOf=(s:string)=>quickParse('ساعت ۱۲ ظهر برنامه '+s);
const userSql="SELECT t.user_id FROM mu_telegram t JOIN mu_users u ON u.id=t.user_id WHERE t.chat_id=? AND u.verified=1";
const visibleSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.kind='events' AND m.user_id=? AND s.active=1 AND (r.owner_id=? OR (s.kind='couple' AND json_extract(r.body,'$.shared')=1 AND json_extract(r.body,'$.visibility')='details'))";
const ownSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.id=? AND r.owner_id=? AND r.kind='events' AND m.user_id=? AND s.active=1";
const taskSql="SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE r.id=? AND m.user_id=? AND s.active=1 AND ((r.kind='personal_tasks' AND r.owner_id=?) OR (r.kind='tasks' AND s.kind='couple' AND (r.owner_id=? OR json_extract(r.body,'$.assignee')=?)))";
async function taskById(env:MultiEnv,user:string,id:string){return env.DB.prepare(taskSql).bind(id,user,user,user,user).first<any>()}
async function listTasks(env:MultiEnv,user:string,chat:string,send:Send,completed=false,overdue=false,todayOnly=false){
 const day=key(today()),rows=(await env.DB.prepare("SELECT r.* FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id JOIN mu_members m ON m.space_id=s.id WHERE m.user_id=? AND s.active=1 AND ((r.kind='personal_tasks' AND r.owner_id=?) OR (r.kind='tasks' AND s.kind='couple' AND json_extract(r.body,'$.assignee')=?)) ORDER BY r.updated DESC LIMIT 100").bind(user,user,user).all<any>()).results.filter((r:any)=>{const task=JSON.parse(r.body),remindDay=task.remind_at?new Date(Date.parse(task.remind_at)+12600000).toISOString().slice(0,10):'';return Boolean(task.done)===completed&&(!overdue||task.due&&task.due<day||task.remind_at&&Date.parse(task.remind_at)<Date.now())&&(!todayOnly||task.due===day||remindDay===day)});
 if(!rows.length){await say(send,chat,completed?'کار انجام‌شده‌ای پیدا نشد.':'کاری در فهرستت نیست.');return}
 await say(send,chat,`${completed?'کارهای انجام‌شده':'کارهای انجام‌نشده'}\n`+rows.slice(0,25).map((r:any,i:number)=>{const v=JSON.parse(r.body);return `${i+1}. ${v.title}${v.due?' · '+v.due:''}`}).join('\n'),rows.slice(0,12).map((r:any)=>[{text:JSON.parse(r.body).title.slice(0,50),callback_data:`t:${r.id}:view`}]));
}
async function taskDetail(env:MultiEnv,user:string,chat:string,id:string,send:Send){
 const r=await taskById(env,user,id);if(!r){await say(send,chat,'این کار در دسترس نیست.');return}
 const v=JSON.parse(r.body),buttons=[[{text:v.done?'↩️ بازگرداندن':'✅ انجام شد',callback_data:`t:${id}:toggle`}]];
 if(r.owner_id===user)buttons.push([{text:'✏️ ویرایش',callback_data:`t:${id}:edit`},{text:'🗑 حذف',callback_data:`t:${id}:delete`}]);
 await say(send,chat,`${v.title}\n${v.due?'مهلت: '+v.due+'\n':''}${v.remind_at?'یادآوری: '+v.remind_at+'\n':''}${v.done?'انجام شده':'انجام نشده'}`,buttons);
}
async function menu(env:MultiEnv,user:string,chat:string,send:Send){
 const paired=!!await coupleFor(env,user);
 const buttons:any[][]=[[{text:'📅 برنامه امروز',callback_data:'m:today'},{text:'➕ رویداد جدید',callback_data:'m:new'}],[{text:'✅ کارهای من',callback_data:'m:tasks'},{text:'🔔 یادآوری‌ها',callback_data:'m:reminders'}]];
 if(paired)buttons.push([{text:'❤️ زمان مشترک',callback_data:'m:couple'}]);
 buttons.push([{text:'⚙️ تنظیمات',callback_data:'m:settings'}]);
 await say(send,chat,'روز · از منو انتخاب کن یا برنامه‌ات را با یک جملهٔ فارسی بنویس.',buttons);
}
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
 if(!own&&e.shared&&e.invitation_status==='pending')buttons.push([{text:'✅ قبول',callback_data:`e:${id}:accept`},{text:'❌ رد',callback_data:`e:${id}:decline`},{text:'🕒 زمان دیگر',callback_data:`e:${id}:propose`}]);
 if(own&&e.invitation_status==='proposed')buttons.push([{text:'✅ پذیرش زمان تازه',callback_data:`e:${id}:accept`}]);
 await say(send,chat,`${e.title}\n${e.date} · ${e.start} تا ${e.end}${e.notes?'\n'+e.notes:''}${e.repeat_rule&&e.repeat_rule!=='none'?'\nتکرار: '+e.repeat_rule:''}${own?'':'\nبرنامهٔ مشترک'}`,buttons);
}
async function notifyShared(env:MultiEnv,space:string,from:string,text:string,send:Send){
 const partner=await env.DB.prepare('SELECT t.chat_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id JOIN mu_telegram t ON t.user_id=m.user_id WHERE m.space_id=? AND m.user_id<>? AND s.active=1 AND t.chat_id IS NOT NULL').bind(space,from).first<any>();
 if(partner?.chat_id)try{await say(send,String(partner.chat_id),text)}catch{console.error('Telegram shared event notification failed')}
}
async function actionPreview(env:MultiEnv,user:string,chat:string,body:Pending,send:Send){
 const task=body.action_type.startsWith('task_'),r=task?await taskById(env,user,body.record_id):await eventById(env,user,body.record_id,true);if(!r||r.owner_id!==user||r.revision!==body.revision){await say(send,chat,'این مورد تغییر کرده است؛ دوباره آن را باز کن.');return}
 const e=JSON.parse(r.body),id=await pending(env,user,chat,body);
 await say(send,chat,body.action_type.endsWith('_delete')?`«${e.title}» حذف شود؟`:task?`تغییر «${e.title}» به «${body.replacement?.title}»؟`:`تغییر «${e.title}» به «${body.replacement?.title}» در ${body.replacement?.date} ساعت ${body.replacement?.start}؟`,[[{text:'✅ تأیید',callback_data:`a:${id}:confirm`},{text:'❌ لغو',callback_data:`a:${id}:cancel`}]]);
}
export async function telegramAssistantUpdate(env:MultiEnv,update:any,send:Send):Promise<boolean>{
 const msg=update.message,callback=update.callback_query,chat=msg?.chat||callback?.message?.chat,actor=msg?.from||callback?.from;
 if(!chat||chat.type!=='private'||String(chat.id)!==String(actor?.id))return false;
 const chatId=String(chat.id),account=await env.DB.prepare(userSql).bind(chatId).first<any>();if(!account)return false;
 const user=account.user_id,db=env.DB,raw=msg?.text||'',s=normalize(raw);
 if(callback){
  const v=String(callback.data||'').match(/^e:([a-f0-9-]{36}):(view|edit|delete|accept|decline|propose)$/),t=String(callback.data||'').match(/^t:([a-f0-9-]{36}):(view|edit|delete|toggle)$/),a=String(callback.data||'').match(/^a:([a-f0-9]{32}):(confirm|cancel)$/),m=String(callback.data||'').match(/^m:(today|tasks|new|reminders|couple|settings|digest_on|digest_off)$/);
  if(!v&&!t&&!a&&!m)return false;
  if(!await rateLimit(env,'telegram-buttons:'+user,60,60000)){await send('answerCallbackQuery',{callback_query_id:callback.id,text:'کمی بعد دوباره تلاش کن.'});return true}
  await send('answerCallbackQuery',{callback_query_id:callback.id});
  if(m){const op=m[1];if(op==='today'){await listEvents(env,user,chatId,send,key(today()),key(today()));return true}if(op==='tasks'){await listTasks(env,user,chatId,send);return true}if(op==='new'){await say(send,chatId,'مثلاً بنویس: «فردا ساعت ۸ شب شام، نیم ساعت قبل یادم بنداز». پیش از ثبت، پیش‌نمایش می‌دهم.');return true}if(op==='couple'){if(!await coupleFor(env,user)){await say(send,chatId,'اتصال دونفره فعال نیست.');return true}await say(send,chatId,'برای دیدن وقت آزاد مشترک، بگو «فردا با پارتنرم وقت آزاد داریم؟».');return true}if(op==='settings'||op==='reminders'){const pref=await db.prepare('SELECT count FROM mu_limits WHERE key=?').bind('telegram-digest:'+user).first<any>();await say(send,chatId,`خلاصهٔ برنامهٔ صبح: ${pref?.count?'روشن':'خاموش'}`,[[{text:'🔔 روشن',callback_data:'m:digest_on'},{text:'🔕 خاموش',callback_data:'m:digest_off'}]]);return true}await db.prepare("INSERT INTO mu_limits(key,count,expires) VALUES(?,?,0) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=0").bind('telegram-digest:'+user,op==='digest_on'?1:0).run();await say(send,chatId,op==='digest_on'?'خلاصهٔ صبح فعال شد.':'خلاصهٔ صبح خاموش شد.');return true}
  if(t){const [,id,op]=t,r=await taskById(env,user,id);if(!r){await say(send,chatId,'این کار در دسترس نیست.');return true}
   if(op==='view'){await taskDetail(env,user,chatId,id,send);return true}
   if(op==='toggle'){
    const body=JSON.parse(r.body);if(r.kind==='tasks'&&body.assignee!==user){await say(send,chatId,'انجام‌دادن این کار به مسئول آن سپرده شده است.');return true}body.done=body.done?0:1;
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
   if(action==='edit'){await pending(env,user,chatId,{action_type:'event_edit',record_id:id,revision:r.revision,waiting:true});await say(send,chatId,'جملهٔ کامل برنامهٔ جدید را با تاریخ و ساعت بفرست؛ یا «عنوان: ...» و «توضیحات: ...» بنویس.');}
   else await actionPreview(env,user,chatId,{action_type:'event_delete',record_id:id,revision:r.revision},send);
  }return true}
  const [,id,action]=a!;const d=await db.prepare('SELECT * FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>?').bind(id,user,chatId,Date.now()).first<any>();
  if(!d){await say(send,chatId,'این درخواست منقضی یا قبلاً انجام شده است.');return true}
  const p:Pending=JSON.parse(d.body);if(!['event_edit','event_delete','event_proposal','task_edit','task_delete','snooze'].includes(p.action_type)){await say(send,chatId,'درخواست نامعتبر است.');return true}
  if(action==='cancel'){await db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=?').bind(id,user).run();await say(send,chatId,'لغو شد.');return true}
  if(p.action_type==='snooze'){
   const due=Date.now()+600000,token=crypto.randomUUID().replaceAll('-','');
   const result=await db.batch([
    db.prepare('DELETE FROM mu_telegram_drafts WHERE id=? AND user_id=? AND chat_id=? AND editing=2 AND expires>? RETURNING id').bind(id,user,chatId,Date.now()),
    db.prepare('INSERT INTO mu_telegram_drafts(id,user_id,chat_id,body,expires,editing) SELECT ?,?,?,?,?,3 WHERE changes()=1').bind(token,user,chatId,JSON.stringify({action_type:'snooze_due',text:String(p.text||'').slice(0,1500),due}),due+86400000)
   ]);
   await say(send,chatId,result[1].meta.changes?'۱۰ دقیقه دیگر دوباره یادآوری می‌کنم.':'این درخواست قبلاً انجام شده است.');return true;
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
  const start=today(),from=key(start),to=key(add(start,6));const rows=(await db.prepare("SELECT r.id,r.body FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id JOIN mu_spaces s ON s.id=r.space_id WHERE r.owner_id=? AND m.user_id=? AND r.kind='events' AND s.active=1 ORDER BY r.updated DESC LIMIT 200").bind(user,user).all<any>()).results;
  const events=expandEvents(rows.map((r:any)=>({...JSON.parse(r.body),id:r.id})),from,to).filter((e:any)=>e.invitation_status!=='declined');
  const days=Array.from({length:7},(_,i)=>key(add(start,i))),scores=days.map(day=>({day,busy:events.filter((e:any)=>e.date===day).reduce((sum:number,e:any)=>sum+Math.max(0,Math.min(1440,Number(e.end.slice(0,2))*60+Number(e.end.slice(3)))-Math.max(360,Number(e.start.slice(0,2))*60+Number(e.start.slice(3)))),0)}));
  const min=Math.min(...scores.map(x=>x.busy));await say(send,chatId,`خلوت‌ترین روزهای این هفته: ${scores.filter(x=>x.busy===min).map(x=>x.day).join('، ')}. فقط برنامه‌های حساب خودت بررسی شدند.`);return true;
 }
 if(/وقت آزاد|سرم خلوته|زمان آزاد/.test(s)){
  const couple=await coupleFor(env,user);if(!couple){await say(send,chatId,'برای زمان آزاد مشترک، از تنظیمات روز پارتنر را وصل کن.');return true}
  const candidate=dateOf(s);if(candidate.error||candidate.warnings?.some(w=>w.includes('تاریخ مشخص نشده'))){await say(send,chatId,'روز موردنظر را بگو؛ مثلاً «جمعه وقت آزاد داریم؟».');return true}
  const day=candidate.draft!.date,members=(await db.prepare('SELECT user_id FROM mu_members WHERE space_id=? AND kind=\'couple\' LIMIT 2').bind(couple.space_id).all<any>()).results;if(members.length!==2){await say(send,chatId,'اتصال دونفره فعال نیست.');return true}
  const rows=(await db.prepare("SELECT r.body,r.id FROM mu_records r JOIN mu_spaces s ON s.id=r.space_id WHERE r.kind='events' AND s.active=1 AND ((s.kind='solo' AND r.owner_id IN (?,?)) OR (s.kind='couple' AND r.space_id=?)) ORDER BY r.updated DESC LIMIT 250").bind(members[0].user_id,members[1].user_id,couple.space_id).all<any>()).results;
  const busy=expandEvents(rows.map((r:any)=>({...JSON.parse(r.body),id:r.id})),day,day).filter((e:any)=>e.invitation_status!=='declined');
  const slots=freeSlots(members as any,busy as any,day,30).slice(0,6);await say(send,chatId,slots.length?`زمان‌های آزاد مشترک ${day}:\n`+slots.map(([a,b])=>`${String(Math.floor(a/60)).padStart(2,'0')}:${String(a%60).padStart(2,'0')} تا ${String(Math.floor(b/60)).padStart(2,'0')}:${String(b%60).padStart(2,'0')}`).join('\n'):'برای این روز وقت آزاد مشترک پیدا نشد.');return true;
 }
 if(/^(کارهای من|کارهای امروز|کارهای انجام نشده|کارهای انجام‌نشده|کارهای عقب افتاده|کارهای عقب‌افتاده|کارهای تکمیل شده|کارهای تکمیل‌شده)$/.test(s)||/کارهای عقب افتاده/.test(s)){await listTasks(env,user,chatId,send,/تکمیل/.test(s),/عقب افتاده/.test(s),/امروز/.test(s));return true}
 if(s==='/start'||s.startsWith('/start ')||s==='/menu'||s==='منو'||s==='سلام'){await menu(env,user,chatId,send);return true}
 if(/یادم بنداز/.test(s)&&!/قبل یادم بنداز/.test(s)){
  if(!/ساعت\s*[0-9۰-۹]/.test(s)){await say(send,chatId,'چه ساعتی یادآوری کنم؟ جمله را با تاریخ و ساعت بفرست.');return true}
  const text='کار: '+s.replace('یادم بنداز','').trim();await telegramQuickUpdate(env,{message:{chat,from:actor,text}},send);return true;
 }
 const base=today();let from='',to='';
 if(/^(?:برنامه(?: های|‌های| ها|‌ها|‌ام)?|چه برنامه ای|چه برنامه‌ای)/.test(s)||/چه برنامه‌ای دارم/.test(s)){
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
