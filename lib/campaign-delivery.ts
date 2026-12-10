import {audienceFilter,audienceTables,campaignCategory,campaignsEnabled,type CampaignContent} from './campaigns';
import type {MultiEnv} from './multiuser-auth';

type Campaign={id:string;cursor:string;state:string;content:string;expires:number};
export async function publishCampaignBatch(env:MultiEnv,now:number){
 if(!campaignsEnabled(env))return;
 const db=env.DB;
 await db.prepare(`UPDATE ops_campaigns SET state='expired' WHERE id IN (SELECT id FROM ops_campaigns
  WHERE state IN ('scheduled','publishing','published','completed') AND expires<=? LIMIT 20)`).bind(now).run();
 await db.prepare(`UPDATE ops_campaigns SET state='completed' WHERE id IN (SELECT c.id FROM ops_campaigns c
  WHERE c.state='published' AND NOT EXISTS(SELECT 1 FROM mu_notices n JOIN mu_push_jobs j ON j.notice=n.id
   WHERE n.campaign=c.id AND j.status IN ('pending','claimed')) LIMIT 20)`).run();
 const c=await db.prepare(`SELECT id,cursor,state,content,expires FROM ops_campaigns
  WHERE state IN ('scheduled','publishing') AND publish_at<=? AND expires>? ORDER BY publish_at,id LIMIT 1`).bind(now,now).first<Campaign>();
 if(!c)return;
 const content:CampaignContent=JSON.parse(c.content);
 const normalized={...content,channels:content.channels.filter(channel=>channel!=='push'||env.WEB_PUSH_ENABLED==='true')};
 const filter=audienceFilter(normalized,now);
 // Advance across account IDs even when preferences exclude every account in the batch.
 const {results}=await db.prepare('SELECT id FROM mu_users WHERE id>? ORDER BY id LIMIT 40').bind(c.cursor).all<{id:string}>();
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
  db.prepare(`INSERT OR IGNORE INTO ops_campaign_recipients(campaign,user_id,notice)
   SELECT c.id,n.user_id,n.id FROM ops_campaigns c JOIN mu_notices n ON n.campaign=c.id
   WHERE ${exact} AND n.user_id IN (SELECT value FROM json_each(?))`).bind(c.id,c.cursor,c.state,now,ids),
  db.prepare(`UPDATE ops_campaigns AS c SET cursor=?,state=? WHERE ${exact}`)
   .bind(last,results.length===40?'publishing':'published',c.id,c.cursor,c.state,now)
 ]);
}
