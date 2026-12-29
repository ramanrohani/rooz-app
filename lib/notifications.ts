import {telegramOmitted} from './staging-integration-mode';
import {activeCycleSql} from './cycle-processing';
import {appOrigin,currentUser,rateLimit,readBody,reply,type MultiEnv} from './multiuser-auth';

export const noticeCategories=['events','tasks','goals','couple','anniversaries','cycle','summaries','announcements','suggestions'] as const;
export type NoticeCategory=typeof noticeCategories[number];
export type NoticePreferences={language?:'fa'|'en';inApp:boolean;push:boolean;telegram:boolean;categories:NoticeCategory[];timezone:string;quietStart:string;quietEnd:string;defaultMinutes:number;sensitivePreview:boolean};
export const defaultPreferences:NoticePreferences={language:'fa',inApp:true,push:false,telegram:true,categories:['events','tasks','goals','couple','anniversaries','announcements','suggestions'],timezone:'Asia/Tehran',quietStart:'',quietEnd:'',defaultMinutes:15,sensitivePreview:false};
export function parsePreferences(value:unknown):NoticePreferences|null{
 if(!value||typeof value!=='object')return null;
 const p=value as NoticePreferences;
 if(!['inApp','push','telegram','sensitivePreview'].every(k=>typeof value[k as keyof typeof value]==='boolean'))return null;
 if(!Array.isArray(p.categories)||p.categories.length>noticeCategories.length||!p.categories.every(c=>noticeCategories.includes(c)))return null;
 if(typeof p.timezone!=='string'||p.timezone.length>64)return null;
 try{new Intl.DateTimeFormat('en',{timeZone:p.timezone})}catch{return null}
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 if(!(p.quietStart===''&&p.quietEnd==='')&&!(time.test(p.quietStart)&&time.test(p.quietEnd)&&p.quietStart!==p.quietEnd))return null;
 if(![0,5,10,15,30,60,1440].includes(p.defaultMinutes))return null;
 return {language:p.language==='en'?'en':'fa',inApp:true,push:p.push,telegram:p.telegram,sensitivePreview:p.sensitivePreview,categories:[...new Set(p.categories)],timezone:p.timezone,quietStart:p.quietStart,quietEnd:p.quietEnd,defaultMinutes:p.defaultMinutes};
}
export function quietAt(p:NoticePreferences,now:number){
 if(!p.quietStart||!p.quietEnd)return false;
 const local=new Intl.DateTimeFormat('en-GB',{timeZone:p.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 return p.quietStart<p.quietEnd?local>=p.quietStart&&local<p.quietEnd:local>=p.quietStart||local<p.quietEnd;
}
export async function noticePreferences(db:D1Database,user:string){
 const row=await db.prepare('SELECT settings FROM mu_notice_preferences WHERE user_id=?').bind(user).first<{settings:string}>();
 return row&&parsePreferences(JSON.parse(row.settings))||defaultPreferences;
}
const visible=`n.user_id=? AND n.in_app=1 AND n.hidden=0 AND (n.category<>'cycle' OR ${activeCycleSql('n.user_id','n.created')}) AND n.expires>? AND (n.space IS NULL OR EXISTS(
 SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id
 WHERE m.space_id=n.space AND m.user_id=n.user_id AND s.active=1))`;
export async function notificationsRequest(req:Request,env:MultiEnv){
 // The signed-in inbox is independent of the reminder scheduler rollout.
 const user=await currentUser(req.headers.get('cookie')||'',env);
 if(!user)return reply({},401);
 if(req.headers.get('X-Rooz-Account')!==user.id)return reply({},409);
 if(await env.DB.prepare('SELECT 1 FROM ops_user_state WHERE user_id=? AND suspended=1').bind(user.id).first())return reply({},403);
 const now=Date.now();
 if(req.method==='GET'){
  const [history,count,preferences]=await Promise.all([
   env.DB.prepare("SELECT n.id,n.category,n.created,n.seen,CASE WHEN n.category IN ('events','couple') THEN n.source END AS source FROM mu_notices n WHERE "+visible+' ORDER BY n.created DESC,n.id LIMIT 100').bind(user.id,now).all(),
   env.DB.prepare('SELECT COUNT(*) AS count FROM mu_notices n WHERE '+visible+' AND seen IS NULL').bind(user.id,now).first<{count:number}>(),
   noticePreferences(env.DB,user.id)
  ]);
  return reply({history:history.results,unread:count?.count||0,preferences:telegramOmitted(env)?{...preferences,telegram:false}:preferences,...(telegramOmitted(env)?{telegramAvailable:false}:{})});
 }
 if(req.method!=='POST')return reply({},405);
 if(req.headers.get('Origin')!==appOrigin(env))return reply({},403);
 if(!await rateLimit(env,'notices:'+user.id,90,60000))return reply({},429);
 const body=await readBody(req,4096);
 if(body?.action==='preferences'){
  const preferences=parsePreferences(body.preferences);if(!preferences)return reply({},400);
  if(telegramOmitted(env))preferences.telegram=false;
  await env.DB.prepare('INSERT INTO mu_notice_preferences(user_id,settings) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings,next_digest_check=0').bind(user.id,JSON.stringify(preferences)).run();
 }else if(body?.action==='test'){
  if(!await rateLimit(env,'notice-test:'+user.id,3,60000))return reply({},429);
  await env.DB.prepare("INSERT INTO mu_notices(id,user_id,category,created,expires,in_app) VALUES(?,?,'test',?,?,1)")
   .bind(crypto.randomUUID(),user.id,now,now+86400000).run();
 }else if(['read','delete','readAll','clear'].includes(body?.action)){
  const single=body.action==='read'||body.action==='delete';
  if(single&&(typeof body.id!=='string'||body.id.length>128))return reply({},400);
  const mark=body.action==='read'||body.action==='readAll';
  const sql='UPDATE mu_notices SET '+(mark?'seen=COALESCE(seen,?)':'hidden=1')+' WHERE user_id=? AND in_app=1 AND hidden=0'+(single?' AND id=?':'');
  await env.DB.prepare(sql).bind(...(mark?[now]:[]),user.id,...(single?[body.id]:[])).run();
 }else return reply({},400);
 return reply({ok:true});
}

export async function telegramNoticePolicy(env:MultiEnv,user:string,category:NoticeCategory,now:number){
 if(telegramOmitted(env))return {allow:false,preview:false};
 if(await env.DELETION_ACCESS_GUARD?.(user))return {allow:false,preview:false};
 const row=await env.DB.prepare(`SELECT p.settings,a.suspended FROM mu_users u LEFT JOIN mu_notice_preferences p ON p.user_id=u.id
 LEFT JOIN ops_user_state a ON a.user_id=u.id WHERE u.id=? AND u.verified=1 AND NOT EXISTS(SELECT 1 FROM mu_account_deletions z WHERE z.user_id=u.id)`)
 .bind(user).first<{settings:string|null;suspended:number|null}>();
 if(!row||row.suspended)return {allow:false,preview:false};
 // Legacy channel opt-ins still apply, but the legacy path never sends a sensitive preview.
 if(env.NOTIFICATIONS_ENABLED!=='true'||!row.settings)return {allow:true,preview:false};
 const p=parsePreferences(JSON.parse(row.settings));
 const allow=!!p&&p.telegram&&p.categories.includes(category)&&!quietAt(p,now);
 return {allow,preview:allow&&p.sensitivePreview};
}
