import {scrypt as nodeScrypt, timingSafeEqual} from 'node:crypto';
export type MultiEnv={DB:D1Database;AUTH_MODE?:string;APP_ENV?:string;APP_ORIGIN?:string;RESEND_API_KEY?:string;MAIL_API_KEY?:string;MAIL_FROM?:string;TELEGRAM_BOT_TOKEN?:string};
export const sessionCookie='__Host-rooz_staging';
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
export async function currentUser(cookie:string,env:MultiEnv){
 const token=cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1);
 if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
 return env.DB.prepare('SELECT u.* FROM mu_users u JOIN mu_sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>? AND u.verified=1').bind(await digest(token),Date.now()).first<any>();
}
export async function rateLimit(env:MultiEnv,key:string,max:number,windowMs:number){
 const now=Date.now();
 const result=await env.DB.prepare('INSERT INTO mu_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count').bind(await digest(key),now+windowMs,now,now).first<{count:number}>();
 return !!result&&result.count<=max;
}
export async function sendAccountMail(env:MultiEnv,email:string,url:string){
 const key=env.RESEND_API_KEY||env.MAIL_API_KEY;
 if(!key||!env.MAIL_FROM)throw Error('MAIL_NOT_CONFIGURED');
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:[email],subject:'روز — تأیید حساب یا بازیابی رمز',text:'برای ادامه در روز این لینک را باز کن:\n'+url}),signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw Error('MAIL_FAILED');
}
export async function readBody(req:Request){
 const reader=req.body?.getReader();if(!reader)throw new RangeError('بدنهٔ درخواست لازم است.');
 const chunks:Uint8Array[]=[];let length=0;
 while(true){
  const {value,done}=await reader.read();if(done)break;
  length+=value.byteLength;
  if(length>20000){await reader.cancel();throw new RangeError('درخواست بزرگ است.')}
  chunks.push(value);
 }
 const combined=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.byteLength}
 try{return JSON.parse(new TextDecoder().decode(combined))}catch{throw new RangeError('JSON نامعتبر است.')}
}
export async function authRequest(req:Request,env:MultiEnv){
 const url=new URL(req.url),action=url.pathname.split('/').pop();
 if(action==='status'){const user=await currentUser(req.headers.get('cookie')||'',env);return reply({authenticated:!!user,user:user?{name:user.name,email:user.email}:null})}
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return reply({error:'درخواست نامعتبر'},403);
 const ip=req.headers.get('CF-Connecting-IP')||'local';
 if(!await rateLimit(env,'auth:'+ip,30,900000))return reply({error:'کمی بعد دوباره تلاش کن.'},429);
 if(action==='logout'){
  const token=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1)||'';
  await env.DB.prepare('DELETE FROM mu_sessions WHERE hash=?').bind(await digest(token)).run();
  return reply({ok:true},200,{'Set-Cookie':sessionCookie+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'});
 }
 const body:any=await readBody(req);
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'درخواست نامعتبر'},400);
 const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 const validEmail=email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
 if(['login','register','forgot','resend'].includes(action||'')&&!validEmail)return reply({error:'ایمیل را درست وارد کن.'},400);
 const validPassword=typeof body.password==='string'&&body.password.length>=12&&body.password.length<=128;
 if(['login','register','reset'].includes(action||'')&&!validPassword)return reply({error:'رمز باید ۱۲ تا ۱۲۸ کاراکتر باشد.'},400);
 if(action==='register'||action==='forgot'||action==='resend'){
  if(!(env.RESEND_API_KEY||env.MAIL_API_KEY)||!env.MAIL_FROM)return reply({error:'ارسال ایمیل هنوز در این محیط تنظیم نشده است.'},503);
  if(!await rateLimit(env,'mail:'+email,3,3600000))return reply({ok:true,message:'اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.'});
  let user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
  if(action==='register'){
   if(typeof body.name!=='string'||!body.name.trim()||body.name.length>40)return reply({error:'نام نمایشی را وارد کن.'},400);
   const password=await passwordHash(body.password),id=crypto.randomUUID(),space=crypto.randomUUID();
   if(!user){
    try{await env.DB.batch([
     env.DB.prepare('INSERT INTO mu_users(id,email,name,password) VALUES(?,?,?,?)').bind(id,email,body.name.trim(),password),
     env.DB.prepare("INSERT INTO mu_spaces(id,kind) VALUES(?,'solo')").bind(space),
     env.DB.prepare("INSERT INTO mu_members(user_id,space_id,kind) VALUES(?,?,'solo')").bind(id,space)
    ])}catch{ /* Concurrent registration is reported generically. */ }
    user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
   }
  }
  const kind=action==='forgot'?'reset':'verify';
  if(user&&(kind==='reset'||!user.verified)){
   const token=randomToken();
   await env.DB.prepare('INSERT INTO mu_tokens(hash,user_id,kind,expires) VALUES(?,?,?,?)').bind(await digest(token),user.id,kind,Date.now()+1800000).run();
   try{await sendAccountMail(env,email,appOrigin(env)+'/account?mode='+kind+'#'+token)}catch{console.error('Account mail delivery failed')}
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
  const results=await env.DB.batch([update,env.DB.prepare('DELETE FROM mu_sessions WHERE user_id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind=?)').bind(hash,action),env.DB.prepare('DELETE FROM mu_tokens WHERE user_id=(SELECT user_id FROM mu_tokens WHERE hash=? AND kind=? AND expires>?)').bind(hash,action,now)]);
  return results[0].meta.changes?reply({ok:true,message:'انجام شد؛ وارد حساب شو.'}):reply({error:'لینک منقضی یا استفاده شده است.'},400);
 }
 if(action==='login'){
  if(!await rateLimit(env,'login:'+email,10,900000))return reply({error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'},429);
  const user=await env.DB.prepare('SELECT * FROM mu_users WHERE email=?').bind(email).first<any>();
  const dummy='scrypt:'+'0'.repeat(64)+':'+'0'.repeat(64);
  const valid=await passwordValid(body.password,user?.password||dummy);
  if(!valid||!user?.verified)return reply({error:'ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.'},401);
  const token=randomToken(),expires=Date.now()+7*86400000;
  await env.DB.prepare('INSERT INTO mu_sessions(hash,user_id,expires) VALUES(?,?,?)').bind(await digest(token),user.id,expires).run();
  return reply({ok:true},200,{'Set-Cookie':sessionCookie+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800'});
 }
 return reply({error:'مسیر نامعتبر'},404);
}
