import { appOrigin, currentUser, reply } from '../multiuser-auth';
import { body, configured, type AdminEnv } from './auth';
import { dayMs } from './time';
import { featureEnabled, hasPremiumPreview } from './flags';

const features={calendar:1,personal_tasks:2,shared_tasks:4,smart_goals:8,quick_add:16,themes:32,pwa:64} as const;

export async function analyticsRequest(request:Request,env:AdminEnv,path:string) {
 if (!configured(env)) return reply({code:'unavailable'},404);
 const user=await currentUser(request.headers.get('Cookie') ?? '',env);
 if (!user) return reply({code:'unauthorized'},401);
 const db=env.DB;
 const privateBrowser=request.headers.get('Sec-GPC')==='1'||request.headers.get('DNT')==='1';
 const collection=await featureEnabled(env,'analytics');
 if (path==='/api/analytics/preferences' && request.method==='GET') {
  const row=await db.prepare('SELECT granted_at FROM ops_analytics_consent WHERE user_id=?').bind(user.id).first();
  return reply({enabled:Boolean(row),available:collection&&!privateBrowser,premiumPreview:await hasPremiumPreview(env,user.id)});
 }
 if (request.method!=='POST'||request.headers.get('Origin')!==appOrigin(env)||
  request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json') {
  return reply({code:'invalid_request'},403);
 }
 const data=await body(request);
 if (path==='/api/analytics/preferences') {
  if (typeof data.enabled!=='boolean') return reply({code:'invalid_request'},400);
  if (data.enabled) {
   if (!collection||privateBrowser) return reply({code:'unavailable'},403);
   await db.prepare('INSERT INTO ops_analytics_consent VALUES(?,?) ON CONFLICT(user_id) DO NOTHING').bind(user.id,Date.now()).run();
  } else {
   await db.batch([
    db.prepare('DELETE FROM ops_analytics_consent WHERE user_id=?').bind(user.id),
    db.prepare('DELETE FROM ops_activity WHERE user_id=?').bind(user.id),
    db.prepare('UPDATE ops_user_state SET last_active_at=NULL WHERE user_id=?').bind(user.id),
   ]);
  }
  return reply({enabled:data.enabled,available:collection&&!privateBrowser});
 }
 if (path!=='/api/analytics/activity') return reply({code:'not_found'},404);
 if (!collection||privateBrowser) return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 const event=data.feature;
 if (event!=='visit'&&(typeof event!=='string'||!Object.hasOwn(features,event))) return reply({code:'invalid_request'},400);
 const flag=event==='visit'?0:features[event as keyof typeof features];
 const day=Math.floor(Date.now()/dayMs);
 const prior=await db.prepare('SELECT features FROM ops_activity WHERE day=? AND user_id=?').bind(day,user.id).first<{features:number}>();
 if (prior&&(prior.features&flag)===flag) return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 await db.batch([
  db.prepare(`INSERT INTO ops_activity(day,user_id,features)
   SELECT ?,user_id,? FROM ops_analytics_consent WHERE user_id=?
   ON CONFLICT(day,user_id) DO UPDATE SET features=features|excluded.features
   WHERE (features&excluded.features)<>excluded.features`).bind(day,flag,user.id),
  db.prepare(`UPDATE ops_user_state SET last_active_at=? WHERE user_id=? AND changes()>0
   AND (last_active_at IS NULL OR last_active_at<?)`).bind(day*dayMs,user.id,day*dayMs),
 ]);
 return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
}

async function snapshotDay(db:D1Database,day:number,live:boolean) {
 const activeSince=(days:number)=>live?
  `(SELECT count(*) FROM ops_user_state WHERE COALESCE(last_active_at,0) BETWEEN (t.day-${days-1})*86400000 AND t.day*86400000)`:
  `(SELECT count(DISTINCT user_id) FROM ops_activity WHERE day BETWEEN t.day-${days-1} AND t.day)`;
 await db.prepare(`INSERT INTO ops_analytics_daily
 WITH target AS (SELECT ? AS day)
 SELECT t.day,
 count(CASE WHEN a.day=t.day THEN 1 END),
 ${activeSince(7)},${activeSince(30)},
 ${Object.values(features).map(flag=>`count(CASE WHEN a.day=t.day AND (a.features&${flag})<>0 THEN 1 END)`).join(',')},
 (SELECT count(*) FROM ops_user_state u JOIN ops_activity first ON first.user_id=u.user_id AND first.day=t.day-7
  WHERE COALESCE(u.registered_at,0)>=(t.day-7)*86400000 AND COALESCE(u.registered_at,0)<(t.day-6)*86400000),
 count(CASE WHEN a.day=t.day AND COALESCE(m.registered_at,0)>=(t.day-7)*86400000 AND COALESCE(m.registered_at,0)<(t.day-6)*86400000
  AND EXISTS(SELECT 1 FROM ops_activity first WHERE first.day=t.day-7 AND first.user_id=a.user_id) THEN 1 END)
 FROM target t LEFT JOIN ops_activity a ON a.day=t.day
 LEFT JOIN ops_user_state m ON m.user_id=a.user_id WHERE 1
 ON CONFLICT(day) DO UPDATE SET daily=excluded.daily,weekly=excluded.weekly,monthly=excluded.monthly,
 calendar=excluded.calendar,personal_tasks=excluded.personal_tasks,shared_tasks=excluded.shared_tasks,smart_goals=excluded.smart_goals,
 quick_add=excluded.quick_add,themes=excluded.themes,pwa=excluded.pwa,d7_cohort=excluded.d7_cohort,d7_returned=excluded.d7_returned`).bind(day).run();
}

export async function refreshAnalytics(db:D1Database,now=Date.now()) {
 const day=Math.floor(now/dayMs);
 await snapshotDay(db,day,true);
 if (now%dayMs<3600000 || !await db.prepare('SELECT 1 FROM ops_analytics_daily WHERE day=?').bind(day-1).first()) {
  await snapshotDay(db,day-1,false);
 }
}

export async function readAnalytics(db:D1Database,from:number,to:number) {
 const [daily,epoch]=await Promise.all([
  db.prepare('SELECT * FROM ops_analytics_daily WHERE day BETWEEN ? AND ? ORDER BY day').bind(from,to).all<{
   day:number;daily:number;weekly:number;monthly:number;d7_cohort:number;d7_returned:number;
  } & Record<keyof typeof features,number>>(),
  db.prepare("SELECT started_at FROM ops_collection WHERE name='activity'").first<{started_at:number}>(),
 ]);
 const first=epoch?Math.floor(epoch.started_at/dayMs):Infinity;
 const rows=daily.results.filter(row=>row.day>=first);
 const latest=rows.find(row=>row.day===to);
 const sum=Object.fromEntries(Object.keys(features).map(name=>[name,rows.length?
  rows.reduce((total,row)=>total+row[name as keyof typeof features],0):null]));
 return {
  active:latest?{daily:latest.daily,weekly:latest.day-6<first?null:latest.weekly,monthly:latest.day-29<first?null:latest.monthly}:null,
  adoption:sum,
  retention:rows.filter(row=>row.day-7>=first).map(row=>({day:row.day-7,value:row.d7_cohort>=5?row.d7_returned/row.d7_cohort:null})),
  daysObserved:rows.length,
 };
}

// Retention is independent of console sign-in. Older schemas have no operations data.
// Re-check the stored maintenance flag: regular panel flags default off without admin credentials.
export async function runOperationsRetention(env:AdminEnv,scheduledTime:number) {
 if (env.APP_ENV!=='staging'||env.AUTH_MODE!=='multiuser'||env.MAINTENANCE_MODE==='true'||
     Math.floor(scheduledTime/60000)%5!==0) return;
 const db=env.DB;
 const schema=await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN
  ('ops_activity','ops_analytics_daily','ops_registrations','ops_health_daily','ops_audit',
   'ops_sessions','ops_limits','ops_user_state','ops_flags')`).first<{n:number}>();
 if (schema?.n===0) return;
 if (schema?.n!==9) throw new Error('Incomplete operations schema');
 const maintenance=await db.prepare(`SELECT enabled FROM ops_flags
  WHERE name='maintenance' AND scope IN ('staging','global') ORDER BY scope='staging' DESC LIMIT 1`).first<{enabled:number}>();
 if (maintenance?.enabled===1) return;
 await purgeOperations(db);
}

export async function purgeOperations(db:D1Database,now=Date.now()) {
 const day=Math.floor(now/dayMs);
 const bounded=(table:string,field:string,value:number)=>db.prepare(
  `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${field}<? ORDER BY ${field} LIMIT 1000)`).bind(value);
 await db.batch([
  bounded('ops_activity','day',day-119),
  bounded('ops_analytics_daily','day',day-119),
  bounded('ops_registrations','day',day-364),
  bounded('ops_health_daily','day',day-89),
  // The D1 audit-retention trigger compares timestamps at whole-second precision.
  bounded('ops_audit','happened_at',Math.floor(now/1000)*1000-365*dayMs),
  bounded('ops_sessions','expires_at',now),
  bounded('ops_limits','expires_at',now),
  db.prepare(`UPDATE ops_user_state SET last_active_at=NULL WHERE user_id IN
   (SELECT user_id FROM ops_user_state WHERE COALESCE(last_active_at,0)>=1 AND COALESCE(last_active_at,0)<?
   ORDER BY COALESCE(last_active_at,0) LIMIT 1000)`).bind((day-119)*dayMs),
 ]);
}
