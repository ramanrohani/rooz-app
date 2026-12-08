import { json, problem } from './auth';

import { dayMs } from './time';
import { readAnalytics } from './analytics';
function isoDay(value:string|null) {
 if (!value || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
 const parsed=Date.parse(value);
 return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===value?parsed/dayMs:NaN;
}
export function range(url:URL,now=Date.now()) {
 const today=Math.floor(now/dayMs);
 const preset=url.searchParams.get('range') ?? '30';
 if (preset==='custom') {
  const from=isoDay(url.searchParams.get('from')), to=isoDay(url.searchParams.get('to'));
  return from<=to&&to<=today&&to-from<90?{from,to,today}:null;
 }
 const presets:Record<string,number>={today:1,'7':7,'30':30,'90':90};
 const days=Object.hasOwn(presets,preset)?presets[preset]:0;
 return days?{from:today-days+1,to:today,today}:null;
}

export async function refreshPopulation(db:D1Database,now=Date.now()) {
 await db.prepare(`INSERT INTO ops_population(id,measured_at,total,verified,couple,telegram,google)
  SELECT 1,?,(SELECT count(*) FROM mu_users),(SELECT COALESCE(SUM(verified),0) FROM mu_users),
  (SELECT count(*) FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.kind='couple' AND s.active=1),
  (SELECT count(*) FROM mu_telegram WHERE chat_id IS NOT NULL),
  (SELECT count(*) FROM mu_gcal_connections WHERE status='connected')
  ON CONFLICT(id) DO UPDATE SET measured_at=excluded.measured_at,total=excluded.total,verified=excluded.verified,
  couple=excluded.couple,telegram=excluded.telegram,google=excluded.google`).bind(now).run();
}

export async function dashboard(db:D1Database,url:URL) {
 const dates=range(url);
 if (!dates) return problem('invalid_date_range',400);
 const {from,to,today}=dates;
 const monthStart=Date.parse(new Date(today*dayMs).toISOString().slice(0,7)+'-01')/dayMs;
 const weekday=new Date(today*dayMs).getUTCDay();
 const weekStart=today-((weekday+6)%7);
 const [population,epoch,daily,pending,analytics,health]=await Promise.all([
  db.prepare('SELECT measured_at,total,verified,total-couple AS solo,couple,telegram,google FROM ops_population WHERE id=1').first(),
  db.prepare("SELECT started_at FROM ops_collection WHERE name='registrations'").first<{started_at:number}>(),
  db.prepare('SELECT day,registrations FROM ops_registrations WHERE day BETWEEN ? AND ? ORDER BY day')
   .bind(Math.min(from,monthStart,weekStart),today).all<{day:number;registrations:number}>(),
  db.prepare(`SELECT count(*) AS pending, COALESCE(SUM(status='new'),0) AS unread FROM mu_feedback_reports
   WHERE status IN ('new','in_review','needs_info','in_progress') AND expires_at>?`).bind(Date.now()).first(),
  readAnalytics(db,from,to),
  db.prepare("SELECT sum(failures) AS errors FROM ops_health_daily WHERE service='application_errors' AND day BETWEEN ? AND ?")
   .bind(from,to).first(),
 ]);
 const firstDay=epoch?Math.floor(epoch.started_at/dayMs):Infinity;
 const values=new Map(daily.results.map(row=>[row.day,row.registrations]));
 function since(start:number) {
  return start<firstDay?null:daily.results.filter(row=>row.day>=start).reduce((total,row)=>total+row.registrations,0);
 }
 return json({
  range:dates,population,pending,analytics,health,
  registered:{today:since(today),week:since(weekStart),month:since(monthStart),startedAt:epoch?.started_at ?? null},
  growth:Array.from({length:to-from+1},(_,index)=>{
   const day=from+index;
   return {day,value:day<firstDay?null:values.get(day) ?? 0};
  }),
 });
}
