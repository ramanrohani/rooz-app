import {approvedCycleProcessing,cycleProcessingVersion,hasCycleProcessing,transitionCycleProcessing} from './cycle-processing';
import {colorThemes,normalizeAppearance} from './appearance';
import {currentUser,readBody,reply,rateLimit,type MultiEnv} from './multiuser-auth';

export const featureIds=['calendar','tasks','goals','reminders','couple','free-time','cycle'] as const;
export type FeatureId=typeof featureIds[number];
export const defaultFeatures:FeatureId[]=['calendar','tasks','goals'];
export const establishedFeatures:FeatureId[]=featureIds.filter(id=>id!=='cycle');
type State={step:number;mode:'solo'|'couple';features:FeatureId[];completed:boolean;appearance?:{theme:string;calendar:string;glassEnabled:boolean;glassIntensity:number;glassBlur:number;reflectionIntensity:number;motionEffects:boolean;motionIntensity:number}};

function validState(value:unknown):value is State{
 const candidate=value as Partial<State>|null;
 if(!candidate)return false;
 const v=candidate;
 return typeof v==='object'&&Number.isInteger(v.step)&&Number(v.step)>=0&&Number(v.step)<=4&&['solo','couple'].includes(v.mode||'')&&Array.isArray(v.features)&&v.features.length<=featureIds.length&&v.features.every((f:unknown)=>featureIds.includes(f as FeatureId))&&v.features.includes('calendar')&&typeof v.completed==='boolean'&&(!v.appearance||colorThemes.includes(v.appearance.theme as (typeof colorThemes)[number])&&['persian','gregory'].includes(v.appearance.calendar)&&typeof v.appearance.glassEnabled==='boolean');
}
export async function onboardingRecord(env:MultiEnv,userId:string){
 return env.DB.prepare("SELECT body,revision FROM mu_records WHERE id=? AND owner_id=? AND kind='onboarding'").bind('onboarding:'+userId,userId).first<{body:string;revision:number}>();
}
export async function needsOnboarding(env:MultiEnv,userId:string){
 const row=await onboardingRecord(env,userId);
 return !!row&&!JSON.parse(row.body).completed;
}
export async function onboardingRequest(req:Request,env:MultiEnv){
 const user=await currentUser(req.headers.get('cookie')||'',env);
 if(!user)return reply({error:'وارد حساب شو.'},401);
 const expected=req.headers.get('X-Rooz-Account');
 if(expected!==null&&expected!==user.id)return reply({error:'حساب تغییر کرده است؛ صفحه را تازه کن.'},409);
 const row=await onboardingRecord(env,user.id);
 const state:State=row?JSON.parse(row.body):{step:0,mode:'solo',features:establishedFeatures,completed:true};
 if(req.method==='GET'){
  const profile=await env.DB.prepare('SELECT gender,period_tracker FROM mu_private_preferences WHERE user_id=?').bind(user.id).first<{gender:string|null;period_tracker:number}>();
  const cycleOptIn=await hasCycleProcessing(env,user.id);
  const solo=await env.DB.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(user.id).first<{space_id:string}>();
  const appearance=solo?await env.DB.prepare("SELECT body FROM mu_records WHERE id=? AND owner_id=? AND space_id=? AND kind='preferences'").bind('preferences:'+user.id,user.id,solo.space_id).first<{body:string}>():null;
  // A draft is not a processing receipt. If setup was reloaded before the
  // final save, let the owner reaffirm or decline without silently enrolling.
  const reviewPendingCycle=!state.completed&&state.step===4&&state.features.includes('cycle')&&!cycleOptIn;
  return reply({ownerId:user.id,cycleProcessingVersion,reviewPendingCycle,state:{...state,features:[...state.features.filter(id=>id!=='cycle'),...(cycleOptIn?['cycle']:[])]},revision:row?.revision??0,name:user.name,cycleEligible:profile?.gender==='female',cycleOptIn,appearance:appearance?JSON.parse(appearance.body):null});
 }
 const url=new URL(req.url);
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر'},403);
 if(!await rateLimit(env,'onboarding:'+user.id,60,60000))return reply({error:'کمی بعد دوباره تلاش کن.'},429);
 const body=await readBody(req) as {revision?:number;action?:string;enabled?:boolean;processingConsent?:unknown;features?:FeatureId[];state?:State}|null;
 if(!body||typeof body!=='object'||Array.isArray(body)||!Number.isInteger(body.revision)||body.revision!==(row?.revision??0))return reply({error:'اطلاعات تغییر کرده است؛ صفحه را تازه کن.'},409);
 const action=body.action||'';
 const eligible="(?=0 OR EXISTS(SELECT 1 FROM mu_private_preferences WHERE user_id=? AND gender='female'))";
 if(!['progress','complete','features','cycle'].includes(action))return reply({error:'درخواست نامعتبر'},400);
 if(action==='cycle'){
  if(typeof body.enabled!=='boolean')return reply({error:'تنظیم نامعتبر'},400);
  const p=await env.DB.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=?').bind(user.id).first<{gender:string}>();
  if(body.enabled&&p?.gender!=='female')return reply({error:'این قابلیت پس از تعیین واجدشرایط‌بودن در تنظیمات فعال می‌شود.'},403);
  if(body.enabled&&!approvedCycleProcessing(body.processingConsent))return reply({error:'برای ادامه، رضایت جداگانه و معتبر پردازش اطلاعات چرخه را ثبت کن.'},403);
  const solo=await env.DB.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(user.id).first<{space_id:string}>();
  if(!solo)return reply({error:'فضای شخصی پیدا نشد.'},503);
  const features=state.features.filter(id=>id!=='cycle');
  const next=JSON.stringify({...state,features:body.enabled?[...features,'cycle']:features});
  const id='onboarding:'+user.id,now=Date.now();
  const write=row?env.DB.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND owner_id=? AND revision=? AND "+eligible).bind(next,now,id,user.id,body.revision,+body.enabled,user.id):
   env.DB.prepare("INSERT OR IGNORE INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'onboarding',?,? WHERE "+eligible).bind(id,solo.space_id,user.id,next,now,+body.enabled,user.id);
  const results=await env.DB.batch([write,...transitionCycleProcessing(env,user.id,solo.space_id,body.enabled,now)]);
  if(!results[0].meta.changes)return reply({error:'اطلاعات تغییر کرده است؛ صفحه را تازه کن.'},409);
  return reply({ok:true,revision:(row?.revision??0)+1});
 }
 const next=action==='features'?{...state,features:body.features}:body.state;
 if(!validState(next))return reply({error:'انتخاب‌ها نامعتبرند.'},400);
 if(action==='complete'&&!next.completed||action==='progress'&&next.completed)return reply({error:'وضعیت نامعتبر'},400);
 if(action==='progress'&&state.completed)return reply({error:'راهنما قبلاً کامل شده است.'},409);
 const solo=await env.DB.prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'").bind(user.id).first<{space_id:string}>();
 if(!solo)return reply({error:'فضای شخصی پیدا نشد.'},503);
 const now=Date.now(),id='onboarding:'+user.id;
 const wantsCycle=Number(action==='complete'&&next.features.includes('cycle'));
 const save=row?env.DB.prepare("UPDATE mu_records SET body=?,revision=revision+1,updated=? WHERE id=? AND owner_id=? AND revision=? AND "+eligible).bind(JSON.stringify(next),now,id,user.id,body.revision,wantsCycle,user.id):env.DB.prepare("INSERT OR IGNORE INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'onboarding',?,? WHERE "+eligible).bind(id,solo.space_id,user.id,JSON.stringify(next),now,wantsCycle,user.id);
 if(action==='complete'){
  const raw=next.appearance;
  if(!raw)return reply({error:'ظاهر را انتخاب کن یا مرحله را رد کن.'},400);
  const appearance={...normalizeAppearance(raw),calendar:raw.calendar};
  const prefs=env.DB.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'preferences',?,? WHERE changes()=1 ON CONFLICT(id) DO UPDATE SET body=excluded.body,revision=mu_records.revision+1,updated=excluded.updated WHERE mu_records.owner_id=excluded.owner_id").bind('preferences:'+user.id,solo.space_id,user.id,JSON.stringify(appearance),now);
  const gender=await env.DB.prepare('SELECT gender FROM mu_private_preferences WHERE user_id=?').bind(user.id).first<{gender:string}>();
  if(next.features.includes('cycle')&&gender?.gender!=='female')return reply({error:'ردیاب چرخه را پس از تعیین وضعیت واجدشرایط‌بودن در تنظیمات فعال کن.'},400);
  const enable=next.features.includes('cycle');
  const active=await hasCycleProcessing(env,user.id);
  if(enable&&!active&&!approvedCycleProcessing(body.processingConsent))return reply({error:'برای ادامه، رضایت جداگانه و معتبر پردازش اطلاعات چرخه را ثبت کن.'},403);
  const results=await env.DB.batch([save,prefs,...(active===enable?[]:transitionCycleProcessing(env,user.id,solo.space_id,enable,now))]);
  if(!results[0].meta.changes||!results[1].meta.changes)return reply({error:'ذخیره انجام نشد؛ دوباره تلاش کن.'},409);
 }else{
  const result=await save.run();if(!result.meta.changes)return reply({error:'اطلاعات تغییر کرده است؛ صفحه را تازه کن.'},409);
 }
 return reply({ok:true,revision:body.revision+1,next:action==='complete'?'/':undefined});
}
