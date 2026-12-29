import {telegramOmitted} from './staging-integration-mode';
import {appOrigin,type MultiEnv} from './multiuser-auth';
import {campaignCategory,campaignsEnabled,type CampaignContent} from './campaigns';
import {telegramNoticePolicy} from './notifications';
import {sendTelegramCampaign} from './multiuser-telegram';

type Candidate={campaign:string;user_id:string;content:string;chat_id:string|null;language:string|null;active:number};
export async function sendCampaignTelegram(env:MultiEnv,now:number){
 if(telegramOmitted(env))return;
 if(!campaignsEnabled(env)||env.CAMPAIGN_TELEGRAM_ENABLED!=='true'||!env.TELEGRAM_BOT_TOKEN)return;
 const db=env.DB;
 await db.prepare(`UPDATE ops_campaign_recipients SET telegram_status='ambiguous' WHERE rowid IN(
  SELECT rowid FROM ops_campaign_recipients WHERE telegram_status='claimed' AND telegram_claimed<? LIMIT 20)`).bind(now-120000).run();
 const {results}=await db.prepare(`SELECT r.campaign,r.user_id,c.content,t.chat_id,json_extract(p.settings,'$.language') AS language,
  (c.state IN ('publishing','published') AND c.expires>?) AS active
  FROM ops_campaign_recipients r JOIN ops_campaigns c ON c.id=r.campaign
  LEFT JOIN mu_telegram t ON t.user_id=r.user_id LEFT JOIN mu_notice_preferences p ON p.user_id=r.user_id
  WHERE r.telegram_status='pending' ORDER BY r.campaign,r.user_id LIMIT 6`).bind(now).all<Candidate>();
 for(const r of results){
  const content:CampaignContent=JSON.parse(r.content);
  const optedIn=r.active&&r.chat_id&&(await telegramNoticePolicy(env,r.user_id,campaignCategory(content),now)).allow;
  const claim=await db.prepare(`UPDATE ops_campaign_recipients SET telegram_status=?,telegram_claimed=?
   WHERE campaign=? AND user_id=? AND telegram_status='pending'`).bind(optedIn?'claimed':'skipped',now,r.campaign,r.user_id).run();
  if(!claim.meta.changes||!optedIn||!r.chat_id)continue;
  const live=await db.prepare(`SELECT 1 FROM ops_campaigns c JOIN mu_telegram t ON t.user_id=? AND t.chat_id=?
   WHERE c.id=? AND c.state IN ('published','publishing') AND c.expires>?`).bind(r.user_id,r.chat_id,r.campaign,now).first();
  let status='skipped';
  if(live){
   const text=r.language==='en'?content.en:content.fa;
   const action=content.action||(content.type==='suggestion'?'/?notifications=1':'');
   const body=text.title+'\n'+text.message+(action?'\n'+new URL(action,appOrigin(env)).href:'');
   try{await sendTelegramCampaign(env,r.chat_id,body);status='accepted'}
   catch(error){status=error instanceof Error&&/^TELEGRAM_API_4\d\d$/.test(error.message)?'failed':'ambiguous'}
  }
  await db.prepare("UPDATE ops_campaign_recipients SET telegram_status=? WHERE campaign=? AND user_id=? AND telegram_status='claimed'")
   .bind(status,r.campaign,r.user_id).run();
 }
}
