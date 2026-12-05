import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
export const dynamic = 'force-dynamic';
const OWNER_EMAIL=(env as unknown as {OWNER_EMAIL?:string}).OWNER_EMAIL||'ramanspo2i@gmail.com';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const bad=(error='اطلاعات واردشده معتبر نیست.',status=400)=>json({error},status);
const text=(s:unknown,max=100)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const validTime=(s:unknown)=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const validDate=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const timeRange=(s:unknown,e:unknown)=>validTime(s)&&validTime(e)&&String(s)<String(e);
const conflict=()=>bad('اطلاعات در دستگاه دیگری تغییر کرده؛ دوباره بازش کن.',409);
async function member(){
 const user=await getChatGPTUser();if(!user)throw Error('401');if(!env.DB)throw Error('503');
 let m=await env.DB.prepare('SELECT * FROM members WHERE id=?').bind(user.userId).first();
 if(!m){const slot=user.userId==='internal:raman'||user.email.toLowerCase()===OWNER_EMAIL?1:2;await env.DB.prepare('INSERT OR IGNORE INTO members (id,slot,name,email) VALUES (?,?,?,?)').bind(user.userId,slot,user.userId.startsWith('internal:')?user.displayName:slot===1?'من':'پارتنر',user.email).run();m=await env.DB.prepare('SELECT * FROM members WHERE id=?').bind(user.userId).first()}
 if(!m)throw Error('403');return m;
}
function fail(e:unknown){let code=e instanceof Error?e.message:'';if(['401','403','503'].includes(code))return bad(code==='401'?'برای ادامه وارد حساب شو.':code==='403'?'این فضا فقط برای دو نفر است.':'ذخیره‌سازی موقتاً در دسترس نیست.',Number(code));console.error('Calendar request failed');return bad('ارتباط با سرور برقرار نشد. دوباره تلاش کن.',500)}
export async function GET(){try{
 const me=await member(),db=env.DB!;
 const members=(await db.prepare('SELECT id,slot,name,available_start,available_end,free_until FROM members ORDER BY slot').all()).results;
 const rows=(await db.prepare('SELECT events.*,event_colors.color FROM events LEFT JOIN event_colors ON event_colors.event_id=events.id ORDER BY date,start').all()).results;
 const events=rows.map(e=>e.owner_id!==me.id&&e.visibility==='busy'?{
  id:e.id,owner_id:e.owner_id,date:e.date,start:e.start,end:e.end,
  repeat_rule:e.repeat_rule,repeat_until:e.repeat_until,title:'زمان مشغول',notes:'',category:'personal',
  color:'#ACC8B0',visibility:'busy',shared:0,invitation_status:'none',revision:0
 }:e);
 const comments=(await db.prepare("SELECT c.* FROM comments c JOIN events e ON e.id=c.event_id WHERE e.owner_id=? OR e.visibility='details' ORDER BY c.created_at").bind(me.id).all()).results;
 const tasks=(await db.prepare('SELECT * FROM tasks ORDER BY done,due,title').all()).results;
 const milestones=(await db.prepare('SELECT * FROM milestones ORDER BY date').all()).results;
 const personal_tasks=(await db.prepare('SELECT * FROM personal_tasks WHERE owner_id=? ORDER BY done,remind_at').bind(me.id).all()).results;
 return json({me:me.id,members,events,comments,tasks,milestones,personal_tasks,syncedAt:new Date().toISOString()});
 }catch(e){return fail(e)}}
export async function POST(req:Request){try{
 const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)return bad('درخواست نامعتبر است.',403);
 if(Number(req.headers.get('content-length'))>40000)return bad('حجم درخواست بیش از حد است.',413);
 const me=await member(),db=env.DB!;let b:any;try{b=await req.json()}catch{return bad()}
 if(!b||typeof b!=='object')return bad();

 if(b.action==='personal_save'){
  if(!text(b.title,150)||!Number.isInteger(b.reminder_count)||b.reminder_count<0||b.reminder_count>10||![15,30,60,120,1440].includes(b.interval_minutes))return bad();
  if(b.reminder_count&&(!validDate(b.date)||!validTime(b.time)))return bad('تاریخ و ساعت یادآوری را وارد کن.');
  const remindAt=b.reminder_count?b.date+'T'+b.time+':00+03:30':'';
  if(b.reminder_count&&Date.parse(remindAt)<=Date.now())return bad('زمان اولین یادآوری باید در آینده باشد.');
  await db.prepare('INSERT INTO personal_tasks(id,owner_id,title,remind_at,reminder_count,interval_minutes) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),me.id,b.title.trim(),remindAt,b.reminder_count,b.interval_minutes).run();
  return json({ok:true});
 }
 if(b.action==='personal_toggle'||b.action==='personal_delete'){
  if(typeof b.id!=='string'||!Number.isInteger(b.revision))return bad();
  if(b.action==='personal_toggle'&&typeof b.done!=='boolean')return bad();
  const result=b.action==='personal_delete'
   ?await db.prepare('DELETE FROM personal_tasks WHERE id=? AND owner_id=? AND revision=?').bind(b.id,me.id,b.revision).run()
   :await db.prepare('UPDATE personal_tasks SET done=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=?').bind(b.done?1:0,b.id,me.id,b.revision).run();
  return result.meta.changes?json({ok:true}):conflict();
 }
 if(b.action==='profile'){
  if(!text(b.name,40)||!timeRange(b.available_start,b.available_end))return bad('نام و بازهٔ ساعت را درست وارد کن.');
  await db.prepare('UPDATE members SET name=?,available_start=?,available_end=? WHERE id=?').bind(b.name.trim(),b.available_start,b.available_end,me.id).run();return json({ok:true});
 }
 if(b.action==='free_now'){
  if(![0,30,60,120,180].includes(b.minutes))return bad();
  const until=b.minutes?new Date(Date.now()+b.minutes*60000).toISOString():'';
  await db.prepare('UPDATE members SET free_until=? WHERE id=?').bind(until,me.id).run();return json({ok:true});
 }
 if(b.action==='task_save'){
  if(!text(b.title,150)||typeof b.assignee!=='string'||(b.due&&!validDate(b.due)))return bad('عنوان، مسئول و تاریخ کار را بررسی کن.');
  if(!await db.prepare('SELECT id FROM members WHERE id=?').bind(b.assignee).first())return bad('مسئول باید یکی از دو عضو باشد.');
  if(b.id){const old=await db.prepare('SELECT * FROM tasks WHERE id=?').bind(String(b.id)).first();if(!old||old.created_by!==me.id)return bad('ویرایش عنوان و مسئول فقط با سازندهٔ کار است.',403);const r=await db.prepare('UPDATE tasks SET title=?,assignee=?,due=?,revision=revision+1 WHERE id=? AND revision=?').bind(b.title.trim(),b.assignee,b.due||'',b.id,b.revision).run();if(!r.meta.changes)return conflict()}
  else await db.prepare('INSERT INTO tasks (id,title,created_by,assignee,due) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),b.title.trim(),me.id,b.assignee,b.due||'').run();return json({ok:true});
 }
 if(['task_toggle','task_delete'].includes(b.action)){
  const old=await db.prepare('SELECT * FROM tasks WHERE id=?').bind(String(b.id)).first();if(!old)return bad('کار پیدا نشد.',404);
  if(b.action==='task_delete'){if(old.created_by!==me.id)return bad('حذف فقط با سازندهٔ کار است.',403);const r=await db.prepare('DELETE FROM tasks WHERE id=? AND revision=?').bind(b.id,b.revision).run();if(!r.meta.changes)return conflict()}
  else{if(old.created_by!==me.id&&old.assignee!==me.id)return bad('این کار به تو واگذار نشده.',403);if(typeof b.done!=='boolean')return bad();const r=await db.prepare('UPDATE tasks SET done=?,revision=revision+1 WHERE id=? AND revision=?').bind(b.done?1:0,b.id,b.revision).run();if(!r.meta.changes)return conflict()}return json({ok:true});
 }
 if(b.action==='milestone_save'){
  if(!text(b.title)||!validDate(b.date)||!['persian','gregory'].includes(b.calendar)||typeof b.annual!=='boolean')return bad();
  await db.prepare('INSERT INTO milestones (id,title,date,calendar,annual,owner_id) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),b.title.trim(),b.date,b.calendar,b.annual?1:0,me.id).run();return json({ok:true});
 }
 if(b.action==='milestone_delete'){const r=await db.prepare('DELETE FROM milestones WHERE id=? AND owner_id=?').bind(String(b.id),me.id).run();return r.meta.changes?json({ok:true}):bad('حذف فقط با سازندهٔ مناسبت است.',403)}
 if(['comment_add','comment_delete'].includes(b.action)){
  if(b.action==='comment_delete'){const r=await db.prepare('DELETE FROM comments WHERE id=? AND owner_id=?').bind(String(b.id),me.id).run();return r.meta.changes?json({ok:true}):bad('فقط پیام خودت را می‌توانی حذف کنی.',403)}
  const e=await db.prepare('SELECT * FROM events WHERE id=?').bind(String(b.event_id)).first();if(!e)return bad('این رویداد حذف شده.',404);
  if(e.visibility==='busy')return bad('گفت‌وگو فقط برای رویدادهایی با جزئیات قابل‌مشاهده فعال است.',403);
  if(!text(b.body,1500))return bad('متن پیام را وارد کن (حداکثر ۱۵۰۰ حرف).');
  await db.prepare('INSERT INTO comments (id,event_id,owner_id,body,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),b.event_id,me.id,b.body.trim(),new Date().toISOString()).run();return json({ok:true});
 }
 if(b.action==='respond'){
  const e=await db.prepare('SELECT * FROM events WHERE id=?').bind(String(b.id)).first();if(!e||!e.shared)return bad('دعوت پیدا نشد.',404);
  if(!['pending','proposed'].includes(String(e.invitation_status)))return conflict();
  const responder=e.invitation_status==='proposed'?e.proposal_by:e.owner_id;if(responder===me.id)return bad('پاسخ باید از طرف مقابل باشد.',403);
  let result;
  if(b.response==='propose'){
   if(!validDate(b.date)||!timeRange(b.start,b.end))return bad('تاریخ و ساعت پیشنهادی را بررسی کن.');
   if(e.repeat_rule!=='none')return bad('برای تغییر سری تکراری از سازنده بخواه سری را ویرایش کند.');
   result=await db.prepare("UPDATE events SET invitation_status='proposed',proposed_date=?,proposed_start=?,proposed_end=?,proposal_by=?,revision=revision+1 WHERE id=? AND revision=?").bind(b.date,b.start,b.end,me.id,b.id,b.revision).run();
  }else if(b.response==='accept'){
   const proposed=e.invitation_status==='proposed';result=await db.prepare("UPDATE events SET invitation_status='accepted',date=?,start=?,end=?,proposed_date='',proposed_start='',proposed_end='',proposal_by='',revision=revision+1 WHERE id=? AND revision=?").bind(proposed?e.proposed_date:e.date,proposed?e.proposed_start:e.start,proposed?e.proposed_end:e.end,b.id,b.revision).run();
  }else if(b.response==='decline')result=await db.prepare("UPDATE events SET invitation_status='declined',revision=revision+1 WHERE id=? AND revision=?").bind(b.id,b.revision).run();else return bad();
  if(!result.meta.changes)return conflict();return json({ok:true});
 }
 if(b.action==='delete'){
  const old=await db.prepare('SELECT * FROM events WHERE id=?').bind(String(b.id)).first();if(!old||old.owner_id!==me.id)return bad('فقط رویدادهای خودت را می‌توانی حذف کنی.',403);
  const r=await db.prepare('DELETE FROM events WHERE id=? AND owner_id=? AND revision=?').bind(b.id,me.id,b.revision).run();return r.meta.changes?json({ok:true}):conflict();
 }
 if(b.action!=='save')return bad();const e=b.event;
 if(!e||!text(e.title)||!validDate(e.date)||!timeRange(e.start,e.end)||!['personal','work','learn','health'].includes(e.category)||!['details','busy'].includes(e.visibility)||typeof e.notes!=='string'||e.notes.length>3000||typeof e.shared!=='boolean')return bad('عنوان، تاریخ و ساعت پایان را بررسی کن.');
 if(e.color!==undefined&&!/^#[0-9a-fA-F]{6}$/.test(e.color))return bad('رنگ معتبر انتخاب کن.');
 const rule=e.repeat_rule||'none',until=e.repeat_until||'',reminder=e.reminder_minutes??15;
 if(!['none','daily','daily_except_friday','weekly','monthly'].includes(rule)||![0,5,10,15,30,60,1440].includes(reminder))return bad();
 if(rule!=='none'&&(!validDate(until)||until<e.date||Date.parse(until)-Date.parse(e.date)>366*86400000))return bad('برای تکرار، پایان را حداکثر یک سال پس از شروع انتخاب کن.');
 if(e.shared&&e.visibility==='busy')return bad('برنامهٔ مشترک باید برای هر دو نفر قابل‌مشاهده باشد.');
 if(e.shared&&(await db.prepare('SELECT COUNT(*) AS n FROM members').first<any>())?.n!==2)return bad('پارتنرت باید ابتدا وارد فضای دونفره شود.');
 const id=e.id||crypto.randomUUID();if(typeof id!=='string'||id.length>150)return bad();const old=await db.prepare('SELECT * FROM events WHERE id=?').bind(id).first();
 // Changing time or participation asks the other member to confirm again.
 const changed=!old||old.date!==e.date||old.start!==e.start||old.end!==e.end||old.shared!==Number(e.shared)||old.repeat_rule!==rule||old.repeat_until!==until;
 const status=e.shared?(changed?'pending':old?.invitation_status||'pending'):'none';
 if(old){if(old.owner_id!==me.id)return bad('فقط رویدادهای خودت را می‌توانی ویرایش کنی.',403);
  const r=await db.prepare('UPDATE events SET title=?,date=?,start=?,end=?,category=?,notes=?,visibility=?,shared=?,repeat_rule=?,repeat_until=?,reminder_minutes=?,invitation_status=?,proposed_date=?,proposed_start=?,proposed_end=?,proposal_by=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=?').bind(e.title.trim(),e.date,e.start,e.end,e.category,e.notes,e.visibility,e.shared?1:0,rule,rule==='none'?'':until,reminder,status,changed?'':old.proposed_date,changed?'':old.proposed_start,changed?'':old.proposed_end,changed?'':old.proposal_by,id,me.id,e.revision).run();if(!r.meta.changes)return conflict();
 }else{if(e.revision)return conflict();await db.prepare('INSERT INTO events (id,owner_id,title,date,start,end,category,notes,visibility,shared,repeat_rule,repeat_until,reminder_minutes,invitation_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,me.id,e.title.trim(),e.date,e.start,e.end,e.category,e.notes,e.visibility,e.shared?1:0,rule,rule==='none'?'':until,reminder,status).run()}
 if(e.color)await db.prepare('INSERT INTO event_colors(event_id,color) SELECT id,? FROM events WHERE id=? AND revision=? ON CONFLICT(event_id) DO UPDATE SET color=excluded.color').bind(e.color,id,old?Number(old.revision)+1:1).run();
 return json({ok:true,id});
 }catch(e){return fail(e)}}
