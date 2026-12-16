import {activeCycleSql} from './cycle-processing';
import {cycleMilestones,type CycleLog,type CycleSettings} from './period-cycle';
import {noticePreferences} from './notifications';
import type {MultiEnv} from './multiuser-auth';

const day=86400000;
function localDay(now:number,zone:string){
 return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export async function insertPersonalDigests(env:MultiEnv,now:number){
 const db=env.DB;
 const {results}=await db.prepare(`SELECT p.user_id,p.next_digest_check FROM mu_notice_preferences p JOIN mu_users u
  ON u.id=p.user_id AND u.verified=1 LEFT JOIN ops_user_state a ON a.user_id=u.id
  WHERE p.next_digest_check<=? AND COALESCE(a.suspended,0)=0
  AND (json_extract(p.settings,'$.inApp')=1 OR json_extract(p.settings,'$.push')=1)
  AND EXISTS(SELECT 1 FROM json_each(p.settings,'$.categories') WHERE value IN ('cycle','summaries'))
  AND NOT EXISTS(SELECT 1 FROM mu_account_deletions d WHERE d.user_id=u.id)
  ORDER BY p.next_digest_check,p.user_id LIMIT 12`).bind(now).all<{user_id:string;next_digest_check:number}>();
 for(const {user_id:user,next_digest_check:next} of results){
  const preferences=await noticePreferences(db,user);
  const local=localDay(now,preferences.timezone);
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:preferences.timezone,hour:'2-digit',hourCycle:'h23'}).format(now);
  const work=[];
  if(clock==='08'&&!await env.DELETION_ACCESS_GUARD?.(user)){
   function notice(key:string,category:'cycle'|'summaries',predicate:string,args:(string|number)[]){
    return db.prepare(`INSERT OR IGNORE INTO mu_notices(id,user_id,category,created,expires,in_app)
    SELECT ?,p.user_id,?,?,?,json_extract(p.settings,'$.inApp') FROM mu_notice_preferences p
    WHERE p.user_id=? AND p.next_digest_check=? AND
    EXISTS(SELECT 1 FROM json_each(p.settings,'$.categories') WHERE value=?) AND (${predicate})`)
    .bind(key,category,now,now+30*day,user,next,category,...args);
   }
   if(preferences.categories.includes('summaries')){
    const weekly=new Date(local+'T12:00Z').getUTCDay()===6;
    work.push(notice('summary:'+user+':'+local,'summaries',`EXISTS(SELECT 1 FROM mu_notices n
     WHERE n.user_id=p.user_id AND n.hidden=0 AND n.in_app=1 AND n.seen IS NULL AND n.created>=?
     AND n.category IN ('events','tasks','goals','anniversaries') AND (n.space IS NULL OR EXISTS(
      SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id AND s.active=1 WHERE m.space_id=n.space AND m.user_id=n.user_id)))`,
     [now-(weekly?7:1)*day]));
   }
   if(preferences.categories.includes('cycle')){
    const settings=await db.prepare(`SELECT s.* FROM mu_cycle_settings s JOIN mu_private_preferences p ON p.user_id=s.user_id
     WHERE s.user_id=? AND s.enabled=1 AND p.gender='female' AND ${activeCycleSql('s.user_id')}`).bind(user).first<CycleSettings>();
    if(settings){
     const {results:logs}=await db.prepare('SELECT id,start_date,end_date,start_only FROM mu_period_cycles WHERE user_id=? ORDER BY start_date DESC LIMIT 120').bind(user).all<CycleLog>();
     for(const m of cycleMilestones(logs,settings,local).filter(m=>m.days===1&&(m.kind==='period'||m.kind==='pms'))){
      work.push(notice('private:'+crypto.randomUUID(),'cycle',`${activeCycleSql('p.user_id')} AND EXISTS(SELECT 1 FROM mu_cycle_settings WHERE user_id=p.user_id AND enabled=1)
       AND NOT EXISTS(SELECT 1 FROM mu_notices WHERE user_id=p.user_id AND category='cycle' AND created>=?)`,[now-20*3600000]));
     }
    }
   }
  }
  work.push(db.prepare('UPDATE mu_notice_preferences SET next_digest_check=? WHERE user_id=? AND next_digest_check=?').bind(now+30*60000,user,next));
  await db.batch(work);
 }
}
