import {availableCampaignChannels,audienceFilter,audienceTables,campaignCategory,campaignsEnabled,type CampaignContent} from './campaigns';
import type {MultiEnv} from './multiuser-auth';

type Campaign={id:string;cursor:string;state:string;content:string;expires:number};
export async function publishCampaignBatch(env:MultiEnv,now:number){
 if(!campaignsEnabled(env))return;
 const db=env.DB;
 await db.prepare(`UPDATE ops_campaigns SET state='expired' WHERE id IN (SELECT id FROM ops_campaigns
  WHERE state IN ('scheduled','publishing','published','completed') AND expires<=? LIMIT 20)`).bind(now).run();
 await db.prepare(`UPDATE ops_campaigns AS campaign SET state=CASE WHEN
  EXISTS(SELECT 1 FROM ops_campaign_recipients r WHERE r.campaign=campaign.id AND r.telegram_status IN ('failed','ambiguous'))
  OR EXISTS(SELECT 1 FROM mu_notices n JOIN mu_push_jobs j ON j.notice=n.id WHERE n.campaign=campaign.id AND j.status IN ('failed','ambiguous'))
  THEN 'failed' ELSE 'completed' END WHERE id IN (SELECT c.id FROM ops_campaigns c
  WHERE c.state='published' AND NOT EXISTS(SELECT 1 FROM ops_campaign_recipients r WHERE r.campaign=c.id AND r.telegram_status IN ('pending','claimed'))
  AND NOT EXISTS(SELECT 1 FROM mu_notices n JOIN mu_push_jobs j ON j.notice=n.id
   WHERE n.campaign=c.id AND j.status IN ('pending','claimed')) LIMIT 20)`).run();
 await db.prepare(`DELETE FROM ops_campaign_images WHERE campaign IN (SELECT i.campaign FROM ops_campaign_images i
  JOIN ops_campaigns c ON c.id=i.campaign WHERE c.state='expired' AND c.expires<? LIMIT 10)`).bind(now-30*86400000).run();
 const c=await db.prepare(`SELECT id,cursor,state,content,expires FROM ops_campaigns
  WHERE state IN ('scheduled','publishing') AND publish_at<=? AND expires>? ORDER BY publish_at,id LIMIT 1`).bind(now,now).first<Campaign>();
 if(!c)return;
 const content:CampaignContent=JSON.parse(c.content);
 const normalized=availableCampaignChannels(content,env);
 const filter=audienceFilter(normalized,now);
 // Advance across account IDs even when preferences exclude every account in the batch.
 const cursorSet=content.audience==='selected'?' AND id IN (SELECT value FROM json_each(?))':'';
 const {results}=await db.prepare('SELECT id FROM mu_users WHERE id>?'+cursorSet+' ORDER BY id LIMIT 40')
  .bind(c.cursor,...(cursorSet?[JSON.stringify(content.users)]:[])).all<{id:string}>();
 const last=results.at(-1)?.id??c.cursor;
 const ids=JSON.stringify(results.map(r=>r.id));
 const exact="c.id=? AND c.cursor=? AND c.state=? AND c.expires>?";
 const noticeId="'campaign:'||c.id||':'||u.id";
 await db.batch([
  db.prepare(`INSERT OR IGNORE INTO mu_notices(id,user_id,category,created,expires,in_app,campaign,push_allowed)
   SELECT ${noticeId},u.id,?,?,c.expires,? AND COALESCE(json_extract(p.settings,'$.inApp'),1),c.id,?
   ${audienceTables} JOIN ops_campaigns c ON ${exact}
   WHERE u.id IN (SELECT value FROM json_each(?)) AND ${filter.sql}`)
   .bind(campaignCategory(content),now,+normalized.channels.includes('inApp'),+normalized.channels.includes('push'),c.id,c.cursor,c.state,now,ids,...filter.args),
  db.prepare(`INSERT OR IGNORE INTO ops_campaign_recipients(campaign,user_id,notice,telegram_status)
   SELECT c.id,n.user_id,n.id,CASE WHEN ? AND json_extract(p.settings,'$.telegram')=1 AND t.chat_id IS NOT NULL THEN 'pending' END
   FROM ops_campaigns c JOIN mu_notices n ON n.campaign=c.id LEFT JOIN mu_notice_preferences p ON p.user_id=n.user_id
   LEFT JOIN mu_telegram t ON t.user_id=n.user_id
   WHERE ${exact} AND n.user_id IN (SELECT value FROM json_each(?))`).bind(+normalized.channels.includes('telegram'),c.id,c.cursor,c.state,now,ids),
  db.prepare(`UPDATE ops_campaigns AS c SET cursor=?,state=? WHERE ${exact}`)
   .bind(last,results.length===40?'publishing':'published',c.id,c.cursor,c.state,now)
 ]);
}
