import {activeCycleSql,hasCycleProcessing} from './cycle-processing';
import {tehranDateKey} from './calendar';
import {consent,share,partnerSummary} from './cycle-sharing';
import {currentUser,rateLimit,readBody,reply,type MultiEnv} from './multiuser-auth';
import {validCycleDate} from './period-cycle';
import {cycleReminderPreference} from './cycle-reminders';

export async function cycleRequest(req:Request,env:MultiEnv){
 const user=await currentUser(req.headers.get('cookie')||'',env);
 if(!user)return reply({error:'وارد حساب شو.'},401);
 const expected=req.headers.get('X-Rooz-Account');
 if(expected!==null&&expected!==user.id)return reply({error:'حساب تغییر کرده است. صفحه را تازه کن.'},409);
 const db=env.DB;
 const preference=await db.prepare('SELECT gender,period_tracker FROM mu_private_preferences WHERE user_id=?').bind(user.id).first<{gender:string;period_tracker:number}>();
 const gender=preference?.gender||'';
 const optedIn=await hasCycleProcessing(env,user.id);
 const settings=optedIn?await db.prepare('SELECT enabled,show_dots,cycle_length,period_length FROM mu_cycle_settings WHERE user_id=?').bind(user.id).first<any>():null;
 const defaults={enabled:gender==='female'&&optedIn,show_dots:true,cycle_length:28,period_length:5};
 const today=tehranDateKey();
 const symptoms=['درد','درد شکم','سردرد','نفخ','خستگی','تهوع','حساسیت','کمردرد','تغییر خلق','بدون علامت'];
 if(req.method==='GET'){
  if(new URL(req.url).searchParams.get('view')==='partner')return reply(await partnerSummary(env,user.id));
  if(!optedIn)return reply({gender,settings:defaults,logs:[],days:[],notifications:false,sharing:false});
  const rows=(await db.prepare('SELECT id,start_date,end_date,start_only,flow,symptoms,mood,note FROM mu_period_cycles WHERE user_id=? ORDER BY start_date DESC LIMIT 120').bind(user.id).all<any>()).results;
  const days=(await db.prepare('SELECT day,symptoms,mood FROM mu_cycle_days WHERE user_id=? ORDER BY day DESC').bind(user.id).all<any>()).results.map(row=>({...row,symptoms:JSON.parse(row.symptoms)}));
  const notifications=!!await db.prepare('SELECT 1 FROM mu_limits WHERE key=? AND count=1').bind(cycleReminderPreference(user.id)).first();
  const sharing=!!await consent(env,user.id);
  if(!await hasCycleProcessing(env,user.id))return reply({gender,settings:{...defaults,enabled:false},logs:[],days:[],notifications:false,sharing:false});
  return reply({notifications,sharing,gender,days,settings:settings?{...settings,enabled:!!settings.enabled&&optedIn,show_dots:!!settings.show_dots}:defaults,logs:rows.map((r:any)=>({...r,symptoms:JSON.parse(r.symptoms)}))});
 }
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'درخواست نامعتبر'},403);
 if(!await rateLimit(env,'cycle:'+user.id,30,60000))return reply({error:'کمی بعد دوباره تلاش کن.'},429);
 const b:any=await readBody(req);
 if(!b||typeof b!=='object'||Array.isArray(b))return reply({error:'درخواست نامعتبر'},400);
 if(b.action==='gender'&&['female','male','other','undisclosed'].includes(b.gender)){
  const setGender=db.prepare('INSERT INTO mu_private_preferences(user_id,gender) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET gender=excluded.gender').bind(user.id,b.gender);
  if(b.gender==='female'){await setGender.run()}
  else{
   const now=Date.now();
   await db.batch([setGender,
    db.prepare('UPDATE mu_private_preferences SET period_tracker=0 WHERE user_id=?').bind(user.id),
    db.prepare('UPDATE mu_cycle_settings SET enabled=0 WHERE user_id=?').bind(user.id),
    db.prepare("UPDATE mu_records SET body=json_set(body,'$.active',json('false'),'$.withdrawnAt',?),updated=?,revision=revision+1 WHERE kind='cycle_processing' AND owner_id=?").bind(now,now,user.id),
    db.prepare("DELETE FROM mu_records WHERE owner_id=? AND kind='cycle_consent'").bind(user.id),
    db.prepare('DELETE FROM mu_limits WHERE key=?').bind(cycleReminderPreference(user.id)),
    db.prepare("UPDATE mu_records SET revision=revision+1 WHERE id=? AND owner_id=? AND kind='onboarding'").bind('onboarding:'+user.id,user.id)]);
  }
  return reply({ok:true});
 }
 if(!optedIn&&!['delete','erase'].includes(b.action))return reply({error:'ردیاب چرخه را در تنظیمات فعال کن.'},403);
 const permitted=activeCycleSql('?');
 if(b.action==='notifications'&&typeof b.enabled==='boolean'){
  const result=await db.prepare(`INSERT INTO mu_limits(key,count,expires) SELECT ?,?,0 WHERE ${permitted} ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=0`).bind(cycleReminderPreference(user.id),+b.enabled,user.id).run();
  if(!result.meta.changes)return reply({error:'رضایت پردازش معتبر نیست.'},403);
  return reply({ok:true});
 }
 if(b.action==='share'&&typeof b.enabled==='boolean')return await share(env,user.id,b.enabled,typeof b.space==='string'?b.space:'')?reply({ok:true}):reply({error:'اتصال دونفره فعال نیست.'},409);
 if(b.action==='setup'||b.action==='start'){
  if(!validCycleDate(b.start_date)||b.start_date>today)return reply({error:'تاریخ شروع باید امروز یا قبل از امروز باشد.'},400);
  if(b.action==='setup'&&(!Number.isInteger(b.cycle_length)||b.cycle_length<21||b.cycle_length>45||!Number.isInteger(b.period_length)||b.period_length<1||b.period_length>10))return reply({error:'طول چرخه ۲۱ تا ۴۵ روز و مدت پریود ۱ تا ۱۰ روز باشد.'},400);
  try{
   const insert=db.prepare(`INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,start_only,created_at) SELECT ?,?,?,'',1,? WHERE ${permitted} AND (?='start' OR NOT EXISTS(SELECT 1 FROM mu_period_cycles WHERE user_id=?))`).bind(crypto.randomUUID(),user.id,b.start_date,Date.now(),user.id,b.action,user.id);
   if(b.action==='start'){const result=await insert.run();return result.meta.changes?reply({ok:true}):reply({error:'رضایت پردازش معتبر نیست.'},403)}
   const results=await db.batch([insert,db.prepare('INSERT INTO mu_cycle_settings(user_id,enabled,show_dots,cycle_length,period_length) SELECT ?,1,1,?,? WHERE changes()=1 ON CONFLICT(user_id) DO UPDATE SET enabled=1,cycle_length=excluded.cycle_length,period_length=excluded.period_length').bind(user.id,b.cycle_length,b.period_length)]);
   return results[0].meta.changes?reply({ok:true}):reply({error:'اطلاعات اولیه قبلاً ثبت شده؛ صفحه را تازه کن.'},409);
  }catch{return reply({error:'ذخیره انجام نشد؛ تاریخ تکراری یا وضعیت اتصال را بررسی کن.'},409)}
 }
 if(b.action==='day'){
  if(!validCycleDate(b.day)||b.day>today||!Array.isArray(b.symptoms)||b.symptoms.length>10||b.symptoms.some((v:string)=>!symptoms.includes(v))||!['','خوب','معمولی','کم‌حوصله','غمگین'].includes(b.mood))return reply({error:'اطلاعات روز معتبر نیست.'},400);
  const result=await db.prepare(`INSERT INTO mu_cycle_days SELECT ?,?,?,? WHERE ${permitted} ON CONFLICT(user_id,day) DO UPDATE SET symptoms=excluded.symptoms,mood=excluded.mood`).bind(user.id,b.day,JSON.stringify(b.symptoms),b.mood,user.id).run();
  if(!result.meta.changes)return reply({error:'رضایت پردازش معتبر نیست.'},403);
  return reply({ok:true});
 }
 if(b.action==='finish'){
  if(!validCycleDate(b.end_date)||b.end_date>today)return reply({error:'تاریخ پایان معتبر نیست.'},400);
  const result=await db.prepare("UPDATE mu_period_cycles SET end_date=? WHERE user_id=? AND id=? AND end_date='' AND start_date<=? AND NOT EXISTS(SELECT 1 FROM mu_period_cycles other WHERE other.user_id=? AND other.id<>? AND other.start_date BETWEEN mu_period_cycles.start_date AND ?) AND "+permitted).bind(b.end_date,user.id,b.id,b.end_date,user.id,b.id,b.end_date,user.id).run();
  return result.meta.changes?reply({ok:true}):reply({error:'تاریخ پایان یا دورهٔ فعال را بررسی کن.'},409);
 }
 if(b.action==='settings'){
  if(typeof b.enabled!=='boolean'||typeof b.show_dots!=='boolean'||!Number.isInteger(b.cycle_length)||b.cycle_length<21||b.cycle_length>45||!Number.isInteger(b.period_length)||b.period_length<1||b.period_length>10)return reply({error:'تنظیمات چرخه معتبر نیست.'},400);
  const result=await db.prepare(`INSERT INTO mu_cycle_settings(user_id,enabled,show_dots,cycle_length,period_length) SELECT ?,?,?,?,? WHERE ${permitted} ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,show_dots=excluded.show_dots,cycle_length=excluded.cycle_length,period_length=excluded.period_length`).bind(user.id,+b.enabled,+b.show_dots,b.cycle_length,b.period_length,user.id).run();
  if(!result.meta.changes)return reply({error:'رضایت پردازش معتبر نیست.'},403);
  return reply({ok:true});
 }
 if(b.action==='save'){
  const start=b.start_date,end=b.end_date;

  if(!validCycleDate(start)||(end!==''&&(!validCycleDate(end)||end<start||end>today))||start>today||(typeof (b.note??'')!=='string'||(b.note??'').length>500)||!['','light','medium','heavy'].includes(b.flow)||!['','خوب','معمولی','کم‌حوصله','غمگین'].includes(b.mood)||!Array.isArray(b.symptoms)||b.symptoms.length>symptoms.length||b.symptoms.some((s:unknown)=>!symptoms.includes(s as string))||b.id!==undefined&&(typeof b.id!=='string'||!/^[-a-f0-9]{36}$/.test(b.id)))return reply({error:'اطلاعات چرخه معتبر نیست.'},400);
  const payload=[start,end,b.flow,JSON.stringify([...new Set(b.symptoms)]),b.mood,b.note||''];
  try{
   if(b.id){const result=await db.prepare('UPDATE mu_period_cycles SET start_date=?,end_date=?,flow=?,symptoms=?,mood=?,note=? WHERE id=? AND user_id=? AND '+permitted).bind(...payload,b.id,user.id,user.id).run();return result.meta.changes?reply({ok:true}):reply({error:'تاریخچه پیدا نشد.'},404)}
   const result=await db.prepare('INSERT INTO mu_period_cycles(id,user_id,start_date,end_date,flow,symptoms,mood,note,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE '+permitted).bind(crypto.randomUUID(),user.id,...payload,Date.now(),user.id).run();return result.meta.changes?reply({ok:true}):reply({error:'رضایت پردازش معتبر نیست.'},403);
  }catch{return reply({error:'برای این تاریخ یک چرخه ثبت شده است.'},409)}
 }
 if(b.action==='delete'&&typeof b.id==='string'){
  const result=await db.prepare('DELETE FROM mu_period_cycles WHERE id=? AND user_id=?').bind(b.id,user.id).run();return result.meta.changes?reply({ok:true}):reply({error:'تاریخچه پیدا نشد.'},404);
 }
 if(b.action==='erase'&&b.confirm===true){
  await db.batch([db.prepare('DELETE FROM mu_limits WHERE key=? OR key LIKE ?').bind(cycleReminderPreference(user.id),'cycle-send:cycle:'+user.id+':%'),db.prepare('DELETE FROM mu_deliveries WHERE id LIKE ?').bind('cycle:'+user.id+':%'),db.prepare("DELETE FROM mu_records WHERE owner_id=? AND kind IN ('cycle_consent','cycle_processing')").bind(user.id),db.prepare("UPDATE mu_records SET revision=revision+1 WHERE id=? AND owner_id=? AND kind='onboarding'").bind('onboarding:'+user.id,user.id),db.prepare('DELETE FROM mu_cycle_days WHERE user_id=?').bind(user.id),db.prepare('DELETE FROM mu_period_cycles WHERE user_id=?').bind(user.id),db.prepare('DELETE FROM mu_cycle_settings WHERE user_id=?').bind(user.id),db.prepare('UPDATE mu_private_preferences SET period_tracker=0 WHERE user_id=?').bind(user.id)]);
  return reply({ok:true});
 }
 return reply({error:'درخواست نامعتبر'},400);
}
