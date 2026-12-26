import {randomInt,scrypt as nodeScrypt,timingSafeEqual} from 'node:crypto';
import type {DeletionLedgerStore} from './account-deletion-ledger';
import {stagingIntegrationMode,type StagingIntegrationModeEnv} from './staging-integration-mode';
export type MultiEnv=StagingIntegrationModeEnv & {STAGING_AUTH_BOOTSTRAP_GUARD?:(action:string)=>Promise<boolean>;CAMPAIGNS_ENABLED?:string;CAMPAIGN_TELEGRAM_ENABLED?:string;CAMPAIGN_TEST_USER_ID?:string;WEB_PUSH_ENABLED?:string;VAPID_PUBLIC_KEY?:string;VAPID_PRIVATE_KEY?:string;VAPID_SUBJECT?:string;PUSH_ENCRYPTION_KEY?:string;NOTIFICATIONS_ENABLED?:string;DB:D1Database;AUTH_MODE?:string;APP_ENV?:string;APP_ORIGIN?:string;ROOZ_RELEASE_SHA?:string;RESEND_API_KEY?:string;MAIL_API_KEY?:string;MAIL_FROM?:string;TELEGRAM_BOT_TOKEN?:string;TELEGRAM_WEBHOOK_SECRET?:string;GOOGLE_CLIENT_ID?:string;GOOGLE_CLIENT_SECRET?:string;GOOGLE_REDIRECT_URI?:string;GOOGLE_TOKEN_ENCRYPTION_KEY?:string;ACCOUNT_DELETION_ENABLED?:string;ACCOUNT_DELETION_DEDICATED_CRON?:string;MAINTENANCE_MODE?:string;DELETION_LEDGER_DB?:D1Database;DELETION_CHECKPOINT_DB?:D1Database;DELETION_ACCESS_GUARD?:(userId:string)=>Promise<boolean>;DELETION_LEDGER_STORE?:DeletionLedgerStore;DELETION_LEDGER_ENCRYPTION_KEY?:string;DELETION_LEDGER_DATA_KEYS?:string;ADMIN_TOTP_KEY?:string;OPS_TELEGRAM_ALLOWED?:(chatId:string)=>Promise<boolean>;OPS_MAIL_RESULT?:(success:boolean,startedAt:number)=>void;FEEDBACK_ADMIN_TELEGRAM_CHAT_ID?:string;GITHUB_FEEDBACK_TOKEN?:string;GITHUB_FEEDBACK_REPO?:string};
export const sessionCookie='__Host-rooz_staging';
const sessionHeader=(token:string)=>sessionCookie+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800';
export function appOrigin(env:MultiEnv){
 const origin=env.APP_ORIGIN;
 if(!origin)throw Error('APP_ORIGIN_NOT_CONFIGURED');
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)throw Error('APP_ORIGIN_INVALID');
 return origin;
}
export const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
export const digest=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
export const reply=(body:unknown,status=200,headers:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',...headers}});
export function passwordHash(password:string,salt=randomToken()):Promise<string>{
 return new Promise((resolve,reject)=>nodeScrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve('scrypt:'+salt+':'+key.toString('hex'))));
}
export async function passwordValid(password:string,hash:string){
 const [kind,salt]=hash.split(':');if(kind!=='scrypt'||!salt)return false;
 const computed=await passwordHash(password,salt);
 return computed.length===hash.length&&timingSafeEqual(Buffer.from(computed),Buffer.from(hash));
}
async function hasDeletionTombstone(env:MultiEnv,userId:string){
 try{
  const row=await env.DB.prepare('SELECT 1 AS blocked FROM mu_account_deletions WHERE user_id=?').bind(userId).first<{blocked:number}>();
  if(row)return true;
 }catch(error){
  // The 0010 schema remains usable while deletion is disabled.
  const missingTable=error instanceof Error&&error.message.includes('no such table: mu_account_deletions');
  if(env.ACCOUNT_DELETION_ENABLED==='true'||!missingTable)return true;
 }
 return env.DELETION_ACCESS_GUARD ? env.DELETION_ACCESS_GUARD(userId) : false;
}
export function sessionToken(cookie:string){
 return cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1);
}
export async function currentUser(cookie:string,env:MultiEnv){
 const token=sessionToken(cookie);
 if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
 const user=await env.DB.prepare('SELECT u.* FROM mu_users u JOIN mu_sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>? AND u.verified=1').bind(await digest(token),Date.now()).first<any>();
 if(!user||await hasDeletionTombstone(env,user.id))return null;
 return user;
}
export async function rateLimit(env:MultiEnv,key:string,max:number,windowMs:number,securityEvent?:'auth_source_limit'|'auth_account_limit'){
 const now=Date.now();
 const result=await env.DB.prepare('INSERT INTO mu_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count').bind(await digest(key),now+windowMs,now,now).first<{count:number}>();
 if(result?.count===max+1&&securityEvent)console.warn('Security event',securityEvent);
 return !!result&&result.count<=max;
}
function accountMailKey(env:MultiEnv){
 return env.APP_ENV==='staging' ? env.MAIL_API_KEY : env.RESEND_API_KEY||env.MAIL_API_KEY;
}
export async function sendAccountMail(env:MultiEnv,email:string,url:string,code?:string){
 const key=accountMailKey(env);
 if(!key||!env.MAIL_FROM)throw Error('MAIL_NOT_CONFIGURED');
 const startedAt=Date.now();
 let delivered=false;
 try {
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:[email],subject:code?'روز — کد تأیید ایمیل':'روز — تأیید حساب یا بازیابی رمز',text:code?'کد تأیید روز: '+code+'\nاین کد تا ۱۰ دقیقه معتبر است.':'برای ادامه در روز این لینک را باز کن:\n'+url}),signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw Error('MAIL_FAILED');
 delivered=true;
 } finally { env.OPS_MAIL_RESULT?.(delivered,startedAt); }
}
export class RequestTooLarge extends RangeError {
 constructor(){super('درخواست بزرگ است.')}
}
export async function readBodyBytes(req:Request,maxBytes:number){
 const reader=req.body?.getReader();if(!reader)throw new RangeError('بدنهٔ درخواست لازم است.');
 const chunks:Uint8Array[]=[];let length=0;
 while(true){
  const {value,done}=await reader.read();if(done)break;
  length+=value.byteLength;
  if(length>maxBytes){await reader.cancel();throw new RequestTooLarge()}
  chunks.push(value);
 }
 const combined=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.byteLength}
 return combined;
}
export async function readBody(req:Request,maxBytes=20000){
 const bytes=await readBodyBytes(req,maxBytes);
 try{return JSON.parse(new TextDecoder().decode(bytes))}catch{throw new RangeError('JSON نامعتبر است.')}
}
// Compare calendar days, not milliseconds. A Feb 29 birthday rolls to
// March 1 in a non-leap year. This is an age declaration, not identity proof.
export function isAdultAtSignup(birth:unknown,now=new Date()){
 if(typeof birth!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(birth)||birth<'1900-01-01')return false;
 const parsed=new Date(birth+'T00:00:00Z');
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==birth)return false;
 const fields=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(({type,value})=>[type,value]));
 const cutoff=String(Number(fields.year)-18)+'-'+fields.month+'-'+fields.day;
 return birth<=cutoff;
}

export async function authRequest(req:Request,env:MultiEnv,background?:{waitUntil(work:Promise<unknown>):void}){
 const url=new URL(req.url),action=url.pathname.split('/').pop();
 if(action==='status'){
  if(req.method!=='GET')return reply({error:'درخواست نامعتبر'},405,{Allow:'GET'});
  const user=await currentUser(req.headers.get('cookie')||'',env);
  return reply({
   authenticated:!!user,
   user:user?{name:user.name,email:user.email}:null,
   accountDeletionEnabled:env.ACCOUNT_DELETION_ENABLED==='true',
  });
 }
 if(action==='sessions'){
  const cookie=req.headers.get('cookie')||'';
  const user=await currentUser(cookie,env);
  if(!user)return reply({error:'دوباره وارد حساب شو.'},401);
  const token=cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1)||'';
  const currentHash=await digest(token);
  if(req.method==='GET'){
   const rows=await env.DB.prepare('SELECT hash,expires FROM mu_sessions WHERE user_id=? AND expires>? ORDER BY expires DESC').bind(user.id,Date.now()).all<{hash:string;expires:number}>();
   return reply({
    totalActive:rows.results.length,
    sessions:rows.results.map((row,index)=>({id:index+1,current:row.hash===currentHash,expiresAt:row.expires})),
   });
  }
  if(req.method==='POST'&&req.headers.get('origin')===url.origin){
   const res=await env.DB.prepare('DELETE FROM mu_sessions WHERE user_id=? AND hash<>?').bind(user.id,currentHash).run();
   return reply({ok:true,revoked:Number(res.meta.changes||0)});
  }
  return reply({error:'درخواست نامعتبر'},403);
 }
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر'},403);
 const ip=req.headers.get('CF-Connecting-IP')||'local';
 if(!await rateLimit(env,'auth:'+ip,30,900000,'auth_source_limit'))return reply({error:'کمی بعد دوباره تلاش کن.'},429);
 if(action==='logout'){
  const token=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1)||'';
  await env.DB.prepare('DELETE FROM mu_sessions WHERE hash=?').bind(await digest(token)).run();
  return reply({ok:true},200,{'Set-Cookie':sessionCookie+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'});
 }
 // The canonical deferred handoff must not collect signup emails/accounts or
 // create sessions while its independent authenticated ledger is unavailable.
 // This follows the ordinary source rate limit and leaves logout unaffected.
 if(stagingIntegrationMode(env)!=='off'){
  if(stagingIntegrationMode(env)!=='google-deferred'||!env.STAGING_AUTH_BOOTSTRAP_GUARD||!await env.STAGING_AUTH_BOOTSTRAP_GUARD(action||''))return reply({error:'احراز هویت موقتاً آماده نیست.',code:'STAGING_AUTH_RECOVERY_UNVERIFIED'},503);
 }
 const body:any=await readBody(req);
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'درخواست نامعتبر'},400);
 const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 const at=email.indexOf('@');
 const domainDot=email.indexOf('.',at+2);
 const validEmail=email.length<=254&&at>0&&email.indexOf('@',at+1)===-1&&
  domainDot!==-1&&domainDot<email.length-1&&!/\s/.test(email);
 if(['login','register','forgot','resend'].includes(action||'')&&!validEmail)return reply({error:'ایمیل را درست وارد کن.'},400);
 const validPassword=typeof body.password==='string'&&body.password.length>=12&&body.password.length<=128;
 const deliver=async(email:string,url:string,code?:string)=>{
  const work=sendAccountMail(env,email,url,code).catch(()=>console.error('Account mail delivery failed'));
  if(background)background.waitUntil(work);
  else await work;
 };
 if(['login','register','reset'].includes(action||'')&&!validPassword)return reply({error:'رمز باید ۱۲ تا ۱۲۸ کاراکتر باشد.'},400);
 // Gate both creation paths before consuming the verification ticket or sending mail.
 if((action==='signup-complete'||action==='register')&&!isAdultAtSignup(body.birthDate))return reply({error:'تاریخ تولد میلادی معتبر وارد کن. برای ثبت‌نام باید حداقل ۱۸ سال داشته باشی.'},400);
 // Both creation paths require an explicit choice, including non-disclosure.
 // This does not opt the owner into cycle processing or affect existing login.
 const gender=body.gender;
 if((action==='signup-complete'||action==='register')&&(typeof gender!=='string'||!['female','male','other','undisclosed'].includes(gender)))return reply({error:'یک گزینه برای جنسیت انتخاب کن؛ در صورت تمایل می‌توانی اعلام نکنی.'},400);
 if(action==='signup-start'||action==='signup-resend'){
  if(!validEmail)return reply({error:'ایمیل را درست وارد کن.'},400);
  const mailKey=accountMailKey(env);
  if(!mailKey||!env.MAIL_FROM)return reply({error:'ارسال ایمیل تنظیم نشده است.'},503);
  if(!await rateLimit(env,'signup:'+email,5,3600000))return reply({error:'برای دریافت کد تازه کمی بعد تلاش کن.'},429);
  const now=Date.now();
  const existing=await env.DB.prepare('SELECT resend_after FROM mu_signup_codes WHERE email=?').bind(email).first<{resend_after:number}>();
  if(existing&&existing.resend_after>now)return reply({error:'برای ارسال مجدد کد یک دقیقه صبر کن.'},429);
  const known=await env.DB.prepare('SELECT id FROM mu_users WHERE email=?').bind(email).first();
  const generic=()=>reply({ok:true,message:'اگر ایمیل قابل ثبت‌نام باشد، کد ارسال می‌شود.'});
  const code=String(randomInt(0,1000000)).padStart(6,'0');
  const hash=await digest(mailKey+':'+email+':'+code);
  await env.DB.prepare('INSERT INTO mu_signup_codes(email,code_hash,expires,attempts,resend_after,verified_hash,verified_until) VALUES(?,?,?,?,?,NULL,NULL) ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash,expires=excluded.expires,attempts=0,resend_after=excluded.resend_after,verified_hash=NULL,verified_until=NULL').bind(email,hash,now+600000,0,now+60000).run();
  if(!known)await deliver(email,appOrigin(env),code);
  return generic();
 }
 if(action==='signup-verify'){
  if(!validEmail||typeof body.code!=='string'||!/^\d{6}$/.test(body.code))return reply({error:'کد شش‌رقمی را بررسی کن.'},400);
  const mailKey=accountMailKey(env);
  if(!mailKey&&env.APP_ENV==='staging')return reply({error:'ارسال ایمیل تنظیم نشده است.'},503);
  const now=Date.now(),hash=await digest(mailKey+':'+email+':'+body.code),ticket=randomToken();
  const result=await env.DB.prepare('UPDATE mu_signup_codes SET attempts=attempts+1,verified_hash=CASE WHEN code_hash=? THEN ? ELSE NULL END,verified_until=CASE WHEN code_hash=? THEN ? ELSE NULL END WHERE email=? AND expires>? AND attempts<5 AND verified_hash IS NULL RETURNING verified_hash').bind(hash,await digest(ticket),hash,now+900000,email,now).first<{verified_hash:string|null}>();
  if(result?.verified_hash)return reply({ok:true,ticket,message:'ایمیل تأیید شد.'});
  return reply({error:'کد اشتباه، منقضی یا بیش از حد استفاده شده است.'},400);
 }
 if(action==='signup-complete'){
  if(!validEmail||!validPassword||typeof body.ticket!=='string'||!/^[a-f0-9]{64}$/.test(body.ticket)||typeof body.name!=='string'||!body.name.trim()||body.name.length>40)return reply({error:'اطلاعات حساب را بررسی کن.'},400);
  if(body.password!==body.confirmPassword)return reply({error:'تکرار رمز عبور یکسان نیست.'},400);
  if(body.periodTracker!==undefined&&typeof body.periodTracker!=='boolean')return reply({error:'ترجیح ترکر را بررسی کن.'},400);
  const now=Date.now(),ticketHash=await digest(body.ticket),id=crypto.randomUUID(),space=crypto.randomUUID(),password=await passwordHash(body.password),session=randomToken();
  try{
   const results=await env.DB.batch([
    env.DB.prepare('DELETE FROM mu_signup_codes WHERE email=? AND verified_hash=? AND verified_until>? RETURNING email').bind(email,ticketHash,now),
    env.DB.prepare('INSERT INTO mu_users(id,email,name,password,verified) SELECT ?,?,?,?,1 WHERE changes()=1').bind(id,email,body.name.trim(),password),
    env.DB.prepare("INSERT INTO mu_spaces(id,kind) SELECT ?,'solo' WHERE changes()=1").bind(space),
    env.DB.prepare("INSERT INTO mu_members(user_id,space_id,kind) SELECT ?,?,'solo' WHERE changes()=1").bind(id,space),
    env.DB.prepare('INSERT INTO mu_private_preferences(user_id,gender,period_tracker) SELECT ?,?,0 WHERE changes()=1').bind(id,gender),
    env.DB.prepare('INSERT INTO mu_sessions(hash,user_id,expires) SELECT ?,?,? WHERE changes()=1').bind(await digest(session),id,now+7*86400000),
    env.DB.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) SELECT ?,?,?,'onboarding',?,? WHERE changes()=1").bind('onboarding:'+id,space,id,JSON.stringify({step:0,mode:'solo',features:['calendar','tasks','goals'],completed:false}),now)
   ]);
   if(!results[0].meta.changes)return reply({error:'تأیید ایمیل منقضی شده است.'},400);
  }catch{return reply({error:'ساخت حساب انجام نشد؛ ایمیل یا کد را دوباره بررسی کن.'},409)}
  return reply({ok:true,next:'/onboarding',message:'حساب ساخته شد.'},200,{'Set-Cookie':sessionHeader(session)});
 }
 if(action==='register'||action==='forgot'||action==='resend'){
  if(!accountMailKey(env)||!env.MAIL_FROM)return reply({error:'ارسال ایمیل هنوز در این محیط تنظیم نشده است.'},503);
  if(!await rateLimit(env,'mail:'+email,3,3600000))return reply({ok:true,message:'اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.'});
  let user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
  if(action==='register'){
   if(typeof body.name!=='string'||!body.name.trim()||body.name.length>40)return reply({error:'نام نمایشی را وارد کن.'},400);
   const password=await passwordHash(body.password),id=crypto.randomUUID(),space=crypto.randomUUID();
   if(!user){
    try{await env.DB.batch([
     env.DB.prepare('INSERT INTO mu_users(id,email,name,password) VALUES(?,?,?,?)').bind(id,email,body.name.trim(),password),
     env.DB.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").bind(space),
     env.DB.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").bind(id,space),
     env.DB.prepare('INSERT INTO mu_private_preferences(user_id,gender,period_tracker) VALUES(?,?,0)').bind(id,gender),
     env.DB.prepare("INSERT INTO mu_records(id,space_id,owner_id,kind,body,updated) VALUES(?,?,?,'onboarding',?,?)").bind('onboarding:'+id,space,id,JSON.stringify({step:0,mode:'solo',features:['calendar','tasks','goals'],completed:false}),Date.now())
    ])}catch{ /* Concurrent registration is reported generically. */ }
    user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
   }
  }
  const kind=action==='forgot'?'reset':'verify';
  if(user&&(kind==='reset'||!user.verified)&&!await hasDeletionTombstone(env,user.id)){
   const token=randomToken();
   await env.DB.prepare('INSERT INTO mu_tokens(hash,user_id,kind,expires) VALUES(?,?,?,?)').bind(await digest(token),user.id,kind,Date.now()+1800000).run();
   await deliver(email,appOrigin(env)+'/account?mode='+kind+'#'+token);
  }
  return reply({ok:true,message:'اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.'});
 }
 if(action==='verify'||action==='reset'){
  if(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))return reply({error:'لینک نامعتبر است.'},400);
  const hash=await digest(body.token),now=Date.now();
  // UPDATE and token consumption share a transaction. Replays cannot modify the account.
  const update=action==='verify'
   ?env.DB.prepare("UPDATE mu_users SET verified=1 WHERE id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind='verify' AND expires>?)").bind(hash,now)
   :env.DB.prepare("UPDATE mu_users SET password=? WHERE id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind='reset' AND expires>?)").bind(await passwordHash(body.password),hash,now);
  const results=await env.DB.batch([update,env.DB.prepare('DELETE FROM mu_sessions WHERE user_id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind=? AND expires>?)').bind(hash,action,now),env.DB.prepare('DELETE FROM mu_tokens WHERE user_id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind=? AND expires>?)').bind(hash,action,now)]);
  return results[0].meta.changes?reply({ok:true,message:'انجام شد؛ وارد حساب شو.'}):reply({error:'لینک منقضی یا استفاده شده است.'},400);
 }
 if(action==='login'){
  if(!await rateLimit(env,'login:'+email,10,900000,'auth_account_limit'))return reply({error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'},429);
  const user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
  const dummy='scrypt:'+'0'.repeat(64)+':'+'0'.repeat(64);
  const valid=await passwordValid(body.password,user?.password||dummy);
  if(!valid||!user?.verified||await hasDeletionTombstone(env,user.id))return reply({error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'},401);
  const token=randomToken(),expires=Date.now()+7*86400000;
  const hash=await digest(token);
  const created=await env.DB.prepare('INSERT INTO mu_sessions(hash,user_id,expires) SELECT ?,id,? FROM mu_users WHERE id=? AND password=? AND verified=1')
   .bind(hash,expires,user.id,user.password).run();
  if(!created.meta.changes||await hasDeletionTombstone(env,user.id)){
   await env.DB.prepare('DELETE FROM mu_sessions WHERE hash=?').bind(hash).run();
   return reply({error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'},401);
  }
  return reply({ok:true},200,{'Set-Cookie':sessionHeader(token)});
 }
 return reply({error:'مسیر نامعتبر'},404);
}
