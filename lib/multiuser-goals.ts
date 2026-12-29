/* eslint-disable @typescript-eslint/no-explicit-any */
import {googleOmitted} from './staging-integration-mode';
import {currentUser,readBody,reply,rateLimit,type MultiEnv} from './multiuser-auth';
import {coupleFor,createReceipt,requestRecordId} from './multiuser-data';
import {planGoals,type GoalPlan,type GoalSession} from './goal-scheduler';
import {tehranDateKey,minutes,add,key,parse,type Event} from './calendar';
import {expandEvents,RecurrenceExpansionIncomplete} from './features';

const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const time=(v:unknown)=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const name=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const int=(v:unknown,min:number,max:number)=>Number.isInteger(v)&&Number(v)>=min&&Number(v)<=max;
const oneOf=(v:unknown,options:string[])=>typeof v==='string'&&options.includes(v);
const errors={invalid:'اطلاعات هدف نامعتبر است.',missing:'هدف پیدا نشد یا دسترسی نداری.',conflict:'اطلاعات تغییر کرده است؛ صفحه را تازه کن.'};
function validGoal(b:any){return name(b.title,100)&&name(b.icon,12)&&/^#[0-9a-f]{6}$/i.test(b.color)&&name(b.unit,24)&&int(b.target,1,1000000)&&date(b.start_date)&&date(b.deadline)&&b.deadline>=b.start_date&&oneOf(b.period,['daily','weekly','monthly','yearly','custom'])&&int(b.session_minutes,15,480)&&oneOf(b.priority,['low','medium','high'])&&oneOf(b.mode,['manual','suggested','automatic'])&&Array.isArray(b.weekdays)&&b.weekdays.length>0&&b.weekdays.length<=7&&b.weekdays.every((n:unknown)=>int(n,0,6))&&time(b.preferred_start)&&time(b.preferred_end)&&b.preferred_start<b.preferred_end&&Array.isArray(b.excluded_dates)&&b.excluded_dates.length<=366&&b.excluded_dates.every(date)&&(b.excluded_ranges===undefined||Array.isArray(b.excluded_ranges)&&b.excluded_ranges.length<=12&&b.excluded_ranges.every((r:any)=>time(r?.start)&&time(r?.end)&&r.start<r.end))&&int(b.daily_limit,15,720)&&int(b.break_minutes,0,120)&&typeof b.reminders==='boolean'&&typeof b.shared==='boolean'}
const accessible=`(g.owner_id=? AND g.space_id=?) OR (g.space_id=? AND EXISTS(SELECT 1 FROM mu_members m WHERE m.user_id=? AND m.space_id=g.space_id AND m.kind='couple'))`;
const goalEventScope=`(r.owner_id=? AND r.space_id=?) OR r.space_id=? OR
 (json_extract(r.body,'$.visibility') IN ('busy','details') AND EXISTS(
   SELECT 1 FROM mu_members solo JOIN mu_members partner ON partner.user_id=solo.user_id
   WHERE solo.kind='solo' AND solo.user_id=r.owner_id AND solo.space_id=r.space_id AND partner.space_id=?
 ))`;
const availabilityUnavailable=()=>reply({code:'availability_incomplete',error:'امکان بررسی کامل تداخل‌ها نیست؛ برنامه‌ریزی انجام نشد.'},503);
function completeOccurrences(events:Event[],from:string,to:string):Event[]|null{
 try{return expandEvents(events.filter(e=>e.invitation_status!=='declined'&&e.transparency!=='transparent'),from,to,true)}
 catch(error){if(error instanceof RecurrenceExpansionIncomplete)return null;throw error}
}
async function queueGoalSessionGoogleSync(db:D1Database,userId:string,sessionId:string,op:'upsert'|'delete',rev=1){
 try{
  const conn=await db.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(userId).first<any>();
  if(!conn||conn.status==='disconnected'||!conn.sync_enabled||conn.sync_mode==='import_only')return;
  if(op==='upsert'&&!conn.export_goal_sessions)return;
  const map=await db.prepare("SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=?").bind(conn.id,sessionId).first<any>();
  if(op==='delete'&&(!map||map.deletion_state!=='active'))return;
  const targetCal=map?.google_calendar_id||conn.export_calendar_id;if(!targetCal)return;
  const now=Date.now();
  await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled',updated_at=? WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=? AND status='pending'").bind(now,conn.id,sessionId).run();
  await db.prepare("INSERT INTO mu_gcal_outbox(id,user_id,connection_id,rooz_record_kind,rooz_event_id,operation,target_calendar_id,payload,idempotency_key,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,'goal_session',?,?,?,'{}',?,'pending',0,?,?,?)").bind(crypto.randomUUID(),userId,conn.id,sessionId,op,targetCal,`${op}:goal_session:${sessionId}:rev:${rev}:${now}`,now,now,now).run();
 }catch{}
}
export async function goalsRequest(req:Request,env:MultiEnv){
 const user=await currentUser(req.headers.get('cookie')||'',env);if(!user)return reply({error:'وارد حساب شو.'},401);
 const expected=req.headers.get('X-Rooz-Account');
 if(expected!==null&&expected!==user.id)return reply({error:errors.conflict},409);
 const db=env.DB,couple=await coupleFor(env,user.id),solo=await db.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(user.id).first<{space_id:string}>();
 if(!solo)return reply({error:'فضای شخصی پیدا نشد.'},503);
 const scope=couple?.space_id||'';
 const expectedSpace=req.headers.get('X-Rooz-Space');
 if(expectedSpace!==null&&expectedSpace!==scope)return reply({error:errors.conflict},409);
 const accessArgs=[user.id,solo.space_id,scope,user.id] as const;
 const visible=async()=> (await db.prepare(`SELECT g.* FROM mu_goals g WHERE ${accessible} ORDER BY g.status,g.deadline,g.created_at DESC`).bind(...accessArgs).all<any>()).results;
 const goal=async(id:unknown)=>typeof id==='string'?(await db.prepare(`SELECT g.* FROM mu_goals g WHERE g.id=? AND (${accessible})`).bind(id,...accessArgs).first<any>()):null;
 let b:any;
 if(req.method!=='GET'){
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'درخواست نامعتبر'},403);
  if(!await rateLimit(env,'goals:'+user.id,90,60000))return reply({error:'کمی صبر کن.'},429);
  b=await readBody(req);
  if((b?.account!==undefined&&b.account!==user.id)||(b?.space!==undefined&&b.space!==(scope||null)))return reply({error:errors.conflict},409);
  if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:errors.invalid},400);
 }
 const refreshSchedule=b?.action==='refresh_schedule';
 if(req.method==='GET'||refreshSchedule){
  const goals=await visible(),ids=goals.map(g=>g.id);
  if(!ids.length)return reply({goals:[],sessions:[],progress:[],suggestions:[],impossible:[],conflicts:[]});
  // D1 permits 100 bindings per statement, not per owner. Keep the original
  // snapshot in one parameter and recheck visibility on every follow-up query.
  const visibleIds=`SELECT g.id FROM mu_goals g WHERE g.id IN (SELECT value FROM json_each(?)) AND (${accessible})`;
  const snapshot=[JSON.stringify(ids),...accessArgs] as const;
  const today=tehranDateKey(),timeNow=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  // Plan the next 366 days; also check existing sessions outside that window.
  // Group those dates into bounded disjoint windows rather than scanning every
  // day up to a far-off goal deadline or expanding separately for every session.
  const sessions=(await db.prepare(`SELECT * FROM mu_goal_sessions WHERE goal_id IN (${visibleIds}) ORDER BY date,start`).bind(...snapshot).all<GoalSession>()).results;
  const windowEnd=(from:string)=>key(add(parse(from),366));
  const horizon=windowEnd(today);
  const planTo=goals.reduce((max,g)=>g.deadline>max?g.deadline:max,today);
  const windows=[{from:today,to:planTo<horizon?planTo:horizon}];
  const sessionDates=new Set(sessions.filter(s=>s.status==='scheduled'&&s.date>=today).map(s=>s.date));
  for(const when of [...sessionDates].sort((a,b)=>a.localeCompare(b,'en'))){
   const last=windows[windows.length-1];
   if(when<=last.to)continue;
   if(when<=windowEnd(last.from)){last.to=when;continue}
   if(windows.length>=8)return availabilityUnavailable();
   windows.push({from:when,to:when});
  }
  // One bounded record snapshot across all requested windows. Historical
  // recurrences and events spanning a window still intersect its date range.
  const availabilityLimit=5000;
  const records=(await db.prepare(`SELECT r.body,r.owner_id FROM mu_records r
   WHERE r.kind='events' AND (${goalEventScope}) AND EXISTS(SELECT 1 FROM json_each(?) w
    WHERE json_extract(r.body,'$.date')<=json_extract(w.value,'$.to')
     AND (COALESCE(json_extract(r.body,'$.repeat_rule'),'none') NOT IN ('','none') OR json_extract(r.body,'$.recurrence_unsupported')=1
      OR json_extract(r.body,'$.date')>=json_extract(w.value,'$.from') OR json_extract(r.body,'$.end_date')>=json_extract(w.value,'$.from')))
   LIMIT ?`).bind(user.id,solo.space_id,scope,scope,JSON.stringify(windows),availabilityLimit+1).all<any>()).results;
  if(records.length>availabilityLimit)return availabilityUnavailable();
  const events:Event[]=records.map(r=>({...JSON.parse(r.body),owner_id:r.owner_id})).filter(e=>e.invitation_status!=='declined'&&e.transparency!=='transparent'&&(goals.some(g=>g.space_id===scope)||e.owner_id===user.id||e.shared));
  const byDate=new Map<string,Event[]>();
  for(const window of windows){
   const found=completeOccurrences(events,window.from,window.to);
   if(!found)return availabilityUnavailable();
   for(const e of found)if(sessionDates.has(e.date)){const list=byDate.get(e.date)||[];list.push(e);byDate.set(e.date,list)}
  }
  if(refreshSchedule)await db.prepare(`UPDATE mu_goal_sessions SET status='missed',revision=revision+1 WHERE goal_id IN (${visibleIds} AND g.owner_id=?) AND status='scheduled' AND (date<? OR (date=? AND end<?))`).bind(...snapshot,user.id,today,today,timeNow).run();
  for(const session of sessions)if(session.status==='scheduled'&&(session.date<today||session.date===today&&session.end<timeNow))session.status='missed';
  const progress=(await db.prepare(`SELECT * FROM mu_goal_progress WHERE goal_id IN (${visibleIds}) ORDER BY occurred_at DESC LIMIT 1000`).bind(...snapshot).all<any>()).results;
  const totals=(await db.prepare(`SELECT goal_id,SUM(amount) AS completed FROM mu_goal_progress WHERE goal_id IN (${visibleIds}) GROUP BY goal_id`).bind(...snapshot).all<{goal_id:string;completed:number}>()).results;
  const summaries=goals.map(g=>({...g,completed:totals.find(t=>t.goal_id===g.id)?.completed||0,scheduled:sessions.filter(s=>s.goal_id===g.id&&s.status==='scheduled').reduce((n,s)=>n+(g.unit==='minute'?minutes(s.end)-minutes(s.start):1),0)}));
  const conflicts:{session_id:string;goal_id:string;date:string;start:string;end:string;event_title:string;event_start:string;event_end:string}[]=[];
  for(const session of sessions){if(session.status!=='scheduled')continue;const g=summaries.find(g=>g.id===session.goal_id);if(!g)continue;
   const hit=(byDate.get(session.date)||[]).find(e=>e.invitation_status!=='declined'&&e.transparency!=='transparent'&&(g.space_id===scope||e.owner_id===user.id||e.shared)&&e.start<session.end&&e.end>session.start);
   if(!hit)continue;
   if(session.source==='automatic'&&refreshSchedule&&g.owner_id===user.id){
    const result=await db.prepare("UPDATE mu_goal_sessions SET status='cancelled',revision=revision+1 WHERE id=? AND status='scheduled' AND source='automatic' AND goal_id IN (SELECT id FROM mu_goals WHERE owner_id=?)").bind(session.id,user.id).run();
    if(result.meta.changes){session.status='cancelled';g.scheduled-=g.unit==='minute'?minutes(session.end)-minutes(session.start):1;if(!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,session.id,'delete',Number((session as any).revision||1)+1)}
   }else{
    const own=hit.owner_id===user.id||hit.visibility!=='busy';
    conflicts.push({session_id:session.id,goal_id:g.id,date:session.date,start:session.start,end:session.end,event_title:own?hit.title:'زمان مشغول',event_start:hit.start,event_end:hit.end});
   }
  }
  const rejected=(await db.prepare(`SELECT goal_id,date,start FROM mu_goal_rejections WHERE goal_id IN (${visibleIds})`).bind(...snapshot).all<any>()).results;
  const members=scope?(await db.prepare('SELECT u.available_start AS start,u.available_end AS end FROM mu_users u JOIN mu_members m ON m.user_id=u.id WHERE m.space_id=?').bind(scope).all<any>()).results:[];
  const partnerBusy:GoalSession[]=scope?(await db.prepare("SELECT s.id,s.goal_id,s.date,s.start,s.end,s.status FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id JOIN mu_members pair ON pair.user_id=g.owner_id AND pair.space_id=? WHERE g.owner_id<>? AND g.space_id<>? AND s.status='scheduled'").bind(scope,user.id,scope).all<GoalSession>()).results:[];
  // Personal plans use the owner's availability; shared plans use both members.
  const personalAvailability=[{start:user.available_start||'06:00',end:user.available_end||'23:59'}];
  const personal=summaries.filter(g=>g.space_id===solo.space_id),shared=summaries.filter(g=>g.space_id===scope);
  const first=planGoals(personal as GoalPlan[],sessions,events.filter(e=>e.owner_id===user.id||e.shared),rejected,personalAvailability);
  // Reserve first-lane proposals for the same user's shared plan without
  // treating speculative slots as persisted sessions or exposing them to a partner.
  const personalReservations:GoalSession[]=first.suggestions.map((s,i)=>({id:'proposal:'+i,goal_id:s.goal_id,date:s.date,start:s.start,end:s.end,status:'scheduled'}));
  const second=scope?planGoals(shared as GoalPlan[],[...sessions,...partnerBusy,...personalReservations],events,rejected,members):{suggestions:[],impossible:[]};
  const proposed=[...first.suggestions,...second.suggestions];
  for(const item of refreshSchedule?proposed:[]){const g=summaries.find(x=>x.id===item.goal_id);if(g?.mode!=='automatic'||g.owner_id!==user.id||item.date<today||item.date<g.start_date||item.date>g.deadline)continue;
   const id=crypto.randomUUID();const result=await db.prepare("INSERT OR IGNORE INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) SELECT ?,?,?,?,?, 'scheduled','automatic',?,? WHERE NOT EXISTS(SELECT 1 FROM mu_goal_sessions s JOIN mu_goals x ON x.id=s.goal_id WHERE s.date=? AND s.status='scheduled' AND (x.owner_id=? OR x.space_id=? OR x.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=?)) AND s.start<? AND s.end>?)").bind(id,g.id,item.date,item.start,item.end,g.owner_id,Date.now(),item.date,g.owner_id,g.space_id,g.space_id===scope?scope:'',item.end,item.start).run();
   if(result.meta.changes){sessions.push({id,goal_id:g.id,date:item.date,start:item.start,end:item.end,status:'scheduled'});g.scheduled+=g.unit==='minute'?item.minutes:1;if(!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,id,'upsert',1)}
  }
  return reply({goals:summaries,sessions,progress,suggestions:proposed.filter(s=>summaries.find(g=>g.id===s.goal_id)?.mode!=='automatic'),impossible:[...first.impossible,...second.impossible],conflicts});
 }
 const now=Date.now();
 if(b.action==='save'){
  if(!validGoal(b))return reply({error:errors.invalid},400);
  if(b.shared&&!scope)return reply({error:'ابتدا پارتنر را متصل کن.'},409);
  const space=b.shared?scope:solo.space_id;
  if(b.id){const old=await goal(b.id);if(!old)return reply({error:errors.missing},404);if(old.owner_id!==user.id)return reply({error:'ویرایش فقط با سازندهٔ هدف است.'},403);if(old.space_id!==space)return reply({error:'نوع اشتراک هدف را نمی‌توان تغییر داد.'},400);
   const result=await db.prepare('UPDATE mu_goals SET title=?,icon=?,color=?,unit=?,target=?,start_date=?,deadline=?,period=?,session_minutes=?,priority=?,mode=?,weekdays=?,preferred_start=?,preferred_end=?,excluded_dates=?,excluded_ranges=?,daily_limit=?,break_minutes=?,reminders=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=?').bind(b.title.trim(),b.icon,b.color,b.unit.trim(),b.target,b.start_date,b.deadline,b.period,b.session_minutes,b.priority,b.mode,JSON.stringify(b.weekdays),b.preferred_start,b.preferred_end,JSON.stringify(b.excluded_dates),JSON.stringify(b.excluded_ranges||[]),b.daily_limit,b.break_minutes,b.reminders?1:0,now,b.id,user.id,b.revision).run();return result.meta.changes?reply({ok:true,id:b.id}):reply({error:errors.conflict},409)}
  if((await db.prepare('SELECT COUNT(*) AS n FROM mu_goals WHERE owner_id=?').bind(user.id).first<{n:number}>())!.n>=100)return reply({error:'حداکثر ۱۰۰ هدف می‌توانی داشته باشی.'},409);
  if(b.requestId!==undefined&&(typeof b.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(b.requestId)))return reply({error:errors.invalid},400);
  const id=b.requestId?await requestRecordId(user.id,'goal',JSON.stringify(b)):crypto.randomUUID();
  const insert=db.prepare('INSERT INTO mu_goals(id,owner_id,space_id,title,icon,color,unit,target,start_date,deadline,period,session_minutes,priority,mode,weekdays,preferred_start,preferred_end,excluded_dates,excluded_ranges,daily_limit,break_minutes,reminders,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?) AND NOT EXISTS(SELECT 1 FROM mu_records WHERE id=?) ON CONFLICT(id) DO NOTHING').bind(id,user.id,space,b.title.trim(),b.icon,b.color,b.unit.trim(),b.target,b.start_date,b.deadline,b.period,b.session_minutes,b.priority,b.mode,JSON.stringify(b.weekdays),b.preferred_start,b.preferred_end,JSON.stringify(b.excluded_dates),JSON.stringify(b.excluded_ranges||[]),b.daily_limit,b.break_minutes,b.reminders?1:0,now,now,user.id,space,'created:'+id);
  const inserted=b.requestId?(await db.batch([insert,createReceipt(db,id,solo.space_id,user.id,now)]))[0]:await insert.run();
  if(!inserted.meta.changes&&!(await goal(id)))return reply({error:errors.conflict},409);
  return reply({ok:true,id});
 }
 const g=await goal(b.goal_id);if(!g)return reply({error:errors.missing},404);
 if(b.action==='status'||b.action==='delete'){
  if(g.owner_id!==user.id)return reply({error:'این تغییر فقط با سازندهٔ هدف است.'},403);
  if(b.action==='delete'){const r=await db.prepare('DELETE FROM mu_goals WHERE id=? AND owner_id=? AND revision=?').bind(g.id,user.id,b.revision).run();return r.meta.changes?reply({ok:true}):reply({error:errors.conflict},409)}
  if(!oneOf(b.status,['active','paused','completed','archived']))return reply({error:errors.invalid},400);
  const update=db.prepare('UPDATE mu_goals SET status=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=?').bind(b.status,now,g.id,user.id,b.revision);
  const r=b.status==='active'?await update.run():(await db.batch([update,db.prepare("UPDATE mu_goal_sessions SET status='cancelled',revision=revision+1 WHERE goal_id=? AND status='scheduled' AND date>=? AND changes()=1").bind(g.id,tehranDateKey())]))[0];
  return r.meta.changes?reply({ok:true}):reply({error:errors.conflict},409);
 }
 if(b.action==='progress'){
  if(!int(b.amount,1,1000000)||!name(b.entry_id,100))return reply({error:errors.invalid},400);
  const r=await db.prepare('INSERT INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?) AND EXISTS(SELECT 1 FROM mu_goals WHERE id=? AND revision=?) ON CONFLICT(id) DO NOTHING').bind(b.entry_id,g.id,user.id,b.amount,now,now,user.id,g.space_id,g.id,b.revision??g.revision).run();
  if(!r.meta.changes&&!await db.prepare("SELECT 1 FROM mu_goal_progress WHERE id=? AND goal_id=? AND user_id=? AND amount=? AND source='manual'").bind(b.entry_id,g.id,user.id,b.amount).first())return reply({error:errors.conflict},409);
  return reply({ok:true,duplicate:!r.meta.changes});
 }
 if(b.action==='reject'){
  if(!date(b.date)||!time(b.start))return reply({error:errors.invalid},400);
  await db.prepare('INSERT OR IGNORE INTO mu_goal_rejections(goal_id,date,start,user_id) VALUES(?,?,?,?)').bind(g.id,b.date,b.start,user.id).run();return reply({ok:true});
 }
 if(b.action==='session'){
  if(g.status!=='active'||!date(b.date)||!time(b.start)||!time(b.end)||b.end<=b.start||b.date<tehranDateKey()||b.date<g.start_date||b.date>g.deadline)return reply({error:errors.invalid},400);
  const existing=(await db.prepare(`SELECT s.* FROM mu_goal_sessions s JOIN mu_goals x ON x.id=s.goal_id WHERE s.date=? AND s.status='scheduled' AND (x.owner_id=? OR x.space_id=? OR x.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=?))`).bind(b.date,user.id,scope,g.space_id===scope?scope:'').all<any>()).results;
  if(existing.some(s=>s.start<b.end&&s.end>b.start))return reply({error:'این زمان با جلسهٔ دیگری تداخل دارد.'},409);
  const records=(await db.prepare(`SELECT r.body,r.owner_id FROM mu_records r WHERE r.kind='events' AND (${goalEventScope})`).bind(user.id,solo.space_id,scope,scope).all<any>()).results;
  const occurrences=completeOccurrences(records.map(r=>({...JSON.parse(r.body),owner_id:r.owner_id})).filter(e=>g.space_id===scope||e.owner_id===user.id||e.shared),b.date,b.date);
  if(!occurrences)return availabilityUnavailable();
  if(occurrences.some(e=>e.start<b.end&&e.end>b.start))return reply({error:'این زمان با تقویم تداخل دارد.'},409);
  const id=crypto.randomUUID();try{const result=await db.prepare("INSERT OR IGNORE INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) SELECT ?,?,?,?,?, 'scheduled',?,?,? WHERE NOT EXISTS(SELECT 1 FROM mu_goal_sessions s JOIN mu_goals x ON x.id=s.goal_id WHERE s.date=? AND s.status='scheduled' AND (x.owner_id=? OR x.space_id=? OR x.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=?)) AND s.start<? AND s.end>?)").bind(id,g.id,b.date,b.start,b.end,oneOf(b.source,['manual','suggested','automatic'])?b.source:'manual',user.id,now,b.date,user.id,scope,g.space_id===scope?scope:'',b.end,b.start).run();if(!result.meta.changes)return reply({error:'این زمان قبلاً پر شده است.'},409)}catch{return reply({error:'این جلسه قبلاً ثبت شده است.'},409)}
  if(!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,id,'upsert',1);
  return reply({ok:true,id});
 }
 if(b.action==='session_status'){
  const session=await db.prepare('SELECT * FROM mu_goal_sessions WHERE id=? AND goal_id=?').bind(b.session_id,g.id).first<any>();if(!session)return reply({error:'جلسه پیدا نشد.'},404);
  if(!oneOf(b.status,['completed','missed','cancelled'])||!int(b.revision,1,1000000))return reply({error:errors.invalid},400);
  const update=db.prepare('UPDATE mu_goal_sessions SET status=?,revision=revision+1 WHERE id=? AND goal_id=? AND revision=? AND status=? AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?)').bind(b.status,session.id,g.id,b.revision,'scheduled',user.id,g.space_id);
  const r=b.status==='completed'&&g.unit==='minute'?(await db.batch([update,db.prepare("INSERT OR IGNORE INTO mu_goal_progress(id,goal_id,user_id,amount,occurred_at,source,session_id,created_at) SELECT ?,?,?,?,?,'session',?,? WHERE changes()=1").bind(crypto.randomUUID(),g.id,user.id,minutes(session.end)-minutes(session.start),now,session.id,now)]))[0]:await update.run();
  if(!r.meta.changes)return reply({error:errors.conflict},409);
  if(b.status==='cancelled'&&!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,session.id,'delete',b.revision+1);
  return reply({ok:true});
 }
 if(b.action==='reschedule'){
  const session=await db.prepare('SELECT * FROM mu_goal_sessions WHERE id=? AND goal_id=?').bind(b.session_id,g.id).first<any>();if(!session)return reply({error:'جلسه پیدا نشد.'},404);
  if(g.status!=='active'||!int(b.revision,1,1000000)||!date(b.date)||!time(b.start)||!time(b.end)||b.end<=b.start||b.date<tehranDateKey()||b.date<g.start_date||b.date>g.deadline)return reply({error:errors.invalid},400);
  const existing=(await db.prepare(`SELECT s.* FROM mu_goal_sessions s JOIN mu_goals x ON x.id=s.goal_id WHERE s.id<>? AND s.date=? AND s.status='scheduled' AND (x.owner_id=? OR x.space_id=? OR x.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=?))`).bind(session.id,b.date,user.id,scope,g.space_id===scope?scope:'').all<any>()).results;
  if(existing.some(s=>s.start<b.end&&s.end>b.start))return reply({error:'این زمان با جلسهٔ دیگری تداخل دارد.'},409);
  const records=(await db.prepare(`SELECT r.body,r.owner_id FROM mu_records r WHERE r.kind='events' AND (${goalEventScope})`).bind(user.id,solo.space_id,scope,scope).all<any>()).results;
  const occurrences=completeOccurrences(records.map(r=>({...JSON.parse(r.body),owner_id:r.owner_id})).filter(e=>g.space_id===scope||e.owner_id===user.id||e.shared),b.date,b.date);
  if(!occurrences)return availabilityUnavailable();
  if(occurrences.some(e=>e.start<b.end&&e.end>b.start))return reply({error:'این زمان با تقویم تداخل دارد.'},409);
  const newId=crypto.randomUUID();
  const batch=await db.batch([
   db.prepare("UPDATE mu_goal_sessions SET status='cancelled',revision=revision+1 WHERE id=? AND goal_id=? AND revision=? AND status='scheduled' AND EXISTS(SELECT 1 FROM mu_members WHERE user_id=? AND space_id=?) AND NOT EXISTS(SELECT 1 FROM mu_goal_sessions s JOIN mu_goals x ON x.id=s.goal_id WHERE s.id<>? AND s.date=? AND s.status='scheduled' AND (x.owner_id=? OR x.space_id=? OR x.owner_id IN (SELECT user_id FROM mu_members WHERE space_id=?)) AND s.start<? AND s.end>?) AND NOT EXISTS(SELECT 1 FROM mu_goal_sessions WHERE goal_id=? AND date=? AND start=?)").bind(session.id,g.id,b.revision,user.id,g.space_id,session.id,b.date,user.id,scope,g.space_id===scope?scope:'',b.end,b.start,g.id,b.date,b.start),
   db.prepare("INSERT INTO mu_goal_sessions(id,goal_id,date,start,end,status,source,created_by,created_at) SELECT ?,?,?,?,?, 'scheduled','suggested',?,? WHERE changes()=1").bind(newId,g.id,b.date,b.start,b.end,user.id,now)
  ]);
  if(!batch[0].meta.changes)return reply({error:errors.conflict},409);
  if(!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,session.id,'delete',Number(b.revision)+1);
  if(!googleOmitted(env))await queueGoalSessionGoogleSync(db,g.owner_id,newId,'upsert',1);
  return reply({ok:true,id:newId});
 }
 return reply({error:'عملیات پشتیبانی نشده.'},400);
}
