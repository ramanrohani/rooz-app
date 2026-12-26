import {telegramOmitted} from './staging-integration-mode';
import {activeCycleSql,hasCycleProcessing} from './cycle-processing';
import {telegramNoticePolicy} from './notifications';
import type {MultiEnv} from './multiuser-auth';
import {tehranDateKey} from './calendar';
import {cycleMilestones,type CycleLog,type CycleSettings} from './period-cycle';

export const cycleReminderPreference=(user:string)=>'cycle-reminders:'+user;
const texts={period:'یادآوری روزاما 🌸 احتمالاً فردا پریودت شروع می‌شه. (تخمینی)',pms:'یادآوری روزاما 🌷 احتمالاً فردا دوره PMS شروع می‌شه. (تخمینی)'};
const localHour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',hourCycle:'h23'});
// Durable state in the existing mu_limits table. `expires` is a transition
// timestamp here, NOT a renewable lease. Never delete/recycle these fences.
export const reminderState={pending:0,sending:1,sent:2,unknown:3,failed_before_send:4,failed:5} as const;

async function candidate(env:MultiEnv,user:string,instant:number){
 const account=await env.DB.prepare(`SELECT t.chat_id,s.enabled,s.show_dots,s.cycle_length,s.period_length
 FROM mu_telegram t JOIN mu_limits p ON p.key='cycle-reminders:'||t.user_id AND p.count=1
 JOIN mu_cycle_settings s ON s.user_id=t.user_id AND s.enabled=1
 JOIN mu_private_preferences profile ON profile.user_id=t.user_id AND profile.gender='female'
 WHERE t.user_id=? AND ${activeCycleSql('t.user_id')}`).bind(user).first<{chat_id:string}&CycleSettings>();
 if(!account||!/^\d{1,20}$/.test(account.chat_id||''))return null;
 const logs=(await env.DB.prepare('SELECT id,start_date,end_date,start_only FROM mu_period_cycles WHERE user_id=? ORDER BY start_date DESC LIMIT 120').bind(user).all<CycleLog>()).results;
 const latest=logs[0];if(!latest)return null;
 const event=cycleMilestones(logs,account,tehranDateKey(new Date(instant))).find(e=>e.days===1&&(e.kind==='period'||e.kind==='pms'));
 if(!event||(event.kind!=='period'&&event.kind!=='pms'))return null;
 return {id:`cycle:${user}:${latest.id}:${event.kind}`,date:event.date,chat:account.chat_id,kind:event.kind};
}

// Schedule is derived anew every minute: no stale queued dates after edits.
// Reuse the project's Tehran day and 08:00 reminder time, with same-day catch-up.
// Identity is owner + observed cycle ID + milestone kind. Editing its predicted
// date does not create a second occurrence. Only a newly observed cycle does.
// At-most-once deliberately trades delivery certainty for duplicate prevention.
export async function runCycleReminders(env:MultiEnv,send:(chat:string,text:string)=>Promise<unknown>,clock=Date.now){
 if(telegramOmitted(env))return;
 if(env.APP_ENV!=='staging'||!env.TELEGRAM_BOT_TOKEN||Number(localHour.format(new Date(clock())))<8)return;
 let after='';
 for(;;){
  const users=(await env.DB.prepare("SELECT t.user_id FROM mu_telegram t JOIN mu_limits p ON p.key='cycle-reminders:'||t.user_id AND p.count=1 WHERE t.chat_id IS NOT NULL AND t.user_id>? ORDER BY t.user_id LIMIT 100").bind(after).all<{user_id:string}>()).results;
  if(!users.length)return;
  for(const {user_id:user} of users){
   const notice=await candidate(env,user,clock());if(!notice)continue;
   const key='cycle-send:'+notice.id;
   await env.DB.prepare('INSERT OR IGNORE INTO mu_limits(key,count,expires) VALUES(?,?,?)').bind(key,reminderState.pending,clock()).run();
   // An abandoned sending state is diagnostic uncertainty, never retryable.
   await env.DB.prepare('UPDATE mu_limits SET count=?,expires=? WHERE key=? AND count=? AND expires<?').bind(reminderState.unknown,clock(),key,reminderState.sending,clock()-120000).run();
   const claim=await env.DB.prepare('UPDATE mu_limits SET count=?,expires=? WHERE key=? AND count IN (?,?)').bind(reminderState.sending,clock(),key,reminderState.pending,reminderState.failed_before_send).run();
   if(!claim.meta.changes)continue; // Only the atomic winner may invoke transport.
   let attempted=false;
   const record=async(state:number)=>{
    for(let attempt=0;;attempt++){
     try{await env.DB.prepare('UPDATE mu_limits SET count=?,expires=? WHERE key=? AND count IN (?,?)').bind(state,clock(),key,reminderState.sending,reminderState.unknown).run();return}
     catch(error){if(attempt===2)throw error}
    }
   };
   try{
    if(await env.DB.prepare('SELECT 1 FROM mu_deliveries WHERE id=?').bind(notice.id).first()){await record(reminderState.sent);continue}
    const fresh=await candidate(env,user,clock());
    if(!fresh||fresh.id!==notice.id||fresh.date!==notice.date||fresh.chat!==notice.chat){await record(reminderState.failed_before_send);continue}
    const policy=await telegramNoticePolicy(env,user,'cycle',clock());
    if(!policy.allow||!await hasCycleProcessing(env,user)){await record(reminderState.failed_before_send);continue}
    attempted=true; // Any exception from transport is non-retryable.
    await send(fresh.chat,policy.preview?texts[fresh.kind]:'روزاما | یک یادآوری خصوصی داری.');
    await record(reminderState.sent);
   }catch(error){
    const rejected=attempted&&error instanceof Error&&/^TELEGRAM_(API_\d{3}|POLL_CONFLICT)$/.test(error.message);
    const state=attempted?(rejected?reminderState.failed:reminderState.unknown):reminderState.failed_before_send;
    // If this write also fails, the durable sending fence still blocks retries.
    try{await record(state)}catch{/* Fail closed; never release the fence. */}
    console.warn('Cycle reminder outcome',rejected?'rejected':attempted?'unknown':'failed_before_send');
   }
  }
  after=users[users.length-1].user_id;
 }
}
