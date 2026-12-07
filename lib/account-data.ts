import {currentUser,digest,passwordValid,randomToken,rateLimit,readBody,reply,sessionCookie,type MultiEnv} from './multiuser-auth';
import {cleanupDeletedGoogleAccount} from './google-calendar';
import {recordStagingFailure} from './staging-monitoring';

const confirmation='حذف حساب';
const cookieCleared=sessionCookie+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
const kinds=['events','personal_tasks','tasks','milestones','comments','moods','preferences','onboarding'];
const fields:Record<string,string[]>={
 events:['title','date','start','end','end_date','all_day','ends_at_midnight','end_time_final','notes','category','color','visibility','shared','repeat_rule','repeat_until','excluded_occurrence_dates','rrule_raw','reminder_minutes','invitation_status','transparency','external_source','google_sync'],
 personal_tasks:['title','done','remind_at','reminder_count','interval_minutes'],
 tasks:['title','due','done','remind_at','reminder_minutes'],
 milestones:['title','date','calendar','annual'],
 comments:['body','created_at'],
 moods:['mood'],
 preferences:['theme','calendar','glassEnabled','glassIntensity','glassBlur','reflectionIntensity','motionEffects','motionIntensity'],
 onboarding:['mode','step','features','completed'],
};

async function personalExport(db:D1Database,userId:string){
 const own=(sql:string)=>db.prepare(sql).bind(userId).all<Record<string,unknown>>().then(r=>r.results);
 const safeOwn=(sql:string)=>own(sql).catch(()=>[] as Record<string,unknown>[]);
 const [profile,records,preferences,goals,sessions,progress,cycles,days,cycleSettings,calendar,telegram,reminders,feedbackReports]=await Promise.all([
  own('SELECT email,name,verified,available_start,available_end,free_until FROM mu_users WHERE id=?'),
  own("SELECT id,kind,body,updated FROM mu_records WHERE owner_id=? AND kind IN ('events','personal_tasks','tasks','milestones','comments','moods','preferences','onboarding') ORDER BY kind,updated,id"),
  own('SELECT gender,birth_date,period_tracker FROM mu_private_preferences WHERE user_id=?'),
  own('SELECT id,title,icon,color,unit,target,start_date,deadline,period,session_minutes,priority,mode,status,weekdays,preferred_start,preferred_end,excluded_dates,excluded_ranges,daily_limit,break_minutes,reminders,created_at,updated_at FROM mu_goals WHERE owner_id=?'),
  own('SELECT s.id,s.goal_id,s.date,s.start,s.end,s.status,s.source,s.created_at FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id WHERE g.owner_id=?'),
  own('SELECT p.id,p.amount,p.occurred_at,p.source,p.created_at,CASE WHEN g.owner_id=p.user_id THEN p.goal_id END AS goal_id FROM mu_goal_progress p JOIN mu_goals g ON g.id=p.goal_id WHERE p.user_id=?'),
  own('SELECT id,start_date,end_date,start_only,flow,symptoms,mood,note,created_at FROM mu_period_cycles WHERE user_id=?'),
  own('SELECT day,symptoms,mood FROM mu_cycle_days WHERE user_id=?'),
  own('SELECT enabled,show_dots,cycle_length,period_length FROM mu_cycle_settings WHERE user_id=?'),
  own('SELECT status,sync_mode,sync_enabled,auto_sync,export_goal_sessions FROM mu_gcal_connections WHERE user_id=?'),
  own('SELECT 1 AS connected FROM mu_telegram WHERE user_id=? AND chat_id IS NOT NULL'),
  own("SELECT key,count FROM mu_limits WHERE key IN ('telegram-digest:'||?1,'cycle-reminders:'||?1)"),
  safeOwn('SELECT reference,category,title,description,reproduction_steps,status,admin_response,created_at,updated_at FROM mu_feedback_reports WHERE user_id=? ORDER BY created_at DESC'),
 ]);
 const data=Object.fromEntries(kinds.map(kind=>[kind,records.filter(r=>r.kind===kind).map(r=>{
  const body=JSON.parse(String(r.body)) as Record<string,unknown>;
  return {id:r.id,updated:r.updated,...Object.fromEntries(fields[kind].filter(k=>Object.hasOwn(body,k)).map(k=>[k,body[k]]))};
 })]));
 return {version:1,exportedAt:new Date().toISOString(),profile:profile[0],records:data,preferences:preferences[0]??null,
  smartGoals:{goals,sessions,progress},cycleTracker:{cycles,days,settings:cycleSettings[0]??null},
  feedback:{reports:feedbackReports},
  integrations:{googleCalendar:calendar[0]??null,telegramConnected:telegram.length>0,telegramDigest:reminders.some(r=>String(r.key).startsWith('telegram-digest:')&&r.count===1),cycleReminders:reminders.some(r=>String(r.key).startsWith('cycle-reminders:')&&r.count===1)}};
}

// Run only after inserting the matching receipt, in the same transaction.
function purgeStatements(db:D1Database,userId:string,receiptHash:string){
 const make=(sql:string)=>db.prepare(sql).bind(userId,receiptHash);
 const gate='EXISTS(SELECT 1 FROM mu_account_deletions WHERE user_id=?1 AND receipt_hash=?2)';
 const pairs="SELECT space_id FROM mu_members WHERE user_id=?1 AND kind='couple'";
 const solo="SELECT space_id FROM mu_members WHERE user_id=?1 AND kind='solo'";
 return [
  make(`DELETE FROM mu_deliveries WHERE ${gate} AND (
   substr(id,1,length(?1)+1)=?1||':' OR substr(id,1,length(?1)+7) IN ('cycle:'||?1||':','digest:'||?1||':')
   OR substr(id,1,length(?1)+13)='anniversary:'||?1||':'
   OR (id GLOB 'goal*:*' AND (instr(id,':'||?1||':')>0 OR substr(id,-length(?1)-1)=':'||?1))
   OR EXISTS(SELECT 1 FROM mu_records r WHERE r.owner_id=?1 AND instr(mu_deliveries.id,':'||r.id||':')>0)
   OR EXISTS(SELECT 1 FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id WHERE g.owner_id=?1 AND mu_deliveries.id GLOB 'goal*:*' AND instr(mu_deliveries.id,':'||s.id||':')>0)
   OR EXISTS(SELECT 1 FROM mu_goals g WHERE g.owner_id=?1 AND mu_deliveries.id GLOB 'goal*:*' AND instr(mu_deliveries.id,':'||g.id||':')>0)
  )`),
  make(`DELETE FROM mu_limits WHERE ${gate} AND (key IN ('cycle-reminders:'||?1,'telegram-digest:'||?1) OR instr(key,'cycle-send:cycle:'||?1||':')=1)`),
  make(`DELETE FROM mu_signup_codes WHERE ${gate} AND email=(SELECT email FROM mu_users WHERE id=?1)`),
  make(`DELETE FROM mu_invites WHERE ${gate} AND (owner=?1 OR accepted_by=?1 OR owner IN (SELECT user_id FROM mu_members WHERE space_id IN (${pairs})))`),
  make(`DELETE FROM mu_telegram_drafts WHERE ${gate} AND COALESCE(json_extract(body,'$.source_record_id'),json_extract(body,'$.record_id')) IN (SELECT id FROM mu_records WHERE owner_id=?1)`),
  make(`DELETE FROM mu_telegram_drafts WHERE ${gate} AND user_id IN (SELECT user_id FROM mu_members WHERE space_id IN (${pairs}))
   AND json_extract(body,'$.action_type') IN ('snooze','snooze_due')
   AND COALESCE(json_extract(body,'$.source_record_id'),json_extract(body,'$.record_id'),'')=''`),
  make(`DELETE FROM mu_records WHERE ${gate} AND ((kind='cycle_consent' AND EXISTS(SELECT 1 FROM mu_members m WHERE m.user_id=?1 AND m.kind='couple' AND body=json_quote(m.space_id))) OR
   (kind='comments' AND json_extract(body,'$.event_id') IN (SELECT id FROM mu_records WHERE owner_id=?1 AND kind='events')))`),
  make(`UPDATE mu_records SET body=json_remove(body,'$.assignee','$.proposal_by'),revision=revision+1 WHERE ${gate} AND owner_id<>?1 AND
   ((kind='tasks' AND json_extract(body,'$.assignee')=?1) OR (kind='events' AND json_extract(body,'$.proposal_by')=?1))`),
  make(`UPDATE mu_spaces SET active=0 WHERE ${gate} AND id IN (${pairs})`),
  make(`DELETE FROM mu_members WHERE ${gate} AND space_id IN (${pairs}) AND user_id<>?1`),
  make(`DELETE FROM mu_goal_progress WHERE ${gate} AND user_id=?1`),
  make(`DELETE FROM mu_goal_rejections WHERE ${gate} AND user_id=?1`),
  make(`DELETE FROM mu_goal_notifications WHERE ${gate} AND user_id=?1`),
  make(`UPDATE mu_goal_sessions SET created_by=(SELECT owner_id FROM mu_goals WHERE id=goal_id) WHERE ${gate} AND created_by=?1 AND goal_id IN (SELECT id FROM mu_goals WHERE owner_id<>?1)`),
  make(`DELETE FROM mu_goals WHERE ${gate} AND owner_id=?1`),
  make(`DELETE FROM mu_records WHERE ${gate} AND owner_id=?1`),
  ...['mu_sessions','mu_tokens','mu_telegram','mu_telegram_drafts'].map(table=>make(`DELETE FROM ${table} WHERE ${gate} AND user_id=?1`)),
  make(`UPDATE mu_spaces SET active=0 WHERE ${gate} AND id IN (${solo})`),
  make(`DELETE FROM mu_members WHERE ${gate} AND user_id=?1`),
  make(`DELETE FROM mu_users WHERE ${gate} AND id=?1`),
 ];
}

async function deleteAccount(db:D1Database, user:{id:string;password:string}, sessionHash:string,receiptHash:string){
 const now=Date.now();
 const first=db.prepare(`INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state,access_token_enc,refresh_token_enc,channels,next_attempt)
  SELECT u.id,?2,?3,CASE WHEN c.id IS NULL THEN 'complete' ELSE 'pending' END,
   COALESCE(c.access_token_enc,''),COALESCE(c.refresh_token_enc,''),
   COALESCE((SELECT json_group_array(json_object('id',channel_id,'resourceId',resource_id))
    FROM mu_gcal_watch_channels WHERE user_id=u.id AND status='active' AND expiration>?3),'[]'),?3
  FROM mu_users u LEFT JOIN mu_gcal_connections c ON c.user_id=u.id
  WHERE u.id=?1 AND u.password=?4 AND u.verified=1
   AND EXISTS(SELECT 1 FROM mu_sessions WHERE user_id=u.id AND hash=?5 AND expires>?3)
   AND NOT EXISTS(SELECT 1 FROM mu_gcal_connections active
    WHERE active.user_id=u.id AND (active.sync_lock_until>?3 OR active.refresh_lock_until>?3))
   AND NOT EXISTS(SELECT 1 FROM mu_gcal_outbox active
    WHERE active.user_id=u.id AND active.status='processing' AND active.lease_until>?3)
  ON CONFLICT(user_id) DO NOTHING`).bind(user.id,receiptHash,now,user.password,sessionHash);
 const results=await db.batch([first,...purgeStatements(db,user.id,receiptHash)]);
 return !!results[0].meta.changes;
}

// For an isolated restore snapshot only. It never uses restored provider secrets.
export async function replayAccountDeletion(db:D1Database,row:{user_id:string;receipt_hash:string;deleted_at:number}){
 const first=db.prepare(`INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state)
  VALUES(?,?,?,'manual_revoke') ON CONFLICT(user_id) DO UPDATE SET
  receipt_hash=excluded.receipt_hash,deleted_at=excluded.deleted_at,state='manual_revoke',
  access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0`)
  .bind(row.user_id,row.receipt_hash,row.deleted_at);
 await db.batch([first,...purgeStatements(db,row.user_id,row.receipt_hash)]);
}

type CleanupJob={user_id:string;access_token_enc:string;refresh_token_enc:string;channels:string;attempts:number;deleted_at:number};
export async function runAccountDeletionCleanup(env:MultiEnv){
 const db=env.DB,now=Date.now();
 await db.prepare("UPDATE mu_account_deletions SET state='manual_revoke',access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0 WHERE state='pending' AND deleted_at<=? AND lease_until<=?").bind(now-3600000,now).run();
 for(let i=0;i<2;i++){
  const lease=Date.now()+120000;
  const job=await db.prepare(`UPDATE mu_account_deletions SET lease_until=?,attempts=attempts+1 WHERE user_id=(
   SELECT user_id FROM mu_account_deletions WHERE state='pending' AND next_attempt<=? AND lease_until<=? ORDER BY next_attempt LIMIT 1
  ) RETURNING user_id,access_token_enc,refresh_token_enc,channels,attempts,deleted_at`).bind(lease,now,now).first<CleanupJob>();
  if(!job)break;
  const done=await cleanupDeletedGoogleAccount(env,job).catch(()=>false);
  if(!done)recordStagingFailure('account_cleanup_retry');
  const finished=done||job.attempts>=3||job.deleted_at<=Date.now()-3600000;
  if(finished)await db.prepare("UPDATE mu_account_deletions SET state=?,access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0 WHERE user_id=? AND lease_until=?").bind(done?'complete':'manual_revoke',job.user_id,lease).run();
  else await db.prepare('UPDATE mu_account_deletions SET lease_until=0,next_attempt=? WHERE user_id=? AND lease_until=?').bind(Date.now()+job.attempts*60000,job.user_id,lease).run();
 }
}

export async function accountDataRequest(req:Request,env:MultiEnv,background?:{waitUntil(work:Promise<unknown>):void}){
 const url=new URL(req.url);
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر است.'},403);
 const body=await readBody(req,2048);
 if(url.pathname==='/api/account/deletion-status'){
  if(typeof body?.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt))return reply({error:'رسید نامعتبر است.'},400);
  const result=await env.DB.prepare('SELECT state FROM mu_account_deletions WHERE receipt_hash=?').bind(await digest(body.receipt)).first<{state:string}>();
  return result?reply({state:result.state}):reply({error:'رسید پیدا نشد.'},404);
 }
 if(!['/api/account/export','/api/account/delete'].includes(url.pathname))return reply({error:'مسیر پیدا نشد.'},404);
 if(url.pathname.endsWith('/delete')&&env.ACCOUNT_DELETION_ENABLED!=='true'){
  return reply({error:'حذف حساب در حال حاضر غیرفعال است.',code:'ACCOUNT_DELETION_DISABLED'},503);
 }
 const cookie=req.headers.get('cookie')||'';
 const user=await currentUser(cookie,env);
 if(!user)return reply({error:'دوباره وارد حساب شو.'},401);
 if(!await rateLimit(env,'account-data:'+user.id,5,900000))return reply({error:'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کن.'},429);
 if(url.pathname.endsWith('/delete')&&body?.confirmation!==confirmation)return reply({error:'عبارت تأیید حذف را دقیق وارد کن.'},400);
 if(typeof body?.password!=='string'||!body.password||body.password.length>128||!await passwordValid(body.password,user.password)){
  return reply({error:'رمز عبور درست نیست.'},403);
 }
 if(url.pathname.endsWith('/export')){
  const data=await personalExport(env.DB,user.id);
  const active=await currentUser(cookie,env);
  if(active?.id!==user.id||active.password!==user.password)return reply({error:'نشست معتبر نیست.'},401);
  return reply(data,200,{'Content-Disposition':'attachment; filename="roozama-data.json"','X-Content-Type-Options':'nosniff'});
 }
 const token=cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1)||'';
 if(body?.receipt!==undefined&&(typeof body.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt)))return reply({error:'رسید نامعتبر است.'},400);
 const receipt:string=body?.receipt||randomToken(),receiptHash=await digest(receipt);
 if(!await deleteAccount(env.DB,user,await digest(token),receiptHash))return reply({error:'حذف شروع نشد. اگر همگام‌سازی در جریان است، کمی بعد دوباره تلاش کن.'},409);
 const result=await env.DB.prepare('SELECT state FROM mu_account_deletions WHERE receipt_hash=?').bind(receiptHash).first<{state:string}>();
 if(result?.state==='pending')background?.waitUntil(runAccountDeletionCleanup(env).catch(()=>console.warn('Account cleanup will retry')));
 return reply({state:result?.state||'pending',receipt},result?.state==='complete'?200:202,{'Set-Cookie':cookieCleared});
}
