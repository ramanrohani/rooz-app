import {expandEvents} from './features';
import type {Event as CalendarEvent} from './calendar';
import {digest,type MultiEnv} from './multiuser-auth';
import {defaultPreferences} from './notifications';

const day=86400000;
const grace=15*60000;
type Source={source:string;revision:number;next_check:number;owner_id:string;space_id:string;kind:string;body:string};
type ReminderBody=CalendarEvent & {done?:boolean;remind_at?:string;reminder_count?:number;interval_minutes?:number};
const localDay=(t:number)=>new Date(t+12600000).toISOString().slice(0,10);
function dueTimes(kind:string,body:ReminderBody,now:number){
 if(kind==='personal_tasks'){
  if(body.done||!body.remind_at)return [];
  return Array.from({length:Math.min(32,body.reminder_count||0)},(_,i)=>Date.parse(body.remind_at!)+i*(body.interval_minutes||0)*60000);
 }
 if(!body.reminder_minutes||body.invitation_status==='declined')return [];
 const lead=body.reminder_minutes*60000;
 if(!body.repeat_rule||body.repeat_rule==='none'){
  if(body.excluded_occurrence_dates?.includes(body.date))return [];
  return [Date.parse(body.date+'T'+body.start+':00+03:30')-lead];
 }
 return expandEvents([body],localDay(now-grace+lead),localDay(now+8*day+lead))
 .map(e=>Date.parse(e.date+'T'+e.start+':00+03:30')-lead);
}
// Claim and insert in one D1 batch. Revalidate record revision, membership,
// suspension and channel/category preferences in the insertion statement.
export async function runNoticeSchedule(env:MultiEnv,now:number){
 if(env.NOTIFICATIONS_ENABLED!=='true')return;
 const db=env.DB;
 const rows=await db.prepare(`SELECT q.*,r.owner_id,r.space_id,r.kind,r.body FROM mu_notice_schedule q
 JOIN mu_records r ON r.id=q.source WHERE q.next_check<=? ORDER BY q.next_check,q.source LIMIT 24`).bind(now).all<Source>();
 for(const row of rows.results){
  const body:ReminderBody=JSON.parse(row.body),category=row.kind==='events'?'events':'tasks';
  const times=dueTimes(row.kind,body,now).filter(Number.isFinite);
  const recent=times.filter(t=>t<=now&&t>now-grace).sort((a,b)=>b-a)[0];
  const recurring=row.kind==='events'&&body.repeat_rule&&body.repeat_rule!=='none'&&(!body.repeat_until||body.repeat_until>=localDay(now));
  const next=Math.min(...times.filter(t=>t>now),recurring?now+7*day:Number.MAX_SAFE_INTEGER);
  const statements=[];
  if(recent!==undefined){
   const key=await digest(JSON.stringify([row.source,recent]));
   statements.push(db.prepare(`INSERT OR IGNORE INTO mu_notices(id,user_id,category,source,space,created,expires,in_app)
    SELECT ?||':'||u.id,u.id,?,q.source,r.space_id,?,?,COALESCE(json_extract(p.settings,'$.inApp'),1) FROM mu_notice_schedule q JOIN mu_records r ON r.id=q.source
    JOIN mu_spaces s ON s.id=r.space_id AND s.active=1 JOIN mu_members m ON m.space_id=r.space_id
    JOIN mu_users u ON u.id=m.user_id AND u.verified=1 LEFT JOIN ops_user_state a ON a.user_id=u.id
    LEFT JOIN mu_notice_preferences p ON p.user_id=u.id WHERE q.source=? AND q.revision=? AND q.next_check=?
    AND (m.user_id=r.owner_id OR (r.kind='events' AND json_extract(r.body,'$.shared') AND json_extract(r.body,'$.invitation_status')='accepted'))
    AND COALESCE(a.suspended,0)=0 AND NOT EXISTS(SELECT 1 FROM mu_account_deletions d WHERE d.user_id=u.id OR d.user_id=r.owner_id)
    AND (COALESCE(json_extract(p.settings,'$.inApp'),1)=1 OR json_extract(p.settings,'$.push')=1) AND EXISTS(SELECT 1 FROM json_each(COALESCE(json_extract(p.settings,'$.categories'),?)) WHERE value=?)`)
    .bind(key,category,recent,now+30*day,row.source,row.revision,row.next_check,JSON.stringify(defaultPreferences.categories),category));
  }
  statements.push(db.prepare('UPDATE mu_notice_schedule SET next_check=? WHERE source=? AND revision=? AND next_check=?').bind(next,row.source,row.revision,row.next_check));
  await db.batch(statements);
 }
 await db.prepare('DELETE FROM mu_notices WHERE id IN (SELECT id FROM mu_notices WHERE expires<=? ORDER BY expires LIMIT 100)').bind(now).run();
}
