import {env} from 'cloudflare:workers';
import {checkPassword,createSession,configured,COOKIE,type InternalConfig} from '../../../../lib/internal-auth';
export async function POST(req:Request){
 const config=env as unknown as InternalConfig;
 const form=(req.headers.get('content-type')||'').includes('application/x-www-form-urlencoded');
 const json=(error:string,status:number)=>form?new Response(null,{status:303,headers:{Location:'/login?error='+(status===401?'credentials':status===429?'rate':status===503?'setup':'request'),'Cache-Control':'no-store'}}):Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
 if(config.AUTH_MODE!=='internal'||!configured(config)||!env.DB)return json('ورود داخلی هنوز راه‌اندازی نشده است.',503);
 if(req.headers.get('origin')!==new URL(req.url).origin)return json('درخواست نامعتبر است.',403);
 if(Number(req.headers.get('content-length'))>4096)return json('درخواست نامعتبر است.',400);
 let b:any;try{b=form?Object.fromEntries(new URLSearchParams(await req.text())):await req.json()}catch{return json('اطلاعات ورود را بررسی کن.',400)}
 if(typeof b?.username!=='string'||typeof b?.password!=='string'||b.username.length>40||b.password.length>256)return json('اطلاعات ورود را بررسی کن.',400);
 const name=b.username.trim().toLowerCase(),window=Math.floor(Date.now()/900000);
 // Per-client and per-account limits are shared across Worker instances.
 const ip=req.headers.get('cf-connecting-ip')||'unknown';const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const keys=[await digest('ip:'+ip),await digest('user:'+(['raman','baran'].includes(name)?name:'other'))];
 for(let i=0;i<keys.length;i++){
  await env.DB.prepare('INSERT INTO login_limits (key,attempts,window) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window=? THEN attempts+1 ELSE 1 END,window=?').bind(keys[i],window,window,window).run();
  const row=await env.DB.prepare('SELECT attempts FROM login_limits WHERE key=?').bind(keys[i]).first<any>();
  if(row.attempts>(i===0?10:30))return json('تلاش‌های زیادی انجام شده؛ حداکثر ۱۵ دقیقه بعد دوباره امتحان کن.',429);
 }
 const hash=name==='raman'?config.RAMAN_PASSWORD_HASH:name==='baran'?config.BARAN_PASSWORD_HASH:config.RAMAN_PASSWORD_HASH;
 const valid=await checkPassword(b.password,hash!);
 if(!valid||!['raman','baran'].includes(name))return json('نام کاربری یا رمز عبور درست نیست.',401);
 const token=await createSession(name,config);
 const headers={'Set-Cookie':`${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`,'Cache-Control':'no-store'};
 return form?new Response(null,{status:303,headers:{...headers,Location:'/'}}):Response.json({ok:true},{headers});
}
