import {activeCycleSql} from './cycle-processing';
import {appOrigin,currentUser,digest,rateLimit,readBody,reply,sessionToken,type MultiEnv} from './multiuser-auth';
import {decryptSecret,encryptSecret,fromBase64Url,toBase64Url} from './google-calendar-crypto';
import {noticePreferences,quietAt} from './notifications';

const allowed=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
export function pushEndpoint(raw:unknown){
 if(typeof raw!=='string'||raw.length>2048)return null;
 try{const u=new URL(raw);return u.protocol==='https:'&&allowed.has(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname.length>1?u.href:null}catch{return null}
}
function configured(env:MultiEnv){
 return env.NOTIFICATIONS_ENABLED==='true'&&env.WEB_PUSH_ENABLED==='true'&&!!env.VAPID_PUBLIC_KEY&&!!env.VAPID_PRIVATE_KEY&&!!env.PUSH_ENCRYPTION_KEY&&!!env.VAPID_SUBJECT;
}
export async function deviceRequest(req:Request,env:MultiEnv){
 if(!configured(env))return reply({},404);
 const cookie=req.headers.get('Cookie')||'',user=await currentUser(cookie,env);
 if(!user)return reply({},401);
 const db=env.DB;
 if(await db.prepare('SELECT 1 FROM ops_user_state WHERE user_id=? AND suspended=1').bind(user.id).first())return reply({},403);
 const hash=await digest(sessionToken(cookie)!);
 if(req.method!=='POST'||req.headers.get('Origin')!==appOrigin(env))return reply({},403);
 const body=await readBody(req,3072);
 if(body?.action==='wake'){
  const endpoint=pushEndpoint(body.endpoint);if(!endpoint)return reply({},400);
  const now=Date.now();
  const recent=await db.prepare(`SELECT n.id FROM mu_push_devices d JOIN mu_push_jobs j ON j.device=d.id
   JOIN mu_notices n ON n.id=j.notice JOIN mu_notice_preferences p ON p.user_id=n.user_id
   WHERE d.endpoint_hash=? AND d.session_hash=? AND d.user_id=? AND n.user_id=d.user_id
   AND (n.campaign IS NULL OR EXISTS(SELECT 1 FROM ops_campaigns c WHERE c.id=n.campaign AND c.state IN ('publishing','published','completed','failed') AND c.expires>?))
   AND n.expires>? AND j.status IN ('accepted','claimed','ambiguous') AND j.next_attempt>? AND n.hidden=0 AND n.seen IS NULL
   AND json_extract(p.settings,'$.push')=1 AND (n.category='test' OR EXISTS(SELECT 1 FROM json_each(p.settings,'$.categories') WHERE value=n.category))
   AND (n.space IS NULL OR EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id WHERE m.user_id=d.user_id AND s.active=1 AND m.space_id=n.space))
   AND (n.category<>'cycle' OR ${activeCycleSql('n.user_id','n.created')})
   ORDER BY n.created DESC LIMIT 1`).bind(await digest(endpoint),hash,user.id,now,now,now-900000).first();
  return reply({show:Boolean(recent)});
 }
 if(req.headers.get('X-Rooz-Account')!==user.id)return reply({},409);
 if(!await rateLimit(env,'push-devices:'+user.id,30,60000))return reply({},429);
 if(body?.action==='devices'){
  const rows=await db.prepare('SELECT id,created,session_hash=? AS current FROM mu_push_devices WHERE user_id=? ORDER BY created DESC').bind(hash,user.id).all();
  return reply({devices:rows.results,key:env.VAPID_PUBLIC_KEY});
 }
 if(body?.action==='remove'&&typeof body.id==='string'){
  await db.prepare('DELETE FROM mu_push_devices WHERE id=? AND user_id=?').bind(body.id,user.id).run();
  return reply({ok:true});
 }
 const endpoint=pushEndpoint(body?.endpoint);
 if(body?.action!=='register'||!endpoint)return reply({},400);
 const endpointHash=await digest(endpoint);
 const encrypted=await encryptSecret(endpoint,env.PUSH_ENCRYPTION_KEY,user.id,'push_endpoint');
 const result=await db.prepare(`INSERT INTO mu_push_devices(id,user_id,session_hash,endpoint_hash,endpoint_enc,created)
 SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM mu_push_devices WHERE user_id=?)<8 OR EXISTS(SELECT 1 FROM mu_push_devices WHERE endpoint_hash=? AND user_id=?)
 ON CONFLICT(endpoint_hash) DO UPDATE SET session_hash=excluded.session_hash,endpoint_enc=excluded.endpoint_enc WHERE mu_push_devices.user_id=excluded.user_id`)
 .bind(crypto.randomUUID(),user.id,hash,endpointHash,encrypted,Date.now(),user.id,endpointHash,user.id).run();
 return reply({ok:!!result.meta.changes},result.meta.changes?200:409);
}
async function authorization(env:MultiEnv,endpoint:string,now:number){
 const pub=fromBase64Url(env.VAPID_PUBLIC_KEY!);
 if(pub.length!==65||pub[0]!==4||!/^mailto:[^\s@]+@[^\s@]+$/.test(env.VAPID_SUBJECT!))throw Error('push_configuration');
 const key=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:toBase64Url(pub.slice(1,33)),y:toBase64Url(pub.slice(33)),d:env.VAPID_PRIVATE_KEY}, {name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const encode=(v:unknown)=>toBase64Url(new TextEncoder().encode(JSON.stringify(v)));
 const token=encode({typ:'JWT',alg:'ES256'})+'.'+encode({aud:new URL(endpoint).origin,sub:env.VAPID_SUBJECT,exp:Math.floor(now/1000)+3600});
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(token));
 return 'vapid t='+token+'.'+toBase64Url(new Uint8Array(sig))+', k='+env.VAPID_PUBLIC_KEY;
}
type Job={notice:string;device:string;attempts:number;user_id:string;endpoint_enc:string;category:string;created:number;campaign:string|null;eligible:number;owner_id:string|null};
export async function runWebPush(env:MultiEnv,now:number){
 if(!configured(env))return;
 const db=env.DB;
 await db.prepare("UPDATE mu_push_jobs SET status='ambiguous' WHERE rowid IN (SELECT rowid FROM mu_push_jobs WHERE status='claimed' AND next_attempt<? LIMIT 24)").bind(now).run();
 await db.prepare("DELETE FROM mu_push_devices WHERE id IN (SELECT d.id FROM mu_push_devices d JOIN mu_sessions s ON s.hash=d.session_hash WHERE s.expires<=? ORDER BY s.expires LIMIT 24)").bind(now).run();
 const jobs=await db.prepare(`SELECT j.notice,j.device,j.attempts,d.user_id,d.endpoint_enc,n.category,n.created,n.campaign,r.owner_id,
  (n.user_id=d.user_id AND n.hidden=0 AND n.seen IS NULL AND s.expires>? AND n.expires>? AND COALESCE(a.suspended,0)=0
  AND NOT EXISTS(SELECT 1 FROM mu_account_deletions z WHERE z.user_id IN (d.user_id,r.owner_id))
  AND (n.space IS NULL OR EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces sp ON sp.id=m.space_id WHERE m.space_id=n.space AND m.user_id=n.user_id AND sp.active=1))) AS eligible
  FROM mu_push_jobs j JOIN mu_push_devices d ON d.id=j.device JOIN mu_sessions s ON s.hash=d.session_hash JOIN mu_notices n ON n.id=j.notice
  LEFT JOIN mu_records r ON r.id=n.source LEFT JOIN ops_user_state a ON a.user_id=d.user_id
  WHERE j.status='pending' AND j.next_attempt<=? ORDER BY j.priority,j.next_attempt LIMIT 8`).bind(now,now,now).all<Job>();
 for(const j of jobs.results){
  const claim=await db.prepare("UPDATE mu_push_jobs SET status='claimed',attempts=attempts+1,next_attempt=? WHERE notice=? AND device=? AND status='pending' AND next_attempt<=?").bind(now+120000,j.notice,j.device,now).run();
  if(!claim.meta.changes)continue;
  const finish=(status:string,next=now)=>db.prepare("UPDATE mu_push_jobs SET status=?,next_attempt=? WHERE notice=? AND device=? AND status='claimed'").bind(status,next,j.notice,j.device).run();
  const p=await noticePreferences(db,j.user_id);
  if(!j.eligible||!p.push||(!j.campaign&&now-j.created>900000)||quietAt(p,now)||(j.category!=='test'&&!p.categories.some(c=>c===j.category))||
   await env.DELETION_ACCESS_GUARD?.(j.user_id)||(j.owner_id&&j.owner_id!==j.user_id&&await env.DELETION_ACCESS_GUARD?.(j.owner_id))){await finish('skipped');continue}
  let attempted=false;
  try{
   const url=pushEndpoint(await decryptSecret(j.endpoint_enc,env.PUSH_ENCRYPTION_KEY,j.user_id,'push_endpoint'));if(!url)throw Error('push_endpoint');
   const auth=await authorization(env,url,now);
   const stillEligible=await db.prepare(`SELECT 1 FROM mu_push_jobs j JOIN mu_push_devices d ON d.id=j.device
    JOIN mu_sessions s ON s.hash=d.session_hash JOIN mu_notices n ON n.id=j.notice AND n.user_id=d.user_id
    LEFT JOIN ops_user_state a ON a.user_id=d.user_id JOIN mu_notice_preferences p ON p.user_id=d.user_id
    WHERE j.notice=? AND j.device=? AND j.status='claimed' AND s.expires>? AND n.expires>? AND n.hidden=0 AND n.seen IS NULL
    AND COALESCE(a.suspended,0)=0 AND json_extract(p.settings,'$.push')=1
    AND (n.category<>'cycle' OR ${activeCycleSql('n.user_id','n.created')})
    AND (n.campaign IS NULL OR EXISTS(SELECT 1 FROM ops_campaigns c WHERE c.id=n.campaign AND c.state IN ('publishing','published','completed')))
    AND NOT EXISTS(SELECT 1 FROM mu_account_deletions z WHERE z.user_id=d.user_id)
    AND (n.space IS NULL OR EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces sp ON sp.id=m.space_id
     WHERE m.space_id=n.space AND m.user_id=d.user_id AND sp.active=1))`).bind(j.notice,j.device,now,now).first();
   if(!stillEligible){await finish('skipped');continue}
   attempted=true;
   const res=await fetch(url,{method:'POST',headers:{Authorization:auth,TTL:'300',Urgency:'normal'},redirect:'manual',signal:AbortSignal.timeout(6000)});
   if(res.status===404||res.status===410)await db.prepare('DELETE FROM mu_push_devices WHERE id=?').bind(j.device).run();
   else if(res.status===429&&j.attempts<2){const retry=Number(res.headers.get('Retry-After'));await finish('pending',now+Math.max(30*2**j.attempts,Number.isFinite(retry)?retry:60)*1000)}
   else await finish(res.ok?'accepted':res.status>=500?'ambiguous':'failed');
   await res.body?.cancel();
  }catch{await finish(attempted?'ambiguous':'failed')}
 }
}
