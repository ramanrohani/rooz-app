import {telegramOmitted} from '../staging-integration-mode';
import {decodeCampaignImage,imageResponse} from '../campaign-image';
import {availableCampaignChannels,audienceFilter,audienceTables,campaignContent,campaignsEnabled} from '../campaigns';
import {rateLimit,readBody} from '../multiuser-auth';
import {activeActor,activeActorArgs,audit,can,denied,json,problem,recent,type Actor,type AdminEnv,type Capability} from './auth';

type Row={id:string;name:string;content:string;state:string;publish_at:number;expires:number;revision:number;estimate:number};
const parseRow=(row:Row)=>({...row,content:JSON.parse(row.content)});
const actionCaps:Record<string,Capability>={save:'campaign_edit',duplicate:'campaign_edit',preview:'campaign_edit',publish:'campaign_publish',
 test:'campaign_publish',cancel:'campaign_cancel',archive:'campaign_cancel',analytics:'campaign_analytics',image:'campaign_edit'};

export async function campaignRequest(req:Request,env:AdminEnv,actor:Actor){
 if(!campaignsEnabled(env))return problem('not_found',404);
 if(!can(actor.role,'campaign_view'))return denied(req,env,actor,'campaign_view');
 const db=env.DB,now=Date.now();
 if(req.method==='GET'){
  const image=new URL(req.url).searchParams.get('image');
  if(image)return imageResponse(await db.prepare('SELECT mime,data FROM ops_campaign_images WHERE campaign=?').bind(image).first<{mime:string;data:ArrayBuffer}>());
  const {results}=await db.prepare('SELECT id,name,content,state,revision,publish_at,expires,estimate,archived,EXISTS(SELECT 1 FROM ops_campaign_images i WHERE i.campaign=ops_campaigns.id) AS hasImage FROM ops_campaigns ORDER BY archived,created DESC LIMIT 100').all<Row>();
  return json({campaigns:results.map(parseRow),edit:can(actor.role,'campaign_edit'),publish:can(actor.role,'campaign_publish'),cancel:can(actor.role,'campaign_cancel'),analytics:can(actor.role,'campaign_analytics')});
 }
 if(req.method!=='POST')return problem('method_not_allowed',405);
 if(!await rateLimit(env,'campaign-admin:'+actor.id,60,60000))return problem('rate_limited',429);
 const body=await readBody(req,185000),action=body?.action;
 if(typeof action!=='string'||!Object.hasOwn(actionCaps,action))return problem('invalid_action',400);
 if(!can(actor.role,actionCaps[action]))return denied(req,env,actor,actionCaps[action]);
 const source=typeof body.id==='string'&&body.id.length<=64?await db.prepare('SELECT * FROM ops_campaigns WHERE id=?').bind(body.id).first<Row>():null;
 if(action==='image'){
  if(!source||source.state!=='draft'||source.revision!==body.revision)return problem('campaign_conflict',409);
  const image=body.image===null?null:await decodeCampaignImage(body.image);
  if(body.image!==null&&!image)return problem('invalid_image',400);
  const change=image?db.prepare(`INSERT INTO ops_campaign_images(campaign,mime,data)
   SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM ops_campaigns WHERE id=? AND state='draft' AND revision=?)
   ON CONFLICT(campaign) DO UPDATE SET mime=excluded.mime,data=excluded.data`)
   .bind(source.id,image.mimeType,image.cleanBytes,source.id,source.revision):
   db.prepare(`DELETE FROM ops_campaign_images WHERE campaign=? AND EXISTS(
    SELECT 1 FROM ops_campaigns WHERE id=? AND state='draft' AND revision=?)`).bind(source.id,source.id,source.revision);
  const [changed,bumped]=await db.batch([change,db.prepare('UPDATE ops_campaigns SET revision=revision+1,updated=? WHERE id=? AND changes()>0').bind(now,source.id),
   audit(db,actor.id,'campaign_image',source.id,'ok',true)]);
  if(changed.meta.changes&&bumped.meta.changes)return json({ok:true});
  if(body.image===null&&!changed.meta.changes&&await db.prepare("SELECT 1 FROM ops_campaigns WHERE id=? AND state='draft' AND revision=?").bind(source.id,source.revision).first())return json({ok:true});
  return problem('campaign_conflict',409);
 }
 if(action==='analytics'){
  if(!source)return problem('not_found',404);
  const metrics=await db.prepare(`SELECT COUNT(*) AS recipients,COUNT(r.viewed) AS views,COUNT(CASE WHEN r.state='accepted' THEN 1 END) AS accepted,
   COUNT(CASE WHEN r.state='dismissed' THEN 1 END) AS dismissed,COUNT(CASE WHEN n.in_app=1 THEN 1 END) AS in_app
   FROM ops_campaign_recipients r LEFT JOIN mu_notices n ON n.id=r.notice WHERE r.campaign=?`).bind(source.id).first();
  const providers=await db.prepare("SELECT j.status,COUNT(*) AS requests FROM mu_push_jobs j JOIN mu_notices n ON n.id=j.notice WHERE n.campaign=? GROUP BY j.status").bind(source.id).all();
  const telegram=await db.prepare('SELECT telegram_status AS status,COUNT(*) AS requests FROM ops_campaign_recipients WHERE campaign=? AND telegram_status IS NOT NULL GROUP BY telegram_status').bind(source.id).all();
  return json({metrics,providers:providers.results,telegram:telegram.results});
 }
 if(action==='cancel'||action==='archive'){
  if(!recent(actor))return problem('reauthentication_required',403);
  if(!source||body.confirm!==true)return problem('confirmation_required',403);
  const change=action==='cancel'
   ?"UPDATE ops_campaigns SET state='cancelled',revision=revision+1,updated=? WHERE id=? AND state IN ('scheduled','publishing','published','completed')"
   :"UPDATE ops_campaigns SET archived=1,revision=revision+1,updated=? WHERE id=? AND state IN ('completed','cancelled','expired','failed','published')";
  const updated=await db.batch([db.prepare(change+' AND '+activeActor).bind(now,source.id,...activeActorArgs(actor)),audit(db,actor.id,'campaign_'+action,source.id,'ok',true)]);
  return updated[0].meta.changes?json({ok:true}):problem('campaign_conflict',409);
 }
 const content=action==='save'||action==='preview'?campaignContent(body.content):source&&campaignContent(JSON.parse(source.content));
 if(!content)return problem('invalid_campaign',400);
 if(telegramOmitted(env)&&content.channels.includes('telegram'))return problem('STAGING_LIMITED_TELEGRAM_DEFERRED',503);
 const filtered=availableCampaignChannels(content,env);
 const filter=audienceFilter(filtered,now);
 const audience=async()=>Number((await db.prepare('SELECT COUNT(*) AS n '+audienceTables+' WHERE '+filter.sql).bind(...filter.args).first<{n:number}>())?.n||0);
 if(action==='preview')return json({estimate:await audience(),content:filtered});
 if(action==='publish'||action==='test'){
  if(!recent(actor))return problem('reauthentication_required',403);
  if(!source||body.confirm!==true)return problem('confirmation_required',403);
  if(source.state!=='draft'||body.revision!==source.revision||source.expires<=now)return problem('campaign_conflict',409);
  if(action==='test'){
   const user=env.CAMPAIGN_TEST_USER_ID;
   if(!user)return problem('test_account_missing',409);
   const id=crypto.randomUUID();
   const test={...content,audience:'selected',users:[user]};
   const result=await db.batch([db.prepare(`INSERT INTO ops_campaigns(id,name,content,state,created,updated,publish_at,expires,estimate)
    SELECT ?,?,?,'scheduled',?,?,?,?,1 WHERE ${activeActor}`).bind(id,'Test · '+source.name,JSON.stringify(test),now,now,now,now+3600000,...activeActorArgs(actor)),
    audit(db,actor.id,'campaign_test',id,'ok',true)]);
   return result[0].meta.changes?json({id}):problem('campaign_conflict',409);
  }
  const estimate=await audience();
  if(estimate!==body.estimate||!estimate)return problem('audience_changed',409);
  if(!await rateLimit(env,'campaign-publish:'+actor.id,4,3600000))return problem('rate_limited',429);
  const result=await db.batch([db.prepare(`UPDATE ops_campaigns SET state='scheduled',revision=revision+1,estimate=?,updated=?
    WHERE id=? AND state='draft' AND revision=? AND ${activeActor}`).bind(estimate,now,source.id,source.revision,...activeActorArgs(actor)),
    audit(db,actor.id,'campaign_publish',source.id,'ok',true)]);
  return result[0].meta.changes?json({ok:true}):problem('campaign_conflict',409);
 }
 const copy=action==='duplicate';
 const name=copy?source?.name:body.name;
 const publishAt=copy?now:body.publishAt,expires=copy?now+7*86400000:body.expires;
 if(typeof name!=='string'||!name.trim()||name.length>100||!Number.isSafeInteger(publishAt)||!Number.isSafeInteger(expires)||
 expires<=Math.max(now,publishAt)||expires>now+366*86400000)return problem('invalid_schedule',400);
 const id=copy||!body.id?crypto.randomUUID():source?.id;
 if(!id)return problem('not_found',404);
 const edit=!copy&&!!source;
 const change=edit?db.prepare("UPDATE ops_campaigns SET name=?,content=?,publish_at=?,expires=?,updated=?,revision=revision+1 WHERE id=? AND state='draft' AND revision=?")
  .bind(name,JSON.stringify(content),publishAt,expires,now,id,body.revision??null):
  db.prepare("INSERT INTO ops_campaigns(id,name,content,state,created,updated,publish_at,expires) VALUES(?,?,?,'draft',?,?,?,?)")
  .bind(id,name,JSON.stringify(content),now,now,publishAt,expires);
 const saved=await db.batch([change,audit(db,actor.id,edit?'campaign_edit':copy?'campaign_duplicate':'campaign_create',id,'ok',true)]);
 return saved[0].meta.changes?json({id}):problem('campaign_conflict',409);
}
