import {googleOmitted} from './staging-integration-mode';
import {hasCycleProcessing} from './cycle-processing';
import {campaignsEnabled} from './campaigns';
import {noticePreferences} from './notifications';
import {parseEventReminders} from './event-reminders';
/* eslint-disable @typescript-eslint/no-explicit-any */
import {currentUser,readBody,digest,randomToken,reply,rateLimit,appOrigin,type MultiEnv} from './multiuser-auth';
import {expandEvents} from './features';
import {establishedFeatures} from './onboarding';
import {goalCalendarPageSize,validGoalCalendarCursor,compareGoalCalendarCursor,type GoalCalendarCursor} from './calendar';


const validDate=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const validTime=(v:unknown)=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
async function queueGoogleEventSync(db:D1Database,userId:string,eventId:string,op:'upsert'|'delete',eventBody:any,rev:number){
 try{
  const conn=await db.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(userId).first<any>();
  if(!conn||conn.status==='disconnected')return;
  const now=Date.now();
  const map=await db.prepare("SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=?").bind(conn.id,eventId).first<any>();
  if(conn.sync_mode==='import_only'||!conn.sync_enabled){
   if(op==='delete'&&map&&map.source_provider==='google')await db.prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted',deletion_state='deleted_local',updated_at=? WHERE id=?").bind(now,map.id).run();
   return;
  }
  if(op==='upsert'){
   if(map?.source_provider==='google'){if(conn.sync_mode!=='two_way'||eventBody?.read_only_remote)return}
   else if(conn.sync_mode==='export_only'||eventBody?.shared?eventBody?.google_sync!==true:eventBody?.google_sync===false)return;
  }else{
   if(!map||map.deletion_state!=='active'||conn.sync_mode==='export_only'&&map.source_provider!=='roozama')return;
   if(eventBody?.read_only_remote){await db.prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted',deletion_state='deleted_local',updated_at=? WHERE id=?").bind(now,map.id).run();return}
  }
  const targetCal=map?.google_calendar_id||conn.export_calendar_id;
  if(!targetCal)return;
  await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled',updated_at=? WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=? AND status='pending'").bind(now,conn.id,eventId).run();
  await db.prepare("INSERT INTO mu_gcal_outbox(id,user_id,connection_id,rooz_record_kind,rooz_event_id,operation,target_calendar_id,payload,idempotency_key,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,'events',?,?,?,?,?,'pending',0,?,?,?)").bind(crypto.randomUUID(),userId,conn.id,eventId,op,targetCal,JSON.stringify(eventBody||{}),`${op}:events:${eventId}:rev:${rev}:${now}`,now,now,now).run();
 }catch{}
}
export async function coupleFor(env:MultiEnv,id:string){
 return env.DB.prepare("SELECT m.space_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=? AND m.kind='couple' AND s.active=1").bind(id).first<{space_id:string}>();
}
// UUIDv8 keeps the existing 36-character Telegram callback format.
export async function requestRecordId(owner:string,kind:string,key:string){
 const hash=await digest(JSON.stringify([owner,kind,key]));
 return [hash.slice(0,8),hash.slice(8,12),'8'+hash.slice(13,16),'a'+hash.slice(17,20),hash.slice(20,32)].join('-');
}

// Retain only an opaque receipt in the private space. A delayed retry after
// deletion must not recreate the object. Account erasure removes these rows.
export function createReceipt(db:D1Database,id:string,solo:string,owner:string,now:number){
 return db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'create_receipt','{}',? WHERE changes()=1").bind('created:'+id,solo,owner,now);
}

type GoalCalendarRow=Record<string,unknown>&{id:string;goal_id:string;date:string;start:string;end:string;owner_id:string};
const goalCursorOf=(s:GoalCalendarRow):GoalCalendarCursor=>[s.date,s.start,s.end,s.owner_id];
async function readGoalCalendarPage(db:D1Database,user:string,solo:string,couple:string|null,cursor:GoalCalendarCursor|null,busyAlias:(kind:string,id:unknown)=>Promise<string>){
 let rows:GoalCalendarRow[];
 try{
  rows=(await db.prepare(`SELECT s.id,s.goal_id,s.date,s.start,s.end,s.status,s.source,s.revision,g.title,g.icon,g.color,g.owner_id,g.space_id
   FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id
   WHERE s.status='scheduled' AND ((g.owner_id=? AND g.space_id=?) OR EXISTS(
     SELECT 1 FROM mu_members viewer JOIN mu_spaces pair ON pair.id=viewer.space_id AND pair.active=1
     WHERE viewer.user_id=? AND viewer.space_id=? AND viewer.kind='couple'
     AND (g.space_id=pair.id OR EXISTS(SELECT 1 FROM mu_members partner JOIN mu_members own_space
       ON own_space.user_id=partner.user_id AND own_space.kind='solo'
       WHERE partner.space_id=pair.id AND partner.user_id=g.owner_id AND own_space.space_id=g.space_id))
   )) ${cursor?'AND (s.date,s.start,s.end,g.owner_id)>(?,?,?,?)':''}
   ORDER BY s.date,s.start,s.end,g.owner_id,s.id LIMIT ${goalCalendarPageSize+1}`).bind(user,solo,user,couple||'',...(cursor||[])).all<GoalCalendarRow>()).results;
 }catch(error){
  // A pre-goals schema has no history to return. Other query failures and
  // any continuation error must never look like a complete, empty page.
  if(!cursor&&/no such table:\s*mu_goal_sessions\b/i.test(String(error))){
   const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('mu_goals','mu_goal_sessions') LIMIT 1").first();
   if(!exists)return {goal_sessions:[],nextGoalCursor:null};
  }
  throw error;
 }
 let nextGoalCursor:GoalCalendarCursor|null=null;
 if(rows.length>goalCalendarPageSize){
  // Do not split equal public tuples: the private raw session ID is not a
  // cursor. Ties fit comfortably under the cap for real schedules; a
  // pathological oversized tie must fail, never disappear silently.
  const boundary=goalCursorOf(rows[goalCalendarPageSize]);
  let end=goalCalendarPageSize;
  while(end>0&&compareGoalCalendarCursor(goalCursorOf(rows[end-1]),boundary)===0)end--;
  if(end===0)throw new Error('Goal calendar page exceeds safe tie bound');
  rows=rows.slice(0,end);
  nextGoalCursor=goalCursorOf(rows[end-1]);
  if(!validGoalCalendarCursor(nextGoalCursor))throw new Error('Invalid goal calendar cursor');
 }
 const goal_sessions=await Promise.all(rows.map(async(s)=>{
  const shared=!!couple&&s.space_id===couple,own=s.owner_id===user;
  if(!own&&!shared)return {id:await busyAlias('goal_session',s.id),title:'زمان مشغول',date:s.date,start:s.start,end:s.end,color:'#ACC8B0',owner_id:s.owner_id,shared:0,visibility:'busy',status:s.status};
  return {id:s.id,goal_id:s.goal_id,title:`${String(s.icon)} ${String(s.title)}`,date:s.date,start:s.start,end:s.end,color:s.color||'#ACC8B0',owner_id:s.owner_id,shared:shared?1:0,visibility:'details',source:s.source,revision:s.revision,status:s.status};
 }));
 return {goal_sessions,nextGoalCursor};
}

export async function dataRequest(req:Request,env:MultiEnv){
 const user=await currentUser(req.headers.get('cookie')||'',env);if(!user)return reply({error:'وارد حساب شو.'},401);
 const db=env.DB,url=new URL(req.url),previewRoute=url.pathname==='/api/partner/invite-preview',couple=await coupleFor(env,user.id);
 if(previewRoute&&req.method!=='POST')return reply({error:'درخواست نامعتبر'},405);
 const solo=await db.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(user.id).first<{space_id:string}>();
 if(!solo)return reply({error:'فضای شخصی پیدا نشد.'},503);
 const spaces=[solo.space_id,...(couple?[couple.space_id]:[])],placeholders=spaces.map(()=>'?').join(',');
 if(req.method==='GET'){
  const busyAlias=async(kind:string,id:unknown)=>'busy:'+await digest(JSON.stringify([kind,couple?.space_id,user.id,id]));
  const goalQuery=url.searchParams.getAll('goalAfter'),recordContinuation=url.searchParams.has('before')||url.searchParams.has('beforeId');
  let goalCursor:GoalCalendarCursor|null=null;
  if(goalQuery.length){
   if(goalQuery.length!==1||recordContinuation||goalQuery[0].length>256)return reply({error:'صفحه نامعتبر'},400);
   try{const parsed:unknown=JSON.parse(goalQuery[0]);if(!validGoalCalendarCursor(parsed))return reply({error:'صفحه نامعتبر'},400);goalCursor=parsed}
   catch{return reply({error:'صفحه نامعتبر'},400)}
  }
  if(goalCursor){
   const expected=req.headers.get('X-Rooz-Account'),expectedSpace=req.headers.get('X-Rooz-Space');
   if(expected===null||expectedSpace===null)return reply({error:'صفحه نامعتبر'},400);
   if(expected!==user.id)return reply({error:'وارد حساب شو.'},401);
   if(expectedSpace!==(couple?.space_id||''))return reply({me:user.id,couple:couple?.space_id||null,goal_sessions:[],nextGoalCursor:null});
  }
  let goalPage:Awaited<ReturnType<typeof readGoalCalendarPage>>={goal_sessions:[],nextGoalCursor:null};
  if(!recordContinuation){
   try{goalPage=await readGoalCalendarPage(db,user.id,solo.space_id,couple?.space_id||null,goalCursor,busyAlias)}
   catch{return reply({error:'سینک جلسات هدف انجام نشد.'},503)}
  }
  if(goalCursor){
   // Membership can change while the SQL page is being read. Return only
   // the new scope so the caller discards all old pages and starts cleanly.
   const latest=await coupleFor(env,user.id);
   if((latest?.space_id||null)!==(couple?.space_id||null))return reply({me:user.id,couple:latest?.space_id||null,goal_sessions:[],nextGoalCursor:null});
   return reply({me:user.id,couple:couple?.space_id||null,...goalPage});
  }
  const members=couple?(await db.prepare('SELECT u.id,u.name,u.available_start,u.available_end,u.free_until FROM mu_users u JOIN mu_members m ON m.user_id=u.id WHERE m.space_id=?').bind(couple.space_id).all<any>()).results:[user];
  const safeMembers=members.map((m:any)=>({id:m.id,name:m.name,slot:m.id===user.id?1:2,available_start:m.available_start,available_end:m.available_end,free_until:m.free_until}));
  const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER),beforeId=url.searchParams.get('beforeId')||'';
  if(!Number.isSafeInteger(before)||before<0)return reply({error:'صفحه نامعتبر'},400);
  // A solo calendar only reads its own space. Keep the membership check inside SQL.
  const recordScope=couple?`((r.space_id IN (${placeholders}) AND EXISTS(SELECT 1 FROM mu_members current WHERE current.user_id=? AND current.space_id=r.space_id)) OR (r.kind='events' AND r.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=? AND EXISTS(SELECT 1 FROM mu_members viewer WHERE viewer.space_id=mu_members.space_id AND viewer.user_id=?)) AND r.space_id IN (SELECT space_id FROM mu_members WHERE kind='solo')))`:`r.space_id=? AND EXISTS(SELECT 1 FROM mu_members current WHERE current.user_id=? AND current.space_id=r.space_id)`;
  const recordScopeParams=couple?[...spaces,user.id,couple.space_id,user.id]:[solo.space_id,user.id];
  const records=(await db.prepare(`SELECT r.* FROM mu_records r WHERE ${recordScope} AND (r.kind<>'comments' OR EXISTS(SELECT 1 FROM mu_records e WHERE e.id=json_extract(r.body,'$.event_id') AND e.kind='events' AND e.space_id=r.space_id AND (e.owner_id=? OR json_extract(e.body,'$.visibility')='details'))) AND r.kind NOT IN ('cycle_consent','cycle_processing','create_receipt','offline_key','calendar_mark') AND (r.updated<? OR (r.updated=? AND r.id>?)) ORDER BY r.updated DESC,r.id LIMIT 501`).bind(...recordScopeParams,user.id,before,before,beforeId).all<any>()).results;
  const cycleProfile=await db.prepare('SELECT gender,period_tracker FROM mu_private_preferences WHERE user_id=?').bind(user.id).first<{gender:string;period_tracker:number}>();
  const cycleOptIn=await hasCycleProcessing(env,user.id);
  const guide=await db.prepare("SELECT body FROM mu_records WHERE id=? AND owner_id=? AND kind='onboarding'").bind('onboarding:'+user.id,user.id).first<{body:string}>();
  const guideState=guide?JSON.parse(guide.body):null;
  const page=records.slice(0,500),data:any={me:user.id,notificationsEnabled:env.NOTIFICATIONS_ENABLED==='true',campaignsEnabled:campaignsEnabled(env),...(env.NOTIFICATIONS_ENABLED==='true'?{defaultReminderMinutes:(await noticePreferences(db,user.id)).defaultMinutes}:{}),cycleEligible:cycleOptIn,cycleGender:cycleProfile?.gender||'',features:(guideState?.features||establishedFeatures).filter((id:string)=>id!=='cycle'||cycleOptIn),usageMode:guideState?.mode||'solo',showGettingStarted:!!guideState?.completed,members:safeMembers,events:[],...goalPage,tasks:[],personal_tasks:[],milestones:[],comments:[],moods:[],preferences:[],couple:couple?.space_id||null,syncedAt:new Date().toISOString(),nextCursor:records.length>500?{updated:page.at(-1)?.updated,id:page.at(-1)?.id}:null};
  for(const record of page){
   let value={...JSON.parse(record.body),id:record.id,owner_id:record.owner_id,revision:record.revision};
   if(record.kind==='events'&&record.owner_id===user.id)value.offline_personal=record.space_id===solo.space_id;
   if(record.kind==='events'&&record.owner_id!==user.id){
    if(value.transparency==='transparent')continue;
    if(value.visibility==='busy'){
     value={id:await busyAlias('event',record.id),owner_id:record.owner_id,title:'زمان مشغول',date:value.date,...(value.end_date?{end_date:value.end_date}:{}),...(value.all_day?{all_day:true}:{}),...(value.end_time_final?{end_time_final:value.end_time_final}:{}),start:value.start,end:value.end,
      repeat_rule:value.repeat_rule||'none',repeat_until:value.repeat_until||'',...(value.rrule_raw?{rrule_raw:value.rrule_raw}:{}),...(value.excluded_occurrence_dates?{excluded_occurrence_dates:value.excluded_occurrence_dates}:{}),visibility:'busy',shared:0,
      category:'personal',color:'#ACC8B0',notes:'',invitation_status:'none',revision:0};
    }else if(value.external_source==='google'){
     delete value.external_source;delete value.calendar_name;delete value.google_start_iso;delete value.google_end_iso;delete value.source_timezone;delete value.read_only_remote;delete value.has_conflict;delete value.google_sync;delete value.recurring_event_id;
    }
   }
   if(Array.isArray(data[record.kind]))data[record.kind].push(value);
  }
  if(env.APP_ENV==='staging'&&env.ROOZ_RELEASE_SHA)data.offlineRevision=env.ROOZ_RELEASE_SHA;
  return reply(data);
 }
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر'},403);
 if(!await rateLimit(env,'data:'+user.id,120,60000))return reply({error:'کمی صبر کن.'},429);
 const b=await readBody(req),now=Date.now();
 if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'درخواست نامعتبر'},400);
 if((b.account!==undefined&&b.account!==user.id)||(b.space!==undefined&&b.space!==(couple?.space_id??null)))return reply({error:'حساب یا اتصال تغییر کرده است. صفحه را تازه کن.'},409);
 if(previewRoute!==(b.action==='invite_preview'))return reply({error:'درخواست نامعتبر'},400);
 if(b.action==='invite'){
  if(couple)return reply({error:'ابتدا اتصال فعلی را قطع کن.'},409);
  const token=randomToken();
  await db.prepare('INSERT INTO mu_invites(hash,owner,expires,space_id) VALUES(?,?,?,?)').bind(await digest(token),user.id,now+86400000,crypto.randomUUID()).run();
  return reply({ok:true,url:appOrigin(env)+'/account?mode=invite#'+token});
 }
 if(b.action==='invite_preview'){
  // Same caller, origin, rate limit and link validity as acceptance, without changing either account.
  if(typeof b.token!=='string'||!/^[a-f0-9]{64}$/.test(b.token))return reply({error:'دعوت نامعتبر است. لینک اصلی را دوباره باز کن.'},400);
  if(couple)return reply({error:'این حساب از قبل به پارتنر متصل است.'},409);
  const invite=await db.prepare(`SELECT u.name FROM mu_invites i JOIN mu_users u ON u.id=i.owner
   WHERE i.hash=? AND i.expires>? AND i.accepted_by IS NULL AND i.owner<>?
   AND NOT EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id
    WHERE m.user_id=i.owner AND m.kind='couple' AND s.active=1)`).bind(await digest(b.token),now,user.id).first<{name:string}>();
  if(!invite)return reply({error:'این دعوت دیگر معتبر نیست. از فرستنده لینک تازه بگیر.'},409);
  return reply({inviterName:invite.name,account:user.id});
 }
 if(b.action==='accept'){
  if(typeof b.token!=='string'||!/^[a-f0-9]{64}$/.test(b.token))return reply({error:'دعوت نامعتبر'},400);
  const hash=await digest(b.token);
  const invite=await db.prepare('SELECT * FROM mu_invites WHERE hash=? AND expires>? AND accepted_by IS NULL AND owner<>?').bind(hash,now,user.id).first<any>();
  if(!invite||couple)return reply({error:'دعوت منقضی، استفاده‌شده یا حساب متصل است.'},409);
  try{
   // Each conditional statement uses the same claim. Unique memberships make simultaneous invitations roll back.
   const result=await db.batch([
    db.prepare("INSERT INTO mu_spaces(id,kind) SELECT space_id,'couple' FROM mu_invites WHERE hash=? AND expires>? AND accepted_by IS NULL AND owner<>?").bind(hash,now,user.id),
    db.prepare("INSERT INTO mu_members(user_id,space_id,kind) SELECT owner,space_id,'couple' FROM mu_invites WHERE hash=? AND accepted_by IS NULL AND EXISTS(SELECT 1 FROM mu_spaces WHERE id=mu_invites.space_id)").bind(hash),
    db.prepare("INSERT INTO mu_members(user_id,space_id,kind) SELECT ?,space_id,'couple' FROM mu_invites WHERE hash=? AND accepted_by IS NULL AND EXISTS(SELECT 1 FROM mu_members WHERE space_id=mu_invites.space_id AND user_id=mu_invites.owner)").bind(user.id,hash),
    db.prepare('UPDATE mu_invites SET accepted_by=? WHERE hash=? AND accepted_by IS NULL AND EXISTS(SELECT 1 FROM mu_members WHERE space_id=mu_invites.space_id AND user_id=?)').bind(user.id,hash,user.id)
   ]);
   return result[3].meta.changes?reply({ok:true}):reply({error:'دعوت دیگر معتبر نیست.'},409);
  }catch{return reply({error:'یکی از حساب‌ها قبلاً متصل شده است.'},409)}
 }
 if(b.action==='disconnect'){
  if(!couple||b.confirm!==true)return reply({error:'تأیید قطع اتصال لازم است.'},400);
  await db.batch([
   db.prepare('DELETE FROM mu_invites WHERE owner IN (SELECT user_id FROM mu_members WHERE space_id=?)').bind(couple.space_id),
   db.prepare("DELETE FROM mu_records WHERE kind='cycle_consent' AND body=json_quote(?)").bind(couple.space_id),
   db.prepare('UPDATE mu_spaces SET active=0 WHERE id=?').bind(couple.space_id),
   db.prepare('DELETE FROM mu_members WHERE space_id=?').bind(couple.space_id)
  ]);
  return reply({ok:true});
 }
 if(b.action==='profile'){
  if(!text(b.name,40))return reply({error:'نام نامعتبر'},400);
  await db.prepare('UPDATE mu_users SET name=? WHERE id=?').bind(b.name.trim(),user.id).run();return reply({ok:true});
 }
 if(b.action==='free_now'){
  if(![0,30,60,120,180].includes(b.minutes))return reply({error:'زمان نامعتبر'},400);
  await db.prepare('UPDATE mu_users SET free_until=? WHERE id=?').bind(b.minutes?new Date(now+b.minutes*60000).toISOString():'',user.id).run();return reply({ok:true});
 }
 const suggestion=typeof b.suggestion==='string'?b.suggestion:null;
 if(suggestion&&(!campaignsEnabled(env)||b.action!=='save'||b.event?.id||b.suggestionAccount!==user.id||suggestion.length>64))return reply({error:'پیشنهاد نامعتبر است.'},400);
 if(suggestion){
  const row=await db.prepare(`SELECT r.state,r.event_id FROM ops_campaign_recipients r JOIN ops_campaigns c ON c.id=r.campaign
   WHERE r.user_id=? AND r.campaign=? AND json_extract(c.content,'$.type')='suggestion'`).bind(user.id,suggestion).first<{state:string;event_id:string}>();
  if(row?.state==='accepted')return reply({ok:true,id:row.event_id});
  if(row?.state!=='offered'||await db.prepare('SELECT 1 FROM ops_user_state WHERE user_id=? AND suspended=1').bind(user.id).first())return reply({error:'پیشنهاد در دسترس نیست.'},409);
 }
 let kind='',value:any={},id=b.id,scope=solo.space_id;
 let releaseSessions:D1PreparedStatement|undefined;
 const saveRecord=async(statement:D1PreparedStatement)=>releaseSessions?(await db.batch([statement,releaseSessions]))[0]:statement.run();
 if(b.action==='save'){
  const e=b.event;
  const allDay=e?.all_day===true;
  const startVal=allDay?'00:00':e?.start,endVal=allDay?'23:59':e?.end;
  if(!e||!text(e.title,100)||!validDate(e.date)||!validTime(startVal)||!validTime(endVal)||startVal>=endVal||!['personal','work','learn','health'].includes(e.category))return reply({error:'اطلاعات رویداد نامعتبر'},400);
  if(e.end_date!==undefined&&e.end_date!==''&&(!validDate(e.end_date)||e.end_date<e.date||Date.parse(e.end_date)-Date.parse(e.date)>366*86400000))return reply({error:'تاریخ پایان رویداد معتبر نیست'},400);
  const allowedRule=['none','daily','daily_except_friday','weekly','monthly','custom_rrule'].includes(e.repeat_rule||'none');
  if(!allowedRule||e.repeat_rule&&!['none','custom_rrule'].includes(e.repeat_rule)&&(!validDate(e.repeat_until)||e.repeat_until<e.date||Date.parse(e.repeat_until)-Date.parse(e.date)>366*86400000))return reply({error:'تکرار نامعتبر'},400);
  const reminders=e.reminders===undefined?undefined:parseEventReminders(e.reminders);
  if(e.reminders!==undefined&&(env.NOTIFICATIONS_ENABLED!=='true'||!reminders))return reply({error:'یادآوری نامعتبر است.'},400);
  if(reminders?.custom&&Date.parse(reminders.custom)>Date.parse(e.date+'T'+startVal+':00+03:30'))return reply({error:'یادآوری باید پیش از شروع رویداد باشد.'},400);
  if(![0,5,10,15,30,60,1440].includes(e.reminder_minutes??15)||!['details','busy'].includes(e.visibility)||e.color&&!/^#[a-f0-9]{6}$/i.test(e.color)||typeof e.notes!=='string'||e.notes.length>3000||typeof e.shared!=='boolean'||e.google_sync!==undefined&&typeof e.google_sync!=='boolean')return reply({error:'رویداد نامعتبر'},400);
  kind='events';id=e.id;scope=e.shared?couple?.space_id||'':solo.space_id;
  value={title:e.title.trim(),date:e.date,...(allDay?{all_day:true,end_date:e.end_date||e.date}:e.end_date&&e.end_date>e.date?{end_date:e.end_date}:{}),start:startVal,end:endVal,notes:e.notes,category:e.category,color:e.color||'#baa6da',visibility:e.visibility,shared:e.shared?1:0,repeat_rule:e.repeat_rule==='custom_rrule'?'none':e.repeat_rule||'none',repeat_until:e.repeat_until||'',reminder_minutes:e.reminder_minutes??15,...(reminders?{reminders}:{}),invitation_status:e.shared?'pending':'none',...(googleOmitted(env)?{google_sync:false}:e.google_sync!==undefined?{google_sync:e.google_sync}:{})};
  const goalConflicts:{session_id?:string;goal_id?:string;title:string;date:string;start:string;end:string;source?:string;revision?:number;can_reschedule:boolean}[]=[];
  try{
   const checkEnd=value.repeat_rule&&value.repeat_rule!=='none'?value.repeat_until:value.end_date||value.date;
   const occ=expandEvents([{...value,id:id||'draft',owner_id:user.id,revision:0}],value.date,checkEnd);
   const dates=[...new Set(occ.map(o=>o.date))];
   if(dates.length){
    const gs=(await db.prepare(`SELECT s.id,s.goal_id,s.date,s.start,s.end,s.source,s.revision,g.title,g.icon,g.owner_id,g.space_id
     FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id
     WHERE s.status='scheduled' AND s.date IN (SELECT value FROM json_each(?))
     AND ((g.owner_id=? AND g.space_id=?) OR EXISTS(
      SELECT 1 FROM mu_members viewer JOIN mu_spaces pair ON pair.id=viewer.space_id AND pair.active=1
      WHERE viewer.user_id=? AND viewer.space_id=? AND viewer.kind='couple'
      AND (g.space_id=pair.id OR (? AND EXISTS(
       SELECT 1 FROM mu_members partner JOIN mu_members own_space ON own_space.user_id=partner.user_id AND own_space.kind='solo'
       WHERE partner.space_id=pair.id AND partner.user_id=g.owner_id AND own_space.space_id=g.space_id
      )))
     ))`).bind(JSON.stringify(dates),user.id,solo.space_id,user.id,couple?.space_id||'',e.shared?1:0).all<{id:string;goal_id:string;date:string;start:string;end:string;source:string;revision:number;title:string;icon:string;owner_id:string;space_id:string}>()).results;
    for(const s of gs){
     if(occ.some(o=>o.date===s.date&&o.start<s.end&&o.end>s.start)){
      const owner=s.owner_id===user.id;
      const visible=owner||s.space_id===couple?.space_id;
      goalConflicts.push({...(visible?{session_id:s.id,goal_id:s.goal_id,source:s.source,revision:s.revision}:{}),title:visible?`${s.icon} ${s.title}`:'زمان مشغول پارتنر',date:s.date,start:s.start,end:s.end,can_reschedule:owner});
     }
    }
   }
  }catch{}
  if(goalConflicts.length&&b.allow_goal_conflict!==true)return reply({error:'این زمان با جلسهٔ زمان‌بندی‌شدهٔ هدف تداخل دارد.',goal_conflicts:goalConflicts},409);
  const ownConflicts=goalConflicts.filter(c=>c.can_reschedule).map(c=>({id:c.session_id,revision:c.revision}));
  if(ownConflicts.length&&b.reschedule_goal_sessions===true){
   releaseSessions=db.prepare(`UPDATE mu_goal_sessions SET status='cancelled',revision=revision+1
    WHERE changes()=1 AND status='scheduled' AND goal_id IN (SELECT id FROM mu_goals WHERE owner_id=?)
    AND EXISTS(SELECT 1 FROM json_each(?) hit WHERE json_extract(hit.value,'$.id')=mu_goal_sessions.id
      AND json_extract(hit.value,'$.revision')=mu_goal_sessions.revision)`).bind(user.id,JSON.stringify(ownConflicts));
  }
 }
 if(b.action==='task_save'){
  if(!text(b.title,150)||!couple||!await db.prepare('SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?').bind(b.assignee,couple.space_id).first()||b.due&&!validDate(b.due))return reply({error:'کار نامعتبر'},400);
  kind='tasks';scope=couple.space_id;value={title:b.title.trim(),created_by:user.id,assignee:b.assignee,due:b.due||'',done:0};
 }
 if(b.action==='personal_save'){
  if(!text(b.title,150)||!Number.isInteger(b.reminder_count)||b.reminder_count<0||b.reminder_count>10||![15,30,60,120,1440].includes(b.interval_minutes)||b.reminder_count&&(!validDate(b.date)||!validTime(b.time)))return reply({error:'یادآوری نامعتبر'},400);
  const remind_at=b.reminder_count?b.date+'T'+b.time+':00+03:30':'';
  if(remind_at&&Date.parse(remind_at)<=now)return reply({error:'زمان آینده را انتخاب کن.'},400);
  kind='personal_tasks';value={title:b.title.trim(),remind_at,reminder_count:b.reminder_count,interval_minutes:b.interval_minutes,done:0};
 }
 if(b.action==='milestone_save'){
  if(!text(b.title,100)||!validDate(b.date)||!['persian','gregory'].includes(b.calendar)||typeof b.annual!=='boolean')return reply({error:'مناسبت نامعتبر'},400);
  kind='milestones';value={title:b.title.trim(),date:b.date,calendar:b.calendar,annual:b.annual?1:0};
  scope=couple?.space_id||solo.space_id;
 }

 if(b.action==='preferences'){
  const validLevel=(level:unknown)=>level===undefined||Number.isInteger(level)&&Number(level)>=0&&Number(level)<=100;
  if(!['green','navy','violet','rose','ocean','teal','amber','wine','slate','indigo','black','light','liquid-glass'].includes(b.theme)||!['persian','gregory'].includes(b.calendar)||!validLevel(b.glassIntensity)||!validLevel(b.glassBlur)||!validLevel(b.reflectionIntensity)||b.glassEnabled!==undefined&&typeof b.glassEnabled!=='boolean'||b.motionEffects!==undefined&&typeof b.motionEffects!=='boolean'||!validLevel(b.motionIntensity))return reply({error:'تنظیم نامعتبر'},400);
  kind='preferences';id='preferences:'+user.id;value={theme:b.theme==='liquid-glass'?'navy':b.theme,calendar:b.calendar,glassEnabled:b.theme==='liquid-glass'||b.glassEnabled===true,glassIntensity:b.glassIntensity??55,glassBlur:b.glassBlur??50,reflectionIntensity:b.reflectionIntensity??50,motionEffects:b.motionEffects??true,motionIntensity:b.motionIntensity??55};
 }
 if(b.action==='mood'){
  const labels=['دلم بغل می‌خواد','دلم خیلی تنگ شده، لطفاً همو ببینیم','غم اومده خونه‌م، انگشت رو در می‌زنه','خیلی دوستت دارم','خوشحالم'];
  if(!couple||!labels.includes(b.mood))return reply({error:'برای حس‌وحال مشترک پارتنر را دعوت کن.'},400);
  kind='moods';scope=couple.space_id;id='mood:'+scope+':'+user.id;value={mood:b.mood,user_id:user.id};
 }
 if(kind){
  if(!scope)return reply({error:'پارتنر متصل نیست.'},409);
  if(id){
   const old=await db.prepare(`SELECT * FROM mu_records WHERE id=? AND space_id IN (${placeholders}) AND kind=? AND owner_id=?`).bind(id,...spaces,kind,user.id).first<any>();
   if(old){
    const revision=kind==='moods'?old.revision:kind==='preferences'?(b.revision??old.revision):b.event?.revision??b.revision;
    if(kind==='personal_tasks'||kind==='tasks'){const previous=JSON.parse(old.body);value.done=previous.done}
    if(kind==='events'){
     const prev=JSON.parse(old.body);
     if(prev.read_only_remote)return reply({error:'این رویداد متعلق به تقویم فقط‌خواندنی گوگل است و قابل‌ویرایش نیست.'},403);
     if(prev.originated_in_google===true||(prev.external_source!=='google'&&prev.source_timezone))value.originated_in_google=true;
     if(prev.external_source==='google'){
      value.external_source='google';
      if(prev.calendar_name)value.calendar_name=prev.calendar_name;
      if(prev.transparency)value.transparency=prev.transparency;
      if(prev.source_timezone)value.source_timezone=prev.source_timezone;
      if(prev.excluded_occurrence_dates)value.excluded_occurrence_dates=prev.excluded_occurrence_dates;
      if(prev.is_recurrence_exception){value.is_recurrence_exception=true;value.recurring_event_id=prev.recurring_event_id}
      if(prev.recurrence_readonly){value.repeat_rule=prev.repeat_rule;value.repeat_until=prev.repeat_until;value.rrule_raw=prev.rrule_raw;value.recurrence_readonly=true;if(prev.recurrence_unsupported)value.recurrence_unsupported=true}
     }
     if(value.google_sync===undefined&&prev.google_sync!==undefined)value.google_sync=prev.google_sync;
    }
    const result=await saveRecord(db.prepare('UPDATE mu_records SET body=?,space_id=?,revision=revision+1,updated=? WHERE id=? AND owner_id=? AND revision=? AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=mu_records.owner_id AND space_id=mu_records.space_id) AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?)').bind(JSON.stringify(value),scope,now,id,user.id,revision,user.id,scope));
    if(!result.meta.changes)return reply({error:'اطلاعات تغییر کرده است.'},409);
    if(kind==='events'&&!googleOmitted(env))await queueGoogleEventSync(db,user.id,id,'upsert',value,old.revision+1);
    return reply({ok:true});
   }
   if(kind!=='moods'&&kind!=='preferences')return reply({error:'یافت نشد'},404);
   if(kind==='preferences'&&b.revision)return reply({error:'اطلاعات تغییر کرده است.'},409);
  }
  // Server IDs prevent overwriting or probing another tenant's object.
  id=kind==='moods'?'mood:'+scope+':'+user.id:kind==='preferences'?'preferences:'+user.id:crypto.randomUUID();
  const keyed=!suggestion&&b.requestId!==undefined&&!['preferences','moods'].includes(kind);
  if(keyed){
   if(typeof b.requestId!=='string'||!/[a-f0-9-]{36}/.test(b.requestId)||b.requestId.length!==36)return reply({error:'درخواست نامعتبر'},400);
   id=await requestRecordId(user.id,kind,b.requestId);
  }
  let result;
  if(suggestion){
   const insert=db.prepare(`INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated)
    SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id AND s.active=1
     WHERE m.user_id=? AND m.space_id=?) AND EXISTS(
     SELECT 1 FROM ops_campaign_recipients r JOIN ops_campaigns c ON c.id=r.campaign
     WHERE r.campaign=? AND r.user_id=? AND r.state='offered' AND c.expires>? AND c.state IN ('publishing','published','completed','failed'))`)
    .bind(id,scope,user.id,kind,JSON.stringify(value),now,user.id,scope,suggestion,user.id,now);
   const accept=db.prepare("UPDATE ops_campaign_recipients SET state='accepted',event_id=? WHERE campaign=? AND user_id=? AND state='offered' AND changes()>0").bind(id,suggestion,user.id);
   [result]=await db.batch([insert,accept,...(releaseSessions?[releaseSessions]:[])]);
   if(!result.meta.changes){
    const receipt=await db.prepare("SELECT event_id FROM ops_campaign_recipients WHERE campaign=? AND user_id=? AND state='accepted'").bind(suggestion,user.id).first<{event_id:string}>();
    if(receipt)return reply({ok:true,id:receipt.event_id});
   }
  }else{
  const insert=db.prepare('INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?) AND NOT EXISTS(SELECT 1 FROM mu_records WHERE id=?) ON CONFLICT(id) DO NOTHING').bind(id,scope,user.id,kind,JSON.stringify(value),now,user.id,scope,'created:'+id);
  if(keyed){
   const batch=[insert,createReceipt(db,id,solo.space_id,user.id,now)];
   if(releaseSessions)batch.push(releaseSessions);
   result=(await db.batch(batch))[0];
  }else result=await saveRecord(insert);
  }
  if(!result.meta.changes){
   if(keyed&&await db.prepare('SELECT 1 FROM mu_records r JOIN mu_members m ON m.space_id=r.space_id AND m.user_id=r.owner_id WHERE r.id=? AND r.owner_id=? AND r.space_id=? AND r.kind=? AND r.body=?').bind(id,user.id,scope,kind,JSON.stringify(value)).first())return reply({ok:true,id,duplicate:true});
   return reply({error:'اطلاعات یا دسترسی تغییر کرده است. صفحه را تازه کن.'},409);
  }
  if(kind==='events'&&!googleOmitted(env))await queueGoogleEventSync(db,user.id,id,'upsert',value,1);
  return reply({ok:true,id});
 }
 if(['delete','personal_delete','task_delete','milestone_delete','comment_delete','personal_toggle','task_toggle','respond','comment_add'].includes(b.action)){
  const record=await db.prepare(`SELECT * FROM mu_records WHERE id=? AND space_id IN (${placeholders})`).bind(b.action==='comment_add'?b.event_id:id,...spaces).first<any>();
  if(!record)return reply({error:'یافت نشد'},404);
  value=JSON.parse(record.body);
  const expectedKind=b.action==='delete'||b.action==='respond'||b.action==='comment_add'?'events':b.action.startsWith('personal_')?'personal_tasks':b.action.startsWith('task_')?'tasks':b.action==='milestone_delete'?'milestones':'comments';
  if(record.kind!==expectedKind)return reply({error:'نوع نامعتبر'},400);
  if(b.action==='comment_add'){
   if(!couple)return reply({error:'گفت‌وگوی مشترک به اتصال فعال نیاز دارد.'},409);
   if(!text(b.body,1500)||value.visibility==='busy'&&record.owner_id!==user.id)return reply({error:'پیام نامعتبر'},403);
   const inserted=await db.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,?, ?,? WHERE EXISTS(SELECT 1 FROM mu_members m JOIN mu_records e ON e.space_id=m.space_id WHERE m.user_id=? AND m.space_id=? AND e.id=? AND e.revision=?)").bind(crypto.randomUUID(),record.space_id,user.id,'comments',JSON.stringify({event_id:record.id,body:b.body.trim(),created_at:new Date().toISOString()}),now,user.id,record.space_id,record.id,record.revision).run();
   return inserted.meta.changes?reply({ok:true}):reply({error:'اطلاعات یا دسترسی تغییر کرده است.'},409);
  }
  const canRespond=b.action==='respond'&&value.shared&&couple?.space_id===record.space_id&&(value.invitation_status==='pending'&&record.owner_id!==user.id||value.invitation_status==='proposed'&&value.proposal_by!==user.id);
  // Every active member of the couple may complete or reopen a shared task.
  // Personal tasks never reach this branch because their owner-only check
  // remains unchanged below.
  const canToggle=b.action==='task_toggle'&&!!couple&&couple.space_id===record.space_id;
  if(record.owner_id!==user.id&&!canRespond&&!canToggle)return reply({error:'دسترسی نداری.'},403);
  const revision=b.revision??(b.action==='milestone_delete'||b.action==='comment_delete'?record.revision:undefined);
  if(b.action.endsWith('delete')||b.action==='delete'){
   const remove=db.prepare('DELETE FROM mu_records WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=mu_records.space_id)').bind(record.id,revision,user.id);
   const result=record.kind==='events'?(await db.batch([remove,db.prepare("DELETE FROM mu_records WHERE changes()=1 AND kind='comments' AND json_extract(body,'$.event_id')=?").bind(record.id)]))[0]:await remove.run();
   if(!result.meta.changes)return reply({error:'اطلاعات تغییر کرده است.'},409);
   if(record.kind==='events'&&!googleOmitted(env))await queueGoogleEventSync(db,user.id,record.id,'delete',value,record.revision);
   return reply({ok:true});
  }
  if(canRespond){
   if(b.response==='propose'){
    if(value.repeat_rule!=='none'||!validDate(b.date)||!validTime(b.start)||!validTime(b.end)||b.start>=b.end)return reply({error:'زمان پیشنهادی نامعتبر'},400);
    Object.assign(value,{invitation_status:'proposed',proposed_date:b.date,proposed_start:b.start,proposed_end:b.end,proposal_by:user.id});
   }else if(b.response==='accept'){
    if(value.invitation_status==='proposed')Object.assign(value,{date:value.proposed_date,start:value.proposed_start,end:value.proposed_end});
    Object.assign(value,{invitation_status:'accepted',proposed_date:'',proposed_start:'',proposed_end:'',proposal_by:''});
   }else if(b.response==='decline')value.invitation_status='declined';
   else return reply({error:'پاسخ نامعتبر'},400);
  }else{
   if(b.action==='respond')return reply({error:'پاسخ مجاز نیست.'},403);
   if(typeof b.done!=='boolean')return reply({error:'وضعیت نامعتبر'},400);
   value.done=b.done?1:0;
  }
  const result=await db.prepare('UPDATE mu_records SET body=?,updated=?,revision=revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=mu_records.space_id)').bind(JSON.stringify(value),now,record.id,revision,user.id).run();
  if(!result.meta.changes)return reply({error:'اطلاعات تغییر کرده است.'},409);
  if(record.kind==='events'&&!googleOmitted(env))await queueGoogleEventSync(db,record.owner_id,record.id,'upsert',value,record.revision+1);
  return reply({ok:true});
 }
 return reply({error:'عملیات پشتیبانی نشده'},400);
}
