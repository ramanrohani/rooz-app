import {listDayMarks,updateDayMarks} from './day-marks';
import {imageResponse} from './campaign-image';
import {campaignsEnabled,type CampaignContent} from './campaigns';
import {currentUser,readBody,reply,rateLimit,appOrigin,type MultiEnv} from './multiuser-auth';

export async function suggestionsRequest(req:Request,env:MultiEnv){
 if(!campaignsEnabled(env))return reply({},404);
 const user=await currentUser(req.headers.get('Cookie')||'',env);
 if(!user)return reply({},401);
 if(!new URL(req.url).searchParams.get('image')||req.method!=='GET'){
  if(req.headers.get('X-Rooz-Account')!==user.id)return reply({},409);
 }
 const {DB:db}=env;
 if(await db.prepare("SELECT 1 FROM ops_user_state WHERE user_id=? AND suspended=1").bind(user.id).first())return reply({},403);
 if(req.method==='GET'){
  const params=new URL(req.url).searchParams;
  const image=params.get('image');
  if(!image&&params.has('marks'))return listDayMarks(db,user.id,params.get('marks'));
  if(image)return imageResponse(await db.prepare(`SELECT i.mime,i.data FROM ops_campaign_images i JOIN ops_campaigns c ON c.id=i.campaign
   JOIN ops_campaign_recipients r ON r.campaign=c.id JOIN mu_notices n ON n.id=r.notice
   WHERE i.campaign=? AND r.user_id=? AND r.state='offered' AND n.in_app=1 AND n.hidden=0 AND c.expires>?
   AND c.state IN ('publishing','published','completed','failed')`).bind(image,user.id,Date.now()).first<{mime:string;data:ArrayBuffer}>());

  const {results}=await db.prepare(`SELECT c.id,c.content,c.expires,r.notice,EXISTS(SELECT 1 FROM ops_campaign_images i WHERE i.campaign=c.id) AS hasImage FROM ops_campaign_recipients r JOIN ops_campaigns c ON c.id=r.campaign
   JOIN mu_notices n ON n.id=r.notice AND n.user_id=r.user_id AND n.in_app=1 AND n.hidden=0 AND n.expires>?
   WHERE r.user_id=? AND r.state='offered' AND c.state IN ('publishing','published','completed','failed') AND c.expires>?
   ORDER BY n.created DESC LIMIT 25`).bind(Date.now(),user.id,Date.now()).all<{id:string;content:string;expires:number;notice:string;hasImage:number}>();
  return reply({campaigns:results.map(({id,content,expires,notice,hasImage})=>{
   const {fa,en,action,event,marks,image}=JSON.parse(content) as CampaignContent;
   return {id,fa,en,action,event,marks,image:hasImage?'/api/suggestions?image='+encodeURIComponent(id):image,expires,notice};
  })});
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==appOrigin(env))return reply({},403);
 if(!await rateLimit(env,'campaign-recipient:'+user.id,30,60000))return reply({},429);
 const body=await readBody(req,2048);
 if(body?.action==='accept_marks'||body?.action==='remove_mark')return updateDayMarks(db,user.id,body);
 if(typeof body?.id!=='string'||body.id.length>64||!['view','dismiss'].includes(body.action))return reply({},400);
 const assign=body.action==='view'?'viewed=COALESCE(viewed,?)':"state='dismissed'";
 const change=db.prepare(`UPDATE ops_campaign_recipients SET ${assign} WHERE campaign=? AND user_id=? AND state='offered'
  AND EXISTS(SELECT 1 FROM ops_campaigns c WHERE c.id=campaign AND c.state IN ('publishing','published','completed','failed') AND c.expires>?)`)
  .bind(...(body.action==='view'?[Date.now()]:[]),body.id,user.id,Date.now());
 if(body.action==='dismiss'){
  await db.batch([change,db.prepare(`UPDATE mu_notices SET seen=COALESCE(seen,?) WHERE user_id=? AND campaign=?
   AND changes()=1 AND EXISTS(SELECT 1 FROM ops_campaigns c WHERE c.id=mu_notices.campaign AND json_extract(c.content,'$.type')='date_marks')`)
   .bind(Date.now(),user.id,body.id)]);
 }else await change.run();
 return reply({ok:true});
}
