import {currentUser,digest,passwordValid,randomToken,rateLimit,readBody,reply,sessionCookie,sessionToken,type MultiEnv} from './multiuser-auth';
import {cleanupDeletedGoogleAccount} from './google-calendar';
import {dedicatedDeletionEnabled} from './staging-deletion-budget';
import {recordStagingFailure} from './staging-monitoring';
import {createD1LedgerStore} from './deletion-ledger-d1';
import {
 advanceTombstoneState,
 commitTombstone,
 computeAccountToken,
 DeletionLedgerError,
 deriveLedgerKeys,
 hasValidLedgerKey,
 loadAndVerifyLedger,
 readTombstoneForUser,
 type CommittedLifecycleState,
 type D1DeletionState,
 type DeletionLedgerStore,
 type DeletionLedgerReader,
 type LedgerKeyOptions,
} from './account-deletion-ledger';

const confirmation='حذف حساب';
const cookieCleared=sessionCookie+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

export function resolveDeletionLedgerStore(env:MultiEnv):DeletionLedgerStore|null{
 if(env.DELETION_LEDGER_STORE)return env.DELETION_LEDGER_STORE;
 const records=env.DELETION_LEDGER_DB,backup=env.DELETION_CHECKPOINT_DB;
 if(records&&backup&&records!==backup&&records!==env.DB&&backup!==env.DB)return createD1LedgerStore(records,backup);
 return null;
}

function ledgerKeyOptions(env:MultiEnv):LedgerKeyOptions{
 return {forbiddenKey:env.GOOGLE_TOKEN_ENCRYPTION_KEY,dataKeys:env.DELETION_LEDGER_DATA_KEYS};
}

export function withDeletionAccessGuard(env:MultiEnv):MultiEnv{
 if(!env.DELETION_LEDGER_DB&&!env.DELETION_CHECKPOINT_DB)return env;
 const store=resolveDeletionLedgerStore(env);
 return {...env,DELETION_ACCESS_GUARD:async userId=>{
  if(!store)return true;
  try{
   return Boolean(await readTombstoneForUser(store,env.DELETION_LEDGER_ENCRYPTION_KEY,userId,{...ledgerKeyOptions(env),requireManifest:true}));
  }catch{
   recordStagingFailure('account_deletion_ledger_unavailable');
   return true;
  }
 }};
}

export async function testDeletionLedgerAccess(env:MultiEnv){
 const store=resolveDeletionLedgerStore(env);
 if(!store)return false;
 try{
  await readTombstoneForUser(store,env.DELETION_LEDGER_ENCRYPTION_KEY,'staging-ledger-readiness',{
   ...ledgerKeyOptions(env),requireManifest:true,
  });
  return true;
 }catch{
  recordStagingFailure('account_deletion_ledger_unavailable');
  return false;
 }
}

export function isDeletionLedgerConfigured(env:MultiEnv):boolean{
 return Boolean(resolveDeletionLedgerStore(env))&&hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,ledgerKeyOptions(env));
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
const kinds=['events','personal_tasks','tasks','milestones','comments','moods','preferences','onboarding','calendar_mark'];
const fields:Record<string,string[]>={
 events:['title','date','start','end','end_date','all_day','ends_at_midnight','end_time_final','notes','category','color','visibility','shared','repeat_rule','repeat_until','excluded_occurrence_dates','rrule_raw','reminder_minutes','invitation_status','transparency','external_source','google_sync'],
 personal_tasks:['title','done','remind_at','reminder_count','interval_minutes'],
 tasks:['title','due','done','remind_at','reminder_minutes'],
 milestones:['title','date','calendar','annual'],
 comments:['body','created_at'],
 moods:['mood'],
 preferences:['theme','calendar','glassEnabled','glassIntensity','glassBlur','reflectionIntensity','motionEffects','motionIntensity'],
 calendar_mark:['date','kind','fa','en'],
 onboarding:['mode','step','features','completed'],
};

async function personalExport(db:D1Database,userId:string){
 const own=(sql:string)=>db.prepare(sql).bind(userId).all<Record<string,unknown>>().then(r=>r.results);
 const safeOwn=(sql:string)=>own(sql).catch(()=>[] as Record<string,unknown>[]);
 const [profile,records,preferences,goals,sessions,progress,cycles,days,cycleSettings,calendar,telegram,reminders,feedbackReports]=await Promise.all([
  own('SELECT email,name,verified,available_start,available_end,free_until FROM mu_users WHERE id=?'),
  own("SELECT id,kind,body,updated FROM mu_records WHERE owner_id=? AND kind IN ('events','personal_tasks','tasks','milestones','comments','moods','preferences','onboarding','calendar_mark') ORDER BY kind,updated,id"),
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
  safeOwn('SELECT reference,category,title,description,reproduction_steps,diagnostics_json,status,admin_response,created_at,updated_at FROM mu_feedback_reports WHERE user_id=? ORDER BY created_at DESC'),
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
 const gate='EXISTS(SELECT 1 FROM mu_account_deletions WHERE user_id=?1 AND receipt_hash=?2 AND next_attempt>=0)';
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

// A pending receipt with next_attempt=-1 records confirmation before the ledger and purge.
const CONFIRMED_INTENT = -1;
const googleIdle = ` NOT EXISTS(SELECT 1 FROM mu_gcal_connections active
 WHERE active.user_id=u.id AND (active.sync_lock_until>?3 OR active.refresh_lock_until>?3))
 AND NOT EXISTS(SELECT 1 FROM mu_gcal_outbox active
 WHERE active.user_id=u.id AND active.status='processing' AND active.lease_until>?3)`;

type ConfirmedIntent={user_id:string;receipt_hash:string;deleted_at:number};

async function reserveDeletion(db:D1Database,user:{id:string;password:string},sessionHash:string,receiptHash:string,dedicated=false){
 const now=Date.now();
 const reserve=db.prepare(` INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state,next_attempt,channels,lease_until)
  SELECT u.id,?2,?3,'pending',?6,
   json_object('hadTelegram',EXISTS(SELECT 1 FROM mu_telegram WHERE user_id=u.id AND chat_id IS NOT NULL)),?7
  FROM mu_users u
  WHERE u.id=?1 AND u.password=?4 AND u.verified=1 AND ${googleIdle}
   AND EXISTS(SELECT 1 FROM mu_sessions WHERE user_id=u.id AND hash=?5 AND expires>?3)
  ON CONFLICT DO NOTHING`).bind(user.id,receiptHash,now,user.password,sessionHash,CONFIRMED_INTENT,dedicated?now+120000:0);
 const confirmed='EXISTS(SELECT 1 FROM mu_account_deletions WHERE user_id=?1 AND receipt_hash=?2 AND next_attempt=?3)';
 const pause=(sql:string)=>db.prepare(sql).bind(user.id,receiptHash,CONFIRMED_INTENT);
 const resultSet=await db.batch([
  reserve,
  pause(` UPDATE mu_gcal_connections SET status='disconnected',sync_enabled=0,auto_sync=0 WHERE user_id=?1 AND ${confirmed}`),
  pause(` UPDATE mu_telegram SET chat_id=NULL,link_hash=NULL,link_expires=NULL WHERE user_id=?1 AND ${confirmed}`),
  pause(` UPDATE mu_spaces SET active=0 WHERE id IN (SELECT space_id FROM mu_members WHERE user_id=?1 AND kind='couple') AND ${confirmed}`),
  pause(` DELETE FROM mu_gcal_oauth_states WHERE user_id=?1 AND ${confirmed}`),
  pause(` DELETE FROM mu_tokens WHERE user_id=?1 AND ${confirmed}`),
  pause(` DELETE FROM mu_sessions WHERE user_id=?1 AND ${confirmed}`),
 ]);
 if(!Array.isArray(resultSet)||resultSet.length!==7||
   resultSet.some(result=>result?.success!==true||!Array.isArray(result.results))||
   ![0,1].includes(resultSet[0].meta?.changes))throw Error('Deletion intent acknowledgement unavailable.');
 return resultSet[0].meta.changes===1?{user_id:user.id,receipt_hash:receiptHash,deleted_at:now}:null;
}

async function purgeConfirmedDeletion(db:D1Database,intent:ConfirmedIntent,now:number){
 const finalize=db.prepare(` UPDATE mu_account_deletions AS d SET
  state=CASE WHEN EXISTS(SELECT 1 FROM mu_gcal_connections WHERE user_id=d.user_id) THEN 'pending' ELSE 'complete' END,
  access_token_enc=COALESCE((SELECT access_token_enc FROM mu_gcal_connections WHERE user_id=d.user_id),''),
  refresh_token_enc=COALESCE((SELECT refresh_token_enc FROM mu_gcal_connections WHERE user_id=d.user_id),''),
  channels=(SELECT json_group_array(json_object('id',channel_id,'resourceId',resource_id))
   FROM mu_gcal_watch_channels WHERE user_id=d.user_id AND status='active' AND expiration>?3),
  deleted_at=?3,next_attempt=?3,
  lease_until=CASE WHEN EXISTS(SELECT 1 FROM mu_gcal_connections WHERE user_id=d.user_id) THEN 0 ELSE -1 END
  WHERE user_id=?1 AND receipt_hash=?2 AND next_attempt=${CONFIRMED_INTENT}
   AND EXISTS(SELECT 1 FROM mu_users u WHERE u.id=d.user_id AND ${googleIdle})`)
  .bind(intent.user_id,intent.receipt_hash,now);
 type PurgeReceipt={state:D1DeletionState;next_attempt:number;attempts:number};
 const statements=[finalize,...purgeStatements(db,intent.user_id,intent.receipt_hash),
  db.prepare('SELECT state,next_attempt,attempts FROM mu_account_deletions WHERE user_id=? AND receipt_hash=?')
   .bind(intent.user_id,intent.receipt_hash)];
 const results=await db.batch<PurgeReceipt>(statements);
 if(!Array.isArray(results)||results.length!==statements.length||
   results.some(result=>result?.success!==true||!Array.isArray(result.results)))throw Error('Deletion purge not verified.');
 const receipts=results[results.length-1].results;
 if(receipts.length>1)throw Error('Deletion purge not verified.');
 const row=receipts[0];
 if(receipts.length&&(!row||!['pending','complete','manual_revoke'].includes(row.state)||
   !Number.isSafeInteger(row.next_attempt)||!Number.isSafeInteger(row.attempts)))throw Error('Deletion purge not verified.');
 return row??null;
}

// For an isolated restore snapshot only. It never uses restored provider secrets.
export async function replayAccountDeletion(db:D1Database,row:{user_id:string;receipt_hash:string;deleted_at:number}){
 const first=db.prepare(`INSERT INTO mu_account_deletions(user_id,receipt_hash,deleted_at,state)
  VALUES(?,?,?,'manual_revoke') ON CONFLICT(user_id) DO UPDATE SET
  receipt_hash=excluded.receipt_hash,deleted_at=excluded.deleted_at,state='manual_revoke',
  access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0,next_attempt=0`)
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
 'SELECT DISTINCT accepted_by AS uid FROM mu_invites',
 'SELECT user_id AS uid FROM mu_account_deletions',
 'SELECT DISTINCT created_by AS uid FROM mu_goal_sessions',
 'SELECT DISTINCT user_id AS uid FROM mu_goal_notifications',
 'SELECT DISTINCT user_id AS uid FROM mu_goal_rejections',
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

// Treat restored session and provider credentials as unusable, including rows outside the replay matches.
export async function invalidateRestoredCredentials(db:D1Database){
 const [sessionSweep]=await db.batch([
  db.prepare('DELETE FROM mu_sessions'),
  db.prepare(`UPDATE mu_account_deletions SET state=CASE WHEN state='pending' THEN 'manual_revoke' ELSE state END,
   access_token_enc='',refresh_token_enc='',channels='[]',lease_until=0 WHERE next_attempt>=0`),
 ]);
 return Number(sessionSweep.meta.changes||0);
}

// Authenticates the independent encrypted ledger, replays every matching tombstone on the restored D1
// snapshot, invalidates all restored sessions, and verifies zero resurrected accounts remain.
export async function replayLedgerDeletions(
 db:D1Database,
 store:DeletionLedgerReader,
 masterKey:string|undefined,
 options:LedgerKeyOptions & {expectedManifestSha256:string}
):Promise<LedgerRestoreReport>{
 if(!/^[a-f0-9]{64}$/.test(options?.expectedManifestSha256)){
  throw new DeletionLedgerError('LEDGER_CHECKPOINT_MISMATCH','An independent manifest digest is required for restore.');
 }
 const verified=await loadAndVerifyLedger(store,masterKey,options);
 if(verified.unindexedValidTombstones){
  throw new DeletionLedgerError('LEDGER_CHECKPOINT_MISMATCH','Reconcile legacy unindexed tombstones before restoring.');
 }
 const keys=await deriveLedgerKeys(masterKey,options);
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
 const invalidatedSessions=await invalidateRestoredCredentials(db);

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

async function advanceLedgerFromD1(env:MultiEnv,userId:string,state:D1DeletionState,googleCalendar?:'revoked'|'manual_revoke'){
 const store=resolveDeletionLedgerStore(env);
 if(!store||!hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,ledgerKeyOptions(env)))return false;
 try{
  const keys=await deriveLedgerKeys(env.DELETION_LEDGER_ENCRYPTION_KEY,ledgerKeyOptions(env));
  const accountToken=await computeAccountToken(keys.idKey,userId);
  await advanceTombstoneState(store,env.DELETION_LEDGER_ENCRYPTION_KEY,accountToken,{
   lifecycleState:lifecycleForD1State(state),d1State:state,updatedAt:Date.now(),
   externalCleanup:googleCalendar?{googleCalendar}:undefined,
  },ledgerKeyOptions(env));
  return true;
 }catch{
  recordStagingFailure('account_deletion_ledger_advance_failed');
  return false;
 }
}

async function completeConfirmedDeletion(env:MultiEnv,store:DeletionLedgerStore,intent:ConfirmedIntent){
 const ctx=await env.DB.prepare(` SELECT
  EXISTS(SELECT 1 FROM mu_members WHERE user_id=?1 AND kind='couple') AS had_couple,
  EXISTS(SELECT 1 FROM mu_gcal_connections WHERE user_id=?1) AS had_gcal,
  COALESCE((SELECT json_extract(channels,'$.hadTelegram') FROM mu_account_deletions WHERE user_id=?1),0) AS had_telegram`)
  .bind(intent.user_id).first<{had_couple:number;had_gcal:number;had_telegram:number}>();
 if(!ctx)throw new Error('Deletion context unavailable.');
 const {record}=await commitTombstone(store,env.DELETION_LEDGER_ENCRYPTION_KEY,{
  userId:intent.user_id,receiptHash:intent.receipt_hash,
  requestedAt:intent.deleted_at,committedAt:Date.now(),d1State:'pending',
  externalCleanup:{googleCalendar:ctx.had_gcal?'pending':'not_connected',telegram:ctx.had_telegram?'disconnected':'not_connected'},
  recoveryMetadata:{
   schemaVersion:'0011',purgeVersion:'v1',
   hadCoupleSpace:Boolean(ctx.had_couple),hadGoogleCalendar:Boolean(ctx.had_gcal),hadTelegram:Boolean(ctx.had_telegram),
  },
 },ledgerKeyOptions(env));
 if(record.receiptHash!==intent.receipt_hash){
  throw new DeletionLedgerError('LEDGER_RECORD_TAMPERED','Confirmed receipt differs from the committed deletion receipt.');
 }
 const row=await purgeConfirmedDeletion(env.DB,intent,Date.now());
 if(!row||row.next_attempt===CONFIRMED_INTENT)return null;
 const advanced=row.state==='pending'
  ? await advanceLedgerFromD1(env,intent.user_id,row.state)
  : await reconcileTerminalDeletion(env,{user_id:intent.user_id,state:row.state,attempts:row.attempts});
 return {state:advanced?row.state:'pending',lifecycleState:advanced?lifecycleForD1State(row.state):'tombstone_committed'};
}

async function resumeConfirmedDeletions(env:MultiEnv){
 const store=resolveDeletionLedgerStore(env);
 if(!store||!hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,ledgerKeyOptions(env)))return;
 const intents=await env.DB.prepare(` SELECT user_id,receipt_hash,deleted_at FROM mu_account_deletions
  WHERE next_attempt=${CONFIRMED_INTENT} ORDER BY lease_until,user_id LIMIT 10`).all<ConfirmedIntent>();
 for(const intent of intents.results){
  try{
   await completeConfirmedDeletion(env,store,intent);
  }catch{
   recordStagingFailure('account_deletion_ledger_failed');
  }
  await env.DB.prepare('UPDATE mu_account_deletions SET lease_until=? WHERE user_id=? AND next_attempt=?')
   .bind(Date.now(),intent.user_id,CONFIRMED_INTENT).run();
 }
}

type TerminalDeletion={user_id:string;state:'complete'|'manual_revoke';attempts:number};
async function reconcileTerminalDeletion(env:MultiEnv,row:TerminalDeletion,lease=-1){
 const google=row.state==='manual_revoke'?'manual_revoke':row.attempts>0?'revoked':undefined;
 if(!await advanceLedgerFromD1(env,row.user_id,row.state,google)){
  await env.DB.prepare('UPDATE mu_account_deletions SET next_attempt=?,lease_until=-1 WHERE user_id=? AND lease_until=? AND state=?')
   .bind(Date.now()+(lease===-1?0:60000),row.user_id,lease,row.state).run();
  return false;
 }
 const finalized=await env.DB.prepare('UPDATE mu_account_deletions SET lease_until=0 WHERE user_id=? AND lease_until=? AND state=?')
  .bind(row.user_id,lease,row.state).run();
 return finalized.meta.changes===1;
}

type CleanupJob={user_id:string;access_token_enc:string;refresh_token_enc:string;channels:string;attempts:number;deleted_at:number};
function expireProviderCleanup(db:D1Database,now:number) {
 return db.prepare("UPDATE mu_account_deletions SET state='manual_revoke',access_token_enc='',refresh_token_enc='',channels='[]',lease_until=-1 WHERE state='pending' AND next_attempt>=0 AND deleted_at<=? AND lease_until<=?")
  .bind(now-3600000,now).run();
}

async function runProviderCleanupUnit(env:MultiEnv,now:number,bounded=false){
 const db=env.DB;
 const lease=Date.now()+120000;
 const job=await db.prepare(`UPDATE mu_account_deletions SET lease_until=?,attempts=attempts+1 WHERE user_id=(
  SELECT user_id FROM mu_account_deletions WHERE state='pending' AND next_attempt>=0 AND next_attempt<=? AND lease_until<=? ORDER BY next_attempt,user_id LIMIT 1
 ) RETURNING user_id,access_token_enc,refresh_token_enc,channels,attempts,deleted_at`).bind(lease,now,now).first<CleanupJob>();
 if(!job)return false;
 let done=false;
 try {
  const channels=bounded?JSON.parse(job.channels) as unknown[]:[];
  // Stop a bounded chunk without revoking the credential still needed for
  // remaining watches. A successful chunk is progress, not a failed attempt.
  if(bounded&&Array.isArray(channels)&&channels.length>6) {
   const stopped=await cleanupDeletedGoogleAccount(env,{...job,channels:JSON.stringify(channels.slice(0,6))},true);
   if(stopped){
    await db.prepare('UPDATE mu_account_deletions SET channels=?,attempts=attempts-1,lease_until=0,next_attempt=? WHERE user_id=? AND lease_until=? AND state=?')
     .bind(JSON.stringify(channels.slice(6)),Date.now(),job.user_id,lease,'pending').run();
    return true;
   }
  } else {
   // Missing escrowed tokens do not prove Google revoked a connection.
   done=(!bounded||Boolean(job.access_token_enc||job.refresh_token_enc))&&await cleanupDeletedGoogleAccount(env,job);
  }
 } catch { /* A missing or ambiguous provider acknowledgement is not success. */ }
 if(!done)recordStagingFailure('account_cleanup_retry');
 const finished=done||job.attempts>=3||job.deleted_at<=Date.now()-3600000;
 if(finished) {
  const state:'complete'|'manual_revoke'=done?'complete':'manual_revoke';
  const result=await db.prepare("UPDATE mu_account_deletions SET state=?,access_token_enc='',refresh_token_enc='',channels='[]',lease_until=-1 WHERE user_id=? AND lease_until=?").bind(state,job.user_id,lease).run();
  // Dedicated dispatch uses a separate fair terminal tick. No provider retry
  // will occur once the durable job has become terminal.
  if(result.meta.changes&&!bounded)await reconcileTerminalDeletion(env,{...job,state});
 } else await db.prepare('UPDATE mu_account_deletions SET lease_until=0,next_attempt=? WHERE user_id=? AND lease_until=?')
   .bind(Date.now()+job.attempts*60000,job.user_id,lease).run();
 return true;
}

export async function runAccountDeletionCleanup(env:MultiEnv){
 await resumeConfirmedDeletions(env);
 const db=env.DB,now=Date.now();
 await expireProviderCleanup(db,now);
 const terminal=await db.prepare("SELECT user_id,state,attempts FROM mu_account_deletions WHERE state IN ('complete','manual_revoke') AND lease_until=-1 ORDER BY next_attempt,user_id LIMIT 10").all<TerminalDeletion>();
 for(const row of terminal.results)await reconcileTerminalDeletion(env,row);
 for(let i=0;i<2;i++)if(!await runProviderCleanupUnit(env,now))break;
}

const cronHeartbeatKeys=['rooz-dedicated-deletion-confirmed-v1','rooz-dedicated-deletion-terminal-v1','rooz-dedicated-deletion-provider-v1'] as const;
export async function deletionCronRecentlyProved(db:D1Database){
 const ready=await db.prepare('SELECT COUNT(*) AS healthy FROM mu_limits WHERE key IN (?,?,?) AND expires>?')
  .bind(...cronHeartbeatKeys,Date.now()).first<{healthy:number}>();
 return ready?.healthy===cronHeartbeatKeys.length;
}

export async function runDedicatedAccountDeletionUnit(env:MultiEnv,scheduledTime:number){
 if(!dedicatedDeletionEnabled(env)||env.MAINTENANCE_MODE==='true')return;
 const store=resolveDeletionLedgerStore(env);
 if(!store||!hasValidLedgerKey(env.DELETION_LEDGER_ENCRYPTION_KEY,ledgerKeyOptions(env)))return;
 const db=env.DB,now=Date.now(),lease=now+120000;
 // Keep the existing whole-overdue-queue credential scrub; only one external
 // job, one confirmed intent, or one terminal witness action follows.
 await expireProviderCleanup(db,now);
 const slot=Math.floor(scheduledTime/120000)%3;
 if(slot===0) {
  const intent=await db.prepare(`UPDATE mu_account_deletions SET lease_until=? WHERE user_id=(
   SELECT user_id FROM mu_account_deletions WHERE next_attempt=${CONFIRMED_INTENT} AND lease_until<=?
   ORDER BY lease_until,user_id LIMIT 1
  ) RETURNING user_id,receipt_hash,deleted_at`).bind(lease,now).first<ConfirmedIntent>();
  if(intent) {
   const result=await completeConfirmedDeletion(env,store,intent);
   await db.prepare('UPDATE mu_account_deletions SET lease_until=? WHERE user_id=? AND next_attempt=? AND lease_until=?')
    .bind(Date.now()+60000,intent.user_id,CONFIRMED_INTENT,lease).run();
   if(!result||result.lifecycleState==='tombstone_committed')return;
  }
 } else if(slot===1) {
  const terminal=await db.prepare(`UPDATE mu_account_deletions SET lease_until=? WHERE user_id=(
   SELECT user_id FROM mu_account_deletions WHERE state IN ('complete','manual_revoke') AND
   (lease_until=-1 OR (lease_until>0 AND lease_until<=?)) AND next_attempt<=? ORDER BY next_attempt,user_id LIMIT 1
  ) RETURNING user_id,state,attempts`).bind(lease,now,now).first<TerminalDeletion>();
  if(terminal&&!await reconcileTerminalDeletion(env,terminal,lease))return;
 } else {
  await runProviderCleanupUnit(env,now,true);
 }
 await db.prepare('INSERT INTO mu_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,expires=MAX(expires,excluded.expires)')
  .bind(cronHeartbeatKeys[slot],Date.now()+8*60000).run();
}

function validCurrentPassword(candidate:unknown,password:string){
 return typeof candidate==='string'&&candidate.length>0&&candidate.length<=128&&passwordValid(candidate,password);
}

async function confirmAccountDeletion(
 env:MultiEnv,user:{id:string;password:string},cookie:string,body:Awaited<ReturnType<typeof readBody>>,
 background?:{waitUntil(work:Promise<unknown>):void}
){
 if(body?.confirmation!==confirmation)return reply({error:'عبارت تأیید حذف را دقیق وارد کن.'},400);
 if(!await validCurrentPassword(body?.password,user.password)){
  return reply({error:'رمز عبور درست نیست.'},403);
 }

 const token=sessionToken(cookie)??'';
 if(body?.receipt!==undefined&&(typeof body.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt)))return reply({error:'رسید نامعتبر است.'},400);
 const receipt:string=body?.receipt||randomToken(),receiptHash=await digest(receipt);
 const sessionHash=await digest(token);
 const ledgerStore=resolveDeletionLedgerStore(env);
 if(!ledgerStore)return reply({error:'دفتر مستقل حذف حساب آماده نیست.',code:'DELETION_LEDGER_UNAVAILABLE'},503);
 try{
  const existing=await readTombstoneForUser(ledgerStore,env.DELETION_LEDGER_ENCRYPTION_KEY,user.id,ledgerKeyOptions(env));
  if(existing&&existing.receiptHash!==receiptHash)return reply({error:'رسید نامعتبر است.'},409);
 }catch(error){
  recordStagingFailure('account_deletion_ledger_failed');
  const code=error instanceof DeletionLedgerError?error.code:'LEDGER_STORAGE_UNAVAILABLE';
  return reply({error:'دفتر مستقل حذف حساب آماده نیست.',code},503);
 }
 let intent;
 try {
  intent=await reserveDeletion(env.DB,user,sessionHash,receiptHash,dedicatedDeletionEnabled(env));
 } catch {
  // A committed reservation may lose its response. Never purge from that
  // ambiguous invocation; only acknowledge an independently observed receipt.
  recordStagingFailure('account_deletion_ledger_failed');
  try {
   const observed=await env.DB.prepare('SELECT 1 AS confirmed FROM mu_account_deletions WHERE user_id=? AND receipt_hash=?')
    .bind(user.id,receiptHash).first<{confirmed:number}>();
   if(observed?.confirmed===1)return reply({receipt,state:'pending',lifecycleState:'deletion_pending'},202,{'Set-Cookie':cookieCleared});
  } catch { /* No trustworthy positive acknowledgement is available. */ }
  return reply({code:'DELETION_INTENT_UNCONFIRMED',state:'unconfirmed',receipt,error:'ثبت حذف قطعی نیست. قبل از تلاش دوباره، وضعیت همین رسید را بررسی کن.'},503);
 }
 if(!intent)return reply({error:'حذف شروع نشد. اگر همگام‌سازی در جریان است، کمی بعد دوباره تلاش کن.'},409);
 let result;
 try{
  result=await completeConfirmedDeletion(env,ledgerStore,intent);
 }catch{
  recordStagingFailure('account_deletion_ledger_failed');
 }
 if(!dedicatedDeletionEnabled(env)&&(!result||result.state==='pending'))
  background?.waitUntil(runAccountDeletionCleanup(env).catch(()=>recordStagingFailure('account_cleanup_retry')));
 return reply({receipt,...(result??{state:'pending',lifecycleState:'deletion_pending'})},
  result?.state==='complete'?200:202,{'Set-Cookie':cookieCleared});
}

export async function accountDataRequest(req:Request,env:MultiEnv,background?:{waitUntil(work:Promise<unknown>):void}){
 const url=new URL(req.url);
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر است.'},403);
 const body=await readBody(req,2048);
 if(url.pathname==='/api/account/deletion-status'){
  if(typeof body?.receipt!=='string'||!/^[a-f0-9]{64}$/.test(body.receipt))return reply({error:'رسید نامعتبر است.'},400);
  const result=await env.DB.prepare('SELECT state,next_attempt,lease_until FROM mu_account_deletions WHERE receipt_hash=?')
   .bind(await digest(body.receipt)).first<{state:D1DeletionState;next_attempt:number;lease_until:number}>();
  if(result?.next_attempt===CONFIRMED_INTENT)return reply({state:'pending',lifecycleState:'deletion_pending'});
  if(result&&result.state!=='pending'&&result.lease_until!==0)return reply({state:'pending',lifecycleState:'tombstone_committed'});
  return result?reply({state:result.state,lifecycleState:lifecycleForD1State(result.state)}):reply({error:'رسید پیدا نشد.'},404);
 }
 if(!['/api/account/export','/api/account/delete'].includes(url.pathname))return reply({error:'مسیر پیدا نشد.'},404);
 if(url.pathname.endsWith('/delete')){
  const readiness=checkAccountDeletionReadiness(env);
  if(!readiness.enabled){
   return reply({error:'حذف حساب در حال حاضر غیرفعال است.',code:'ACCOUNT_DELETION_DISABLED'},503);
  }
  if(dedicatedDeletionEnabled(env)&&!await deletionCronRecentlyProved(env.DB)) {
   return reply({code:'DELETION_CRON_UNVERIFIED',error:'سامانهٔ تکمیل حذف فعلاً آماده نیست. حذف حساب شروع نشد.'},503);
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
 if(url.pathname.endsWith('/delete'))return confirmAccountDeletion(env,user,cookie,body,background);
 if(!await validCurrentPassword(body?.password,user.password))return reply({error:'رمز عبور درست نیست.'},403);
 const data=await personalExport(env.DB,user.id);
 const active=await currentUser(cookie,env);
 if(active?.id!==user.id||active.password!==user.password)return reply({error:'نشست معتبر نیست.'},401);
 return reply(data,200,{'Content-Disposition':'attachment; filename="roozama-data.json"','X-Content-Type-Options':'nosniff'});
}
