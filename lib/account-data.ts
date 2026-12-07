import {currentUser,digest,passwordValid,randomToken,rateLimit,readBody,reply,sessionCookie,type MultiEnv} from './multiuser-auth';
import {cleanupDeletedGoogleAccount} from './google-calendar';
import {recordStagingFailure} from './staging-monitoring';
 import {
 advanceTombstoneState,
 assertValidLifecycleTransition,
 commitTombstone,
 computeAccountToken,
 createR2LedgerStore,
 DeletionLedgerError,
 deriveLedgerKeys,
 hasValidLedgerKey,
 loadAndVerifyLedger,
 type CommittedLifecycleState,
 type D1DeletionState,
 type DeletionLedgerStore,
 type DeletionLifecycleState,
} from './account-deletion-ledger';

const confirmation='حذف حساب';
const cookieCleared=sessionCookie+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

export function resolveDeletionLedgerStore(env:MultiEnv):DeletionLedgerStore|null{
 if(env.DELETION_LEDGER_STORE)return env.DELETION_LEDGER_STORE;
 if(env.DELETION_LEDGER_BUCKET)return createR2LedgerStore(env.DELETION_LEDGER_BUCKET);
 return null;
}

export function isDeletionLedgerConfigured(env:MultiEnv):boolean{
 return Boolean(resolveDeletionLedgerStore(env))&&hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,env.GOOGLE_TOKEN_ENCRYPTION_KEY);
}

export function checkAccountDeletionReadiness(env:MultiEnv):{
 enabled:boolean;
 ledgerConfigured:boolean;
 ready:boolean;
 code:'READY'|'ACCOUNT_DELETION_DISABLED'|'DELETION_LEDGER_UNAVAILABLE';
}{
 const enabled=env.ACCOUNT_DELETION_ENABLED==='true';
 const ledgerConfigured=isDeletionLedgerConfigured(env);
 if(!enabled)return {enabled,ledgerConfigured,ready:false,code:'ACCOUNT_DELETION_DISABLED'};
 if(!ledgerConfigured)return {enabled,ledgerConfigured,ready:false,code:'DELETION_LEDGER_UNAVAILABLE'};
 return {enabled,ledgerConfigured,ready:true,code:'READY'};
}

function lifecycleForD1State(state:D1DeletionState):CommittedLifecycleState{
 return state==='pending'?'data_cleanup_completed':'deletion_completed';
}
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
 const [profile,records,preferences,goals,sessions,progress,cycles,days,cycleSettings,calendar,telegram,reminders]=await Promise.all([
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
 ]);
 const data=Object.fromEntries(kinds.map(kind=>[kind,records.filter(r=>r.kind===kind).map(r=>{
  const body=JSON.parse(String(r.body)) as Record<string,unknown>;
  return {id:r.id,updated:r.updated,...Object.fromEntries(fields[kind].filter(k=>Object.hasOwn(body,k)).map(k=>[k,body[k]]))};
 })]));
 return {version:1,exportedAt:new Date().toISOString(),profile:profile[0],records:data,preferences:preferences[0]??null,
  smartGoals:{goals,sessions,progress},cycleTracker:{cycles,days,settings:cycleSettings[0]??null},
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

async function inspectDeletionContext(db:D1Database,userId:string,userPassword:string,sessionHash:string,now:number){
 const row=await db.prepare(`SELECT
  EXISTS(SELECT 1 FROM mu_users u WHERE u.id=?1 AND u.password=?2 AND u.verified=1) AS user_valid,
  EXISTS(SELECT 1 FROM mu_sessions s WHERE s.user_id=?1 AND s.hash=?3 AND s.expires>?4) AS session_valid,
  EXISTS(SELECT 1 FROM mu_gcal_connections active WHERE active.user_id=?1 AND (active.sync_lock_until>?4 OR active.refresh_lock_until>?4)) AS gcal_locked,
  EXISTS(SELECT 1 FROM mu_gcal_outbox active WHERE active.user_id=?1 AND active.status='processing' AND active.lease_until>?4) AS outbox_locked,
  EXISTS(SELECT 1 FROM mu_members m WHERE m.user_id=?1 AND m.kind='couple') AS had_couple,
  EXISTS(SELECT 1 FROM mu_gcal_connections c WHERE c.user_id=?1) AS had_gcal,
  EXISTS(SELECT 1 FROM mu_telegram t WHERE t.user_id=?1 AND t.chat_id IS NOT NULL) AS had_telegram`).bind(userId,userPassword,sessionHash,now).first<{
  user_valid:number;
  session_valid:number;
  gcal_locked:number;
  outbox_locked:number;
  had_couple:number;
  had_gcal:number;
  had_telegram:number;
 }>();
 return row;
}

async function deleteAccount(db:D1Database, user:{id:string;password:string}, sessionHash:string,receiptHash:string,now=Date.now()){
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

const RESTORE_CANDIDATE_QUERIES=[
 'SELECT id AS uid FROM mu_users',
 'SELECT DISTINCT user_id AS uid FROM mu_sessions',
 'SELECT DISTINCT user_id AS uid FROM mu_members',
 'SELECT DISTINCT owner_id AS uid FROM mu_records',
 'SELECT DISTINCT owner_id AS uid FROM mu_goals',
 'SELECT DISTINCT user_id AS uid FROM mu_goal_progress',
 'SELECT DISTINCT user_id AS uid FROM mu_period_cycles',
 'SELECT DISTINCT user_id AS uid FROM mu_cycle_days',
 'SELECT DISTINCT user_id AS uid FROM mu_cycle_settings',
 'SELECT DISTINCT user_id AS uid FROM mu_private_preferences',
 'SELECT DISTINCT user_id AS uid FROM mu_telegram',
 'SELECT DISTINCT user_id AS uid FROM mu_telegram_drafts',
 'SELECT DISTINCT user_id AS uid FROM mu_gcal_connections',
 'SELECT DISTINCT user_id AS uid FROM mu_tokens',
 'SELECT DISTINCT owner AS uid FROM mu_invites',
] as const;

export type LedgerRestoreReport={
 ledgerSequence:number;
 ledgerTombstones:number;
 unindexedValidTombstones:number;
 matchedAccounts:number;
 replayedAccounts:number;
 invalidatedSessions:number;
 remainingSessions:number;
 preservedActiveUsers:number;
 resurrectedAccounts:number;
};

// Authenticates the independent encrypted ledger, replays every matching tombstone on the restored D1
// snapshot, invalidates all restored sessions, and verifies zero resurrected accounts remain.
export async function replayLedgerDeletions(
 db:D1Database,
 store:DeletionLedgerStore,
 masterKey:string|undefined,
 options?:{forbiddenKey?:string;allowUninitialized?:boolean}
):Promise<LedgerRestoreReport>{
 const verified=await loadAndVerifyLedger(store,masterKey,options);
 const keys=await deriveLedgerKeys(masterKey,options?.forbiddenKey);
 const candidates=new Set<string>();
 for(const query of RESTORE_CANDIDATE_QUERIES){
  const rows=await db.prepare(query).all<{uid:string|null}>();
  for(const row of rows.results){
   if(typeof row.uid==='string'&&row.uid)candidates.add(row.uid);
  }
 }
 const matched:{userId:string;receiptHash:string;committedAt:number}[]=[];
 for(const userId of candidates){
  const token=await computeAccountToken(keys.idKey,userId);
  const tombstone=verified.tombstones.get(token);
  if(tombstone){
   matched.push({userId,receiptHash:tombstone.receiptHash,committedAt:tombstone.committedAt});
  }
 }
 for(const item of matched){
  await replayAccountDeletion(db,{user_id:item.userId,receipt_hash:item.receiptHash,deleted_at:item.committedAt});
 }
 // Requirement 3.6: revoke or invalidate all restored sessions during recovery.
 const sessionSweep=await db.prepare('DELETE FROM mu_sessions').run();
 const invalidatedSessions=Number(sessionSweep.meta.changes||0);

 // Post-restore verification: ensure zero deleted accounts or sessions remain.
 let resurrectedAccounts=0;
 for(const item of matched){
  const remaining=await db.prepare(`SELECT
   (SELECT count(*) FROM mu_users WHERE id=?1)+
   (SELECT count(*) FROM mu_sessions WHERE user_id=?1)+
   (SELECT count(*) FROM mu_members WHERE user_id=?1)+
   (SELECT count(*) FROM mu_records WHERE owner_id=?1)+
   (SELECT count(*) FROM mu_gcal_connections WHERE user_id=?1)+
   (SELECT count(*) FROM mu_telegram WHERE user_id=?1) AS n`).bind(item.userId).first<{n:number}>();
  if((remaining?.n||0)>0)resurrectedAccounts++;
 }
 const remainingSessionsRow=await db.prepare('SELECT count(*) AS n FROM mu_sessions').first<{n:number}>();
 const activeUsersRow=await db.prepare('SELECT count(*) AS n FROM mu_users').first<{n:number}>();
 const remainingSessions=Number(remainingSessionsRow?.n||0);
 if(resurrectedAccounts>0||remainingSessions>0){
  throw new DeletionLedgerError('LEDGER_RECORD_TAMPERED','Post-restore verification detected remaining deleted data or active sessions.');
 }
 return {
  ledgerSequence:verified.sequence,
  ledgerTombstones:verified.tombstones.size,
  unindexedValidTombstones:verified.unindexedValidTombstones,
  matchedAccounts:matched.length,
  replayedAccounts:matched.length,
  invalidatedSessions,
  remainingSessions,
  preservedActiveUsers:Number(activeUsersRow?.n||0),
  resurrectedAccounts,
 };
}

async function advanceLedgerForCompletedCleanup(env:MultiEnv,userId:string,finalD1State:'complete'|'manual_revoke'){
 const store=resolveDeletionLedgerStore(env);
 if(!store||!hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,env.GOOGLE_TOKEN_ENCRYPTION_KEY))return;
 try{
  const keys=await deriveLedgerKeys(env.DELETION_LEDGER_ENCRYPTION_KEY,env.GOOGLE_TOKEN_ENCRYPTION_KEY);
  const accountToken=await computeAccountToken(keys.idKey,userId);
  await advanceTombstoneState(store,env.DELETION_LEDGER_ENCRYPTION_KEY,accountToken,{
   lifecycleState:'deletion_completed',
   d1State:finalD1State,
   updatedAt:Date.now(),
   completedAt:Date.now(),
   externalCleanup:{googleCalendar:finalD1State==='complete'?'revoked':'manual_revoke'},
  },{forbiddenKey:env.GOOGLE_TOKEN_ENCRYPTION_KEY});
 }catch{
  recordStagingFailure('account_deletion_ledger_advance_failed');
 }
}

type CleanupJob={user_id:string;access_token_enc:string;refresh_token_enc:string;channels:string;attempts:number;deleted_at:number};
export async function runAccountDeletionCleanup(env:MultiEnv){
 const db=env.DB,now=Date.now();
 const expired=await db.prepare("UPDATE mu_account_deletions SET state='manual_revoke',access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0 WHERE state='pending' AND deleted_at<=? AND lease_until<=? RETURNING user_id").bind(now-3600000,now).all<{user_id:string}>();
 for(const row of expired.results)await advanceLedgerForCompletedCleanup(env,row.user_id,'manual_revoke');
 for(let i=0;i<2;i++){
  const lease=Date.now()+120000;
  const job=await db.prepare(`UPDATE mu_account_deletions SET lease_until=?,attempts=attempts+1 WHERE user_id=(
   SELECT user_id FROM mu_account_deletions WHERE state='pending' AND next_attempt<=? AND lease_until<=? ORDER BY next_attempt LIMIT 1
  ) RETURNING user_id,access_token_enc,refresh_token_enc,channels,attempts,deleted_at`).bind(lease,now,now).first<CleanupJob>();
  if(!job)break;
  const done=await cleanupDeletedGoogleAccount(env,job).catch(()=>false);
  if(!done)recordStagingFailure('account_cleanup_retry');
  const finished=done||job.attempts>=3||job.deleted_at<=Date.now()-3600000;
  if(finished){
   const finalState:'complete'|'manual_revoke'=done?'complete':'manual_revoke';
   await db.prepare("UPDATE mu_account_deletions SET state=?,access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0 WHERE user_id=? AND lease_until=?").bind(finalState,job.user_id,lease).run();
   await advanceLedgerForCompletedCleanup(env,job.user_id,finalState);
  }
  else await db.prepare('UPDATE mu_account_deletions SET lease_until=0,next_attempt=? WHERE user_id=? AND lease_until=?').bind(Date.now()+job.attempts*60000,job.user_id,lease).run();
 }
}

export async function accountDataRequest(req:Request,env:MultiEnv,background?:{waitUntil(work:Promise<unknown>):void}){
 const url=new URL(req.url);
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر است.'},403);
 const body=await readBody(req,2048);
 if(url.pathname==='/api/account/deletion-status'){
  if(typeof body?.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt))return reply({error:'رسید نامعتبر است.'},400);
  const result=await env.DB.prepare('SELECT state FROM mu_account_deletions WHERE receipt_hash=?').bind(await digest(body.receipt)).first<{state:D1DeletionState}>();
  return result?reply({state:result.state,lifecycleState:lifecycleForD1State(result.state)}):reply({error:'رسید پیدا نشد.'},404);
 }
 if(!['/api/account/export','/api/account/delete'].includes(url.pathname))return reply({error:'مسیر پیدا نشد.'},404);
 if(url.pathname.endsWith('/delete')){
  const readiness=checkAccountDeletionReadiness(env);
  if(!readiness.enabled){
   return reply({error:'حذف حساب در حال حاضر غیرفعال است.',code:'ACCOUNT_DELETION_DISABLED'},503);
  }
  if(!readiness.ledgerConfigured){
   recordStagingFailure('account_deletion_ledger_unavailable');
   return reply({error:'دفتر مستقل حذف حساب آماده نیست. حذف حساب انجام نشد.',code:'DELETION_LEDGER_UNAVAILABLE'},503);
  }
 }
 const cookie=req.headers.get('cookie')||'';
 const user=await currentUser(cookie,env);
 if(!user)return reply({error:'دوباره وارد حساب شو.'},401);
 if(!await rateLimit(env,'account-data:'+user.id,5,900000))return reply({error:'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کن.'},429);

 // Enforce lifecycle progression: requested -> awaiting_confirmation
 let lifecycle:DeletionLifecycleState='requested';
 assertValidLifecycleTransition(null,lifecycle);

 if(url.pathname.endsWith('/export')){
  if(typeof body?.password!=='string'||!body.password||body.password.length>128||!await passwordValid(body.password,user.password)){
   return reply({error:'رمز عبور درست نیست.'},403);
  }
  const data=await personalExport(env.DB,user.id);
  const active=await currentUser(cookie,env);
  if(active?.id!==user.id||active.password!==user.password)return reply({error:'نشست معتبر نیست.'},401);
  return reply(data,200,{'Content-Disposition':'attachment; filename="roozama-data.json"','X-Content-Type-Options':'nosniff'});
 }

 assertValidLifecycleTransition(lifecycle,'awaiting_confirmation');
 lifecycle='awaiting_confirmation';
 if(body?.confirmation!==confirmation)return reply({error:'عبارت تأیید حذف را دقیق وارد کن.'},400);
 if(typeof body?.password!=='string'||!body.password||body.password.length>128||!await passwordValid(body.password,user.password)){
  return reply({error:'رمز عبور درست نیست.'},403);
 }

 const token=cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1)||'';
 if(body?.receipt!==undefined&&(typeof body.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt)))return reply({error:'رسید نامعتبر است.'},400);
 const receipt:string=body?.receipt||randomToken(),receiptHash=await digest(receipt);
 const sessionHash=await digest(token);
 const requestedAt=Date.now();

 // Lifecycle: deletion_pending (pre-flight lock and context validation)
 assertValidLifecycleTransition(lifecycle,'deletion_pending');
 lifecycle='deletion_pending';
 const ctx=await inspectDeletionContext(env.DB,user.id,user.password,sessionHash,requestedAt);
 if(!ctx||!ctx.user_valid||!ctx.session_valid||ctx.gcal_locked||ctx.outbox_locked){
  return reply({error:'حذف شروع نشد. اگر همگام‌سازی در جریان است، کمی بعد دوباره تلاش کن.'},409);
 }

 // Lifecycle: tombstone_committed (independent encrypted ledger MUST succeed before D1 deletion proceeds)
 assertValidLifecycleTransition(lifecycle,'tombstone_committed');
 const ledgerStore=resolveDeletionLedgerStore(env);
 if(!ledgerStore){
  recordStagingFailure('account_deletion_ledger_unavailable');
  return reply({error:'دفتر مستقل حذف حساب آماده نیست. حذف حساب انجام نشد.',code:'DELETION_LEDGER_UNAVAILABLE'},503);
 }
 let committed;
 try{
  committed=await commitTombstone(
   ledgerStore,
   env.DELETION_LEDGER_ENCRYPTION_KEY,
   {
    userId:user.id,
    receiptHash,
    requestedAt,
    committedAt:Date.now(),
    d1State:ctx.had_gcal?'pending':'complete',
    externalCleanup:{
     googleCalendar:ctx.had_gcal?'pending':'not_connected',
     telegram:ctx.had_telegram?'disconnected':'not_connected',
    },
    recoveryMetadata:{
     schemaVersion:'0011',
     purgeVersion:'v1',
     hadCoupleSpace:Boolean(ctx.had_couple),
     hadGoogleCalendar:Boolean(ctx.had_gcal),
     hadTelegram:Boolean(ctx.had_telegram),
    },
   },
   {forbiddenKey:env.GOOGLE_TOKEN_ENCRYPTION_KEY}
  );
  lifecycle='tombstone_committed';
 }catch(error){
  recordStagingFailure('account_deletion_ledger_failed');
  const code=error instanceof DeletionLedgerError?error.code:'LEDGER_STORAGE_UNAVAILABLE';
  return reply({error:'ثبت حذف در دفتر مستقل انجام نشد. حساب شما تغییر نکرد.',code},503);
 }

 const canonicalReceiptHash=committed.record.receiptHash;
 const purged=await deleteAccount(env.DB,user,sessionHash,canonicalReceiptHash,committed.record.committedAt);
 if(!purged){
  return reply({error:'حذف شروع نشد. اگر همگام‌سازی در جریان است، کمی بعد دوباره تلاش کن.'},409);
 }

 const result=await env.DB.prepare('SELECT state FROM mu_account_deletions WHERE receipt_hash=?').bind(canonicalReceiptHash).first<{state:D1DeletionState}>();
 const finalD1State:D1DeletionState=result?.state||'pending';
 const nextLifecycle=lifecycleForD1State(finalD1State);
 assertValidLifecycleTransition(lifecycle,nextLifecycle);
 try{
  await advanceTombstoneState(
   ledgerStore,
   env.DELETION_LEDGER_ENCRYPTION_KEY,
   committed.record.accountToken,
   {
    lifecycleState:nextLifecycle,
    d1State:finalD1State,
    updatedAt:Date.now(),
    completedAt:nextLifecycle==='deletion_completed'?Date.now():null,
   },
   {forbiddenKey:env.GOOGLE_TOKEN_ENCRYPTION_KEY}
  );
  lifecycle=nextLifecycle;
 }catch{
  recordStagingFailure('account_deletion_ledger_advance_failed');
 }

 if(finalD1State==='pending')background?.waitUntil(runAccountDeletionCleanup(env).catch(()=>console.warn('Account cleanup will retry')));
 return reply({state:finalD1State,lifecycleState:lifecycle,receipt},finalD1State==='complete'?200:202,{'Set-Cookie':cookieCleared});
}
