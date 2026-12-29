import {telegramOmitted} from './staging-integration-mode';
import {telegramNoticePolicy} from './notifications';
import {rateLimit,type MultiEnv} from './multiuser-auth';
import {telegramDate} from './telegram';

type Buttons={inline_keyboard:{text:string;callback_data:string}[][]};
export async function runGoalReminders(env:MultiEnv,send:(chat:string,text:string,buttons?:Buttons)=>Promise<unknown>,now=Date.now()){
 if(telegramOmitted(env))return;
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const fields=Object.fromEntries(local.map(p=>[p.type,p.value]));const hour=Number(fields.hour);
 if(hour<8||hour>=22)return 0;
 const day=`${fields.year}-${fields.month}-${fields.day}`,clock=`${fields.hour}:${fields.minute}`;
 const deliver=async(userId:string,id:string,chat:string,message:string,buttons?:Buttons)=>{
  if(!(await telegramNoticePolicy(env,userId,id.startsWith('goal-weekly:')?'summaries':'goals',now)).allow)return false;
  if(!(await env.DB.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run()).meta.changes)return false;
  if(!await rateLimit(env,'goal-notice:'+userId,3,86400000))return false;
  if(!await env.DB.prepare('SELECT 1 FROM mu_telegram WHERE user_id=? AND chat_id=?').bind(userId,chat).first())return false;
  try{await send(chat,message,buttons);return true}catch{return false}
 };
 await env.DB.prepare("UPDATE mu_goal_sessions SET status='missed',revision=revision+1 WHERE status='scheduled' AND (date<? OR (date=? AND end<?)) AND goal_id IN (SELECT id FROM mu_goals WHERE reminders=1 AND status='active')").bind(day,day,clock).run();
 const rows=(await env.DB.prepare("SELECT s.id,s.date,s.start,g.id AS goal_id,g.title,g.owner_id,g.space_id,t.chat_id,u.id AS user_id,u.name FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id JOIN mu_spaces space ON space.id=g.space_id AND space.active=1 JOIN mu_members member ON member.space_id=g.space_id JOIN mu_users u ON u.id=member.user_id JOIN mu_telegram t ON t.user_id=u.id AND t.chat_id IS NOT NULL WHERE s.status='scheduled' AND g.status='active' AND g.reminders=1 AND s.date=? AND s.start BETWEEN ? AND ? LIMIT 100").bind(day,clock,offset(clock,16)).all<{id:string;date:string;start:string;title:string;chat_id:string;user_id:string;name:string}>()).results;
 let sent=0;
 for(const row of rows){const id=`goal:${row.id}:${row.user_id}`;
  const message=`🎯 روزاما | هدف‌های من\n\n${row.name}، جلسهٔ «${row.title}» در ${telegramDate(row.date)}، ساعت ${row.start} شروع می‌شود.`;
  if(await deliver(row.user_id,id,String(row.chat_id),message,{inline_keyboard:[[{text:'انجام شد',callback_data:`g:${row.id}:done`},{text:'رد کردن',callback_data:`g:${row.id}:cancel`}]]}))sent++;
 }
 const missed=(await env.DB.prepare("SELECT s.id,s.date,g.title,t.chat_id,u.id AS user_id FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id AND g.reminders=1 AND g.status='active' JOIN mu_spaces space ON space.id=g.space_id AND space.active=1 JOIN mu_members member ON member.space_id=g.space_id JOIN mu_users u ON u.id=member.user_id JOIN mu_telegram t ON t.user_id=u.id AND t.chat_id IS NOT NULL WHERE s.status='missed' AND s.date>=? AND s.date<=? LIMIT 100").bind(previousDay(day),day).all<{id:string;date:string;title:string;chat_id:string;user_id:string}>()).results;
 for(const row of missed)if(await deliver(row.user_id,`goal-missed:${row.id}:${row.user_id}`,String(row.chat_id),`🎯 روزاما | جلسهٔ «${row.title}» در ${telegramDate(row.date)} انجام نشد. زمان‌های بعدی را در هدف‌های من ببین.`))sent++;
 const goals=(await env.DB.prepare("SELECT g.id,g.title,g.target,g.start_date,g.deadline,u.id AS user_id,t.chat_id,COALESCE(SUM(p.amount),0) AS completed,COALESCE(SUM(CASE WHEN p.occurred_at>=? THEN p.amount ELSE 0 END),0) AS weekly FROM mu_goals g JOIN mu_spaces space ON space.id=g.space_id AND space.active=1 JOIN mu_members member ON member.space_id=g.space_id JOIN mu_users u ON u.id=member.user_id JOIN mu_telegram t ON t.user_id=u.id AND t.chat_id IS NOT NULL LEFT JOIN mu_goal_progress p ON p.goal_id=g.id WHERE g.reminders=1 AND g.status='active' GROUP BY g.id,u.id LIMIT 100").bind(now-7*86400000).all<{id:string;title:string;target:number;start_date:string;deadline:string;user_id:string;chat_id:string;completed:number;weekly:number}>()).results;
 for(const row of goals){
  const milestone=Math.min(100,Math.floor(row.completed/row.target*4)*25);
  if(milestone>=25&&await deliver(row.user_id,`goal-milestone:${row.id}:${row.user_id}:${milestone}`,String(row.chat_id),milestone===100?`🎯 روزاما | هدف «${row.title}» تکمیل شد!`:`🎯 روزاما | ${milestone}٪ از هدف «${row.title}» انجام شد.`))sent++;
  const totalDays=Math.max(1,Math.ceil((Date.parse(row.deadline)-Date.parse(row.start_date))/86400000)),elapsedDays=Math.max(0,Math.floor((Date.parse(day)-Date.parse(row.start_date))/86400000));
  const week=Math.floor(Date.parse(day)/604800000);
  if(elapsedDays>=3&&day<=row.deadline&&row.completed<row.target*elapsedDays/totalDays*.7&&await deliver(row.user_id,`goal-behind:${row.id}:${row.user_id}:${week}`,String(row.chat_id),`🎯 روزاما | برای هدف «${row.title}» از برنامه عقب افتادی. زمان‌های آزاد پیشنهادی را در هدف‌های من ببین.`))sent++;
 }
 if(new Date(day+'T12:00:00Z').getUTCDay()===6&&hour>=8&&hour<11){
  const users=new Map<string,{chat:string;total:number;count:number}>();for(const row of goals){const current=users.get(row.user_id)||{chat:String(row.chat_id),total:0,count:0};current.total+=row.weekly;current.count++;users.set(row.user_id,current)}
  for(const [userId,summary] of users)if(await deliver(userId,`goal-weekly:${userId}:${day}`,summary.chat,`🎯 روزاما | خلاصهٔ هفتگی هدف‌ها\nدر ۷ روز گذشته ${summary.total} واحد پیشرفت در ${summary.count} هدف ثبت کردی.`))sent++;
 }
 return sent;
}
function offset(value:string,minutes:number){const total=Number(value.slice(0,2))*60+Number(value.slice(3))+minutes;return `${String(Math.min(23,Math.floor(total/60))).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`}
function previousDay(day:string){return new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10)}
