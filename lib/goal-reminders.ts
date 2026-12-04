import type {MultiEnv} from './multiuser-auth';
import {telegramDate} from './telegram';

export async function runGoalReminders(env:MultiEnv,send:(chat:string,text:string,buttons:{inline_keyboard:{text:string;callback_data:string}[][]})=>Promise<unknown>,now=Date.now()){
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const fields=Object.fromEntries(local.map(p=>[p.type,p.value]));const hour=Number(fields.hour);
 if(hour<8||hour>=22)return 0;
 const day=`${fields.year}-${fields.month}-${fields.day}`,clock=`${fields.hour}:${fields.minute}`;
 const rows=(await env.DB.prepare("SELECT s.id,s.date,s.start,g.id AS goal_id,g.title,g.owner_id,g.space_id,t.chat_id,u.id AS user_id,u.name FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id JOIN mu_spaces space ON space.id=g.space_id AND space.active=1 JOIN mu_members member ON member.space_id=g.space_id JOIN mu_users u ON u.id=member.user_id JOIN mu_telegram t ON t.user_id=u.id AND t.chat_id IS NOT NULL WHERE s.status='scheduled' AND g.status='active' AND g.reminders=1 AND s.date=? AND s.start BETWEEN ? AND ? LIMIT 100").bind(day,clock,offset(clock,16)).all<{id:string;date:string;start:string;title:string;chat_id:string;user_id:string;name:string}>()).results;
 let sent=0;
 for(const row of rows){const id=`goal:${row.id}:${row.user_id}`;
  if(!(await env.DB.prepare('INSERT OR IGNORE INTO mu_deliveries(id,sent_at) VALUES(?,?)').bind(id,now).run()).meta.changes)continue;
  const message=`🎯 روزاما | هدف‌های من\n\n${row.name}، جلسهٔ «${row.title}» در ${telegramDate(row.date)}، ساعت ${row.start} شروع می‌شود.`;
  try{await send(String(row.chat_id),message,{inline_keyboard:[[{text:'انجام شد',callback_data:`g:${row.id}:done`},{text:'رد کردن',callback_data:`g:${row.id}:cancel`}]]});sent++}catch{ /* A claimed send with an ambiguous outcome is never retried. */ }
 }
 return sent;
}
function offset(value:string,minutes:number){const total=Number(value.slice(0,2))*60+Number(value.slice(3))+minutes;return `${String(Math.min(23,Math.floor(total/60))).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`}
