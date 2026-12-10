import {appOrigin,type MultiEnv} from './multiuser-auth';

export const types=['general','individual','scheduled','feature','maintenance','welcome','suggestion','seasonal'] as const;
type Audience='all'|'selected'|'solo'|'couple'|'recent'|'fa'|'en';
type Translation={title:string;message:string};
export type CampaignContent={type:typeof types[number];fa:Translation;en:Translation;audience:Audience;users:string[];channels:('inApp'|'push'|'telegram')[];
 action:string;image?:string;timezone:string;event?:{date:string;start:string;end:string;allDay:boolean;color:string;reminder:number;location:string}};
const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x08\x0B-\x1F]/.test(v);
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const id=/^[\w-]{1,128}$/;
const colors=['#baa6da','#acc8b0','#efc2aa','#edb8ce','#afcbe6','#e8d69e'];
export function campaignContent(raw:unknown):CampaignContent|null{
 if(!raw||typeof raw!=='object')return null;
 const v=raw as CampaignContent;
 if(!types.includes(v.type)||!v.fa||!v.en||![v.fa,v.en].every(t=>text(t.title,100)&&text(t.message,2000)))return null;
 if(!['all','selected','solo','couple','recent','fa','en'].includes(v.audience)||!Array.isArray(v.users)||
 v.users.length>100||v.users.some(u=>typeof u!=='string'||!id.test(u))||v.audience==='selected'&&!v.users.length||v.type==='individual'&&(v.audience!=='selected'||v.users.length!==1))return null;
 if(!Array.isArray(v.channels)||!v.channels.length||v.channels.length>3||v.channels.some(c=>!['inApp','push','telegram'].includes(c)))return null;
 if(v.image!==undefined&&!['','/icons/icon-512.png'].includes(v.image))return null;
 if(!['','/?page=calendar','/?page=board','/?page=settings','/?page=goals'].includes(v.action)||!text(v.timezone,64))return null;
 try{new Intl.DateTimeFormat('en',{timeZone:v.timezone})}catch{return null}
 let event:CampaignContent['event'];
 if(v.type==='suggestion'){
  const e=v.event;
  if(!e||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!Number.isFinite(Date.parse(e.date))||new Date(e.date).toISOString().slice(0,10)!==e.date||
   typeof e.allDay!=='boolean'||(!e.allDay&&(!time.test(e.start)||!time.test(e.end)||e.end<=e.start))||
   typeof e.color!=='string'||!colors.includes(e.color.toLowerCase())||![0,5,10,15,30,60,1440].includes(e.reminder)||
   typeof e.location!=='string'||e.location.length>180)return null;
  event={date:e.date,start:e.allDay?'00:00':e.start,end:e.allDay?'23:59':e.end,allDay:e.allDay,color:e.color.toLowerCase(),reminder:e.reminder,location:e.location};
 }
 return {type:v.type,fa:{title:v.fa.title.trim(),message:v.fa.message.trim()},en:{title:v.en.title.trim(),message:v.en.message.trim()},
  audience:v.audience,users:v.audience==='selected'?[...new Set(v.users)]:[],channels:[...new Set(v.channels)],action:v.action,image:v.image||'',timezone:v.timezone,...(event?{event}:{})};
}

export const campaignCategory=(c:CampaignContent)=>c.type==='suggestion'?'suggestions':'announcements';
export function audienceFilter(c:CampaignContent,now:number){
 const filter={
  all:{sql:'1',args:[]},selected:{sql:'u.id IN (SELECT value FROM json_each(?))',args:[JSON.stringify(c.users)]},
  solo:{sql:"NOT EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id AND s.active=1 WHERE m.user_id=u.id AND m.kind='couple')",args:[]},
  couple:{sql:"EXISTS(SELECT 1 FROM mu_members m JOIN mu_spaces s ON s.id=m.space_id AND s.active=1 WHERE m.user_id=u.id AND m.kind='couple')",args:[]},
  recent:{sql:'a.registered_at>=?',args:[now-30*86400000]},
  fa:{sql:"COALESCE(json_extract(p.settings,'$.language'),'fa')='fa'",args:[]},
  en:{sql:"json_extract(p.settings,'$.language')='en'",args:[]}
 }[c.audience];
 return {
  sql:`u.verified=1 AND COALESCE(a.suspended,0)=0
  AND NOT EXISTS(SELECT 1 FROM mu_account_deletions z WHERE z.user_id=u.id)
  AND (${filter.sql})
  AND (p.settings IS NULL OR EXISTS(SELECT 1 FROM json_each(p.settings,'$.categories') WHERE value=?))
  AND ((? AND COALESCE(json_extract(p.settings,'$.inApp'),1)=1) OR
       (? AND json_extract(p.settings,'$.push')=1 AND EXISTS(SELECT 1 FROM mu_push_devices d JOIN mu_sessions s ON s.hash=d.session_hash WHERE d.user_id=u.id AND s.expires>?)) OR
       (? AND json_extract(p.settings,'$.telegram')=1 AND EXISTS(SELECT 1 FROM mu_telegram t WHERE t.user_id=u.id AND t.chat_id IS NOT NULL)))`,
  args:[...filter.args,campaignCategory(c),Number(c.channels.includes('inApp')),Number(c.channels.includes('push')),now,Number(c.channels.includes('telegram'))]
 };
}
export const audienceTables='FROM mu_users u LEFT JOIN ops_user_state a ON a.user_id=u.id LEFT JOIN mu_notice_preferences p ON p.user_id=u.id';
export const campaignsEnabled=(env:MultiEnv)=>env.APP_ENV==='staging'&&env.NOTIFICATIONS_ENABLED==='true'&&env.CAMPAIGNS_ENABLED==='true';
export const sameCampaignOrigin=(request:Request,env:MultiEnv)=>request.headers.get('Origin')===appOrigin(env);

export function availableCampaignChannels(c:CampaignContent,env:MultiEnv){
 return {...c,channels:c.channels.filter(ch=>ch==='inApp'||(ch==='push'?env.WEB_PUSH_ENABLED==='true':
  env.CAMPAIGN_TELEGRAM_ENABLED==='true'&&!!env.TELEGRAM_BOT_TOKEN))};
}
