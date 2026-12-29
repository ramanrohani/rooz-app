import {markLimit,validMarkDate,type DayMark} from './campaigns';
import {reply} from './multiuser-auth';

const solo=`SELECT m.space_id FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id
 WHERE m.user_id=? AND m.kind='solo' AND s.kind='solo' AND s.active=1`;

// Only the signed-in owner's active solo space; one calendar grid (at most 42 days).
export async function listDayMarks(db:D1Database,user:string,from:string|null){
 if(!validMarkDate(from))return reply({},400);
 const {results}=await db.prepare(`SELECT json_extract(body,'$.date') AS date,json_extract(body,'$.kind') AS kind,
  json_extract(body,'$.fa') AS fa,json_extract(body,'$.en') AS en FROM mu_records
  WHERE space_id=(${solo}) AND owner_id=? AND kind='calendar_mark'
  AND json_extract(body,'$.date')>=? AND json_extract(body,'$.date')<date(?,'+42 days')
  ORDER BY date, json_extract(body,'$.kind')`).bind(user,user,from,from).all();
 return reply({marks:results});
}

type Change={action:'accept_marks';id:string;dates:string[]}|({action:'remove_mark'}&DayMark);
export async function updateDayMarks(db:D1Database,user:string,body:Change){
 if(body.action==='remove_mark'){
  if(!validMarkDate(body.date)||!['holiday','occasion'].includes(body.kind))return reply({},400);
  await db.prepare(`DELETE FROM mu_records WHERE space_id=(${solo}) AND owner_id=? AND kind='calendar_mark'
   AND id=?`).bind(user,user,`calendar-mark:${user}:${body.kind}:${body.date}`).run();
  return reply({ok:true});
 }
 const {id,dates}=body;
 if(typeof id!=='string'||!id||id.length>64||!Array.isArray(dates)||!dates.length||dates.length>markLimit||
  !dates.every(validMarkDate)||new Set(dates).size!==dates.length)return reply({},400);
 const now=Date.now(),selected=JSON.stringify(dates);
 // One receipt per offer, one private mark per user/day/kind. The recipient may select
 // a subset only; kind and display titles come from the reviewed content, not the client.
 const accept=db.prepare(`UPDATE ops_campaign_recipients AS r SET state='accepted',viewed=COALESCE(viewed,?)
  WHERE r.campaign=? AND r.user_id=? AND r.state='offered' AND r.event_id IS NULL
  AND EXISTS(${solo})
  AND NOT EXISTS(SELECT 1 FROM ops_user_state a WHERE a.user_id=r.user_id AND a.suspended=1)
  AND NOT EXISTS(SELECT 1 FROM mu_account_deletions d WHERE d.user_id=r.user_id)
  AND EXISTS(SELECT 1 FROM ops_campaigns c JOIN mu_notices n ON n.campaign=c.id
   WHERE c.id=r.campaign AND n.id=r.notice AND n.user_id=r.user_id AND n.category='suggestions'
   AND n.in_app=1 AND n.hidden=0 AND n.expires>? AND c.expires>? AND c.publish_at<=?
   AND c.state IN ('publishing','published','completed','failed') AND json_extract(c.content,'$.type')='date_marks'
   AND (SELECT COUNT(*) FROM json_each(c.content,'$.marks') m
    WHERE json_extract(m.value,'$.date') IN (SELECT value FROM json_each(?)))=?)`)
  .bind(now,id,user,user,now,now,now,selected,dates.length);
 // D1 batches are transactional. changes() ties this insert to the immediately preceding
 // transition; delayed retries never re-create a mark that the user has since removed.
 const add=db.prepare(`INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated)
  SELECT 'calendar-mark:'||?||':'||json_extract(m.value,'$.kind')||':'||json_extract(m.value,'$.date'),
   (${solo}),?,'calendar_mark',
   json_object('date',json_extract(m.value,'$.date'),'kind',json_extract(m.value,'$.kind'),
    'fa',json_extract(c.content,'$.fa.title'),'en',json_extract(c.content,'$.en.title')),?
  FROM ops_campaigns c,json_each(c.content,'$.marks') m
  WHERE c.id=? AND changes()=1 AND json_extract(m.value,'$.date') IN (SELECT value FROM json_each(?))
  ON CONFLICT(id) DO NOTHING`).bind(user,user,user,now,id,selected);
 const seen=db.prepare(`UPDATE mu_notices SET seen=COALESCE(seen,?) WHERE campaign=? AND user_id=?
  AND EXISTS(SELECT 1 FROM ops_campaign_recipients r WHERE r.notice=mu_notices.id AND r.state='accepted' AND r.event_id IS NULL)`)
  .bind(now,id,user);
 const [receipt]=await db.batch([accept,add,seen]);
 if(receipt.meta.changes)return reply({ok:true});
 const accepted=await db.prepare(`SELECT 1 FROM ops_campaign_recipients r JOIN ops_campaigns c ON r.campaign=c.id
  WHERE r.campaign=? AND r.user_id=? AND r.state='accepted' AND r.event_id IS NULL
  AND json_extract(c.content,'$.type')='date_marks'`).bind(id,user).first();
 return accepted?reply({ok:true,alreadyResponded:true}):reply({error:'offer_unavailable'},409);
}
