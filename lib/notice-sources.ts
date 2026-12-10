import {nextMilestone,type Milestone} from './features';
import {parse} from './calendar';
import {reminderDay,tehranInstant} from './event-reminders';
import {defaultPreferences} from './notifications';

export function milestoneDue(body:Milestone,now:number){
 const result=nextMilestone(body,parse(reminderDay(now-900000)));
 return result?tehranInstant(result.date,'08:00'):undefined;
}

export async function insertGoalNotices(db:D1Database,now:number){
 const format=(t:number)=>new Date(t+12600000).toISOString();
 const earliest=format(now),latest=format(now+900000);
 // The existing day/start index bounds the scan. Unique IDs make the minute
 // window resumable across invocations and exclude simultaneous claims.
 await db.prepare(`INSERT OR IGNORE INTO mu_notices(id,user_id,category,space,goal_session,created,expires,in_app)
 SELECT 'goal:'||s.id||':'||s.date||':'||s.start||':'||u.id,u.id,'goals',g.space_id,s.id,?,?,COALESCE(json_extract(p.settings,'$.inApp'),1)
 FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id AND g.status='active' AND g.reminders=1
 JOIN mu_spaces sp ON sp.id=g.space_id AND sp.active=1 JOIN mu_members m ON m.space_id=sp.id
 JOIN mu_users u ON u.id=m.user_id AND u.verified=1 LEFT JOIN ops_user_state a ON a.user_id=u.id
 LEFT JOIN mu_notice_preferences p ON p.user_id=u.id
 WHERE s.date BETWEEN ? AND ? AND (s.date>? OR s.start>?) AND (s.date<? OR s.start<=?)
 AND s.status='scheduled' AND COALESCE(a.suspended,0)=0
 AND NOT EXISTS(SELECT 1 FROM mu_account_deletions z WHERE z.user_id IN(u.id,g.owner_id))
 AND (COALESCE(json_extract(p.settings,'$.inApp'),1)=1 OR json_extract(p.settings,'$.push')=1)
 AND EXISTS(SELECT 1 FROM json_each(COALESCE(json_extract(p.settings,'$.categories'),?)) WHERE value='goals')
 AND NOT EXISTS(SELECT 1 FROM mu_notices n WHERE n.id='goal:'||s.id||':'||s.date||':'||s.start||':'||u.id)
 ORDER BY s.date,s.start,s.id,u.id LIMIT 48`).bind(now,now+30*86400000,earliest.slice(0,10),latest.slice(0,10),
 earliest.slice(0,10),earliest.slice(11,16),latest.slice(0,10),latest.slice(11,16),JSON.stringify(defaultPreferences.categories)).run();
}
