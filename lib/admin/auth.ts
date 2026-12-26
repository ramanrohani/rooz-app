import { appOrigin, digest, passwordValid, randomToken, readBody, type MultiEnv } from '../multiuser-auth';
import { matchTotp } from './totp';

export type AdminEnv = MultiEnv & { ADMIN_TOTP_KEY?: string };
export type Role = 'super' | 'support' | 'read';
export type Capability = 'dashboard' | 'users' | 'identity' | 'user_write' | 'feedback' | 'health' | 'flags' | 'audit' | 'roles' | 'campaign_view' | 'campaign_edit' | 'campaign_publish' | 'campaign_cancel' | 'campaign_analytics';
const grants: Record<Role, readonly Capability[]> = {
 super:['dashboard','users','identity','user_write','feedback','health','flags','audit','roles','campaign_view','campaign_edit','campaign_publish','campaign_cancel','campaign_analytics'],
 support:['dashboard','users','identity','feedback','health','campaign_view','campaign_edit'],
 read:['dashboard','users','health'],
};
export const can = (role:Role, capability:Capability) => grants[role]?.includes(capability) === true;
export const adminCookie = '__Host-rooz_admin';
const absoluteMs = 8 * 3600000;
const idleMs = 30 * 60000;
const recentMs = 5 * 60000;
const dummyHash = 'scrypt:'+'0'.repeat(64)+':'+'0'.repeat(64);
export type Actor = {id:string; handle:string; role:Role; authenticated_at:number; idle_until:number; hash:string};
type Credential = {id:string;handle:string;role:Role;password_hash:string;totp_envelope:string;enabled:number;last_step:number};
type Outcome = 'ok'|'denied'|'failed'|'attempted';

export function headers(type?:string) {
 const result = new Headers({
  'Cache-Control':'private, no-store, max-age=0',
  'CDN-Cache-Control':'no-store',
  'Cloudflare-CDN-Cache-Control':'no-store',
  'Vary':'Cookie',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
 });
 if (type) result.set('Content-Type',type);
 return result;
}

export function json(body:unknown, status=200, cookie?:string) {
 const result = headers('application/json; charset=utf-8');
 if (cookie) result.set('Set-Cookie',cookie);
 return new Response(JSON.stringify(body),{status,headers:result});
}

export const problem = (code:string,status:number) => json({code},status);
export const configured = (env:AdminEnv) => env.APP_ENV==='staging' && env.AUTH_MODE==='multiuser' &&
 /^[a-f0-9]{64}$/.test(env.ADMIN_TOTP_KEY ?? '');

export function safePost(request:Request,env:AdminEnv) {
 return request.method==='POST' && request.headers.get('Origin')===appOrigin(env) &&
  request.headers.get('Sec-Fetch-Site')!=='cross-site' &&
  request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()==='application/json';
}

export async function body(request:Request) {
 const data:unknown = await readBody(request,8192);
 if (!data || typeof data!=='object' || Array.isArray(data)) throw new RangeError('Invalid body');
 return data as Record<string,unknown>;
}

export function audit(db:D1Database,actor:string|null,action:string,target:string|null,outcome:Outcome,afterWrite=false) {
 return db.prepare('INSERT INTO ops_audit(actor_id,action,target_id,happened_at,outcome) SELECT ?,?,?,?,?'+
  (afterWrite?' WHERE changes()>0':'')).bind(actor,action,target,Date.now(),outcome);
}

type ListAction = 'user_identity_list'|'user_directory_list'|'feedback_list';

// One event per returned page. Never copy search terms, user IDs or titles to the audit log.
export async function auditListRead(db:D1Database,actor:Actor,action:ListAction,count:number) {
 if (!Number.isSafeInteger(count)||count<0||count>25) throw new Error('Invalid audit count');
 const result=await audit(db,actor.id,action,'results:'+count,'ok').run();
 if (result.meta.changes!==1) throw new Error('Audit write was not confirmed');
}

async function limited(db:D1Database,key:string,max:number,period:number) {
 const now = Date.now();
 const row = await db.prepare(`INSERT INTO ops_limits(key,count,expires_at) VALUES(?,1,?)
  ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE count+1 END,
  expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING count`)
  .bind(await digest(key),now+period,now,now).first<{count:number}>();
 return !row || row.count>max;
}

const source = (request:Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';
export async function denied(request:Request,env:AdminEnv,actor:Actor|null,capability:string) {
 // Bound anonymous audit volume even when the endpoint is scanned.
 if (actor || !await limited(env.DB,'denied-global',120,60000)) {
  await audit(env.DB,actor?.id ?? null,'authorization',capability,'denied').run();
 }
 return problem(actor?'forbidden':'unauthorized',actor?403:401);
}

export const adminSessionHash=(key:string,token:string)=>digest('rooz-admin-session:'+key+':'+token);

export async function actorFor(request:Request,env:AdminEnv) {
 const db=env.DB;
 const raw = (request.headers.get('Cookie') ?? '').split(';').map(item=>item.trim())
  .find(item=>item.startsWith(adminCookie+'='))?.slice(adminCookie.length+1);
 if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return null;
 const hash = await adminSessionHash(env.ADMIN_TOTP_KEY!,raw);
 const now = Date.now();
 const actor = await db.prepare(`SELECT a.id,a.handle,a.role,s.authenticated_at,s.idle_until,s.hash
  FROM ops_sessions s JOIN ops_admins a ON a.id=s.admin_id
  WHERE s.hash=? AND s.expires_at>? AND s.idle_until>? AND a.enabled=1`)
  .bind(hash,now,now).first<Actor>();
 if (actor && actor.idle_until-now<idleMs-5*60000) {
  await db.prepare('UPDATE ops_sessions SET idle_until=? WHERE hash=? AND idle_until>?')
   .bind(now+idleMs,hash,now).run();
 }
 return actor;
}

export async function requireConfirmation(request:Request,db:D1Database,actor:Actor,target:string|null,action:string) {
 if (!recent(actor)) {
  await audit(db,actor.id,action,target,'denied').run();
  return {error:problem('reauthentication_required',403),data:null};
 }
 const data=await body(request);
 if (data.confirm!==true) {
  await audit(db,actor.id,action,target,'denied').run();
  return {error:problem('confirmation_required',400),data:null};
 }
 return {error:null,data};
}

export function recent(actor:Actor) {
 return Date.now()-actor.authenticated_at <= recentMs;
}

function cookie(token:string,seconds:number) {
 return adminCookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+seconds;
}

export async function authenticate(request:Request,env:AdminEnv,actor:Actor|null) {
 const data = await body(request);
 const handle = actor?.handle ?? (typeof data.handle==='string'?data.handle.trim().toLowerCase():'');
 const password = data.password, otp = data.otp;
 if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(handle) || typeof password!=='string' ||
     password.length<1 || password.length>128 || typeof otp!=='string' || !/^\d{6}$/.test(otp)) {
  return problem('invalid_credentials',400);
 }
 const db = env.DB;
 const action = actor?'reauthenticate':'sign_in';
 if (await limited(db,'login:global',100,60000) || await limited(db,'login:source:'+source(request),12,900000)) {
  return problem('rate_limited',429);
 }
 const admin = await db.prepare('SELECT * FROM ops_admins WHERE handle=?').bind(handle).first<Credential>();
 if (admin && await limited(db,'login:account:'+admin.id,8,900000)) {
  await audit(db,admin.id,action,null,'denied').run();
  return problem('rate_limited',429);
 }
 const valid = await passwordValid(password,admin?.password_hash ?? dummyHash);
 const now = Date.now();
 const step = valid && admin?.enabled ? await matchTotp(admin.totp_envelope,env.ADMIN_TOTP_KEY!,admin.id,otp,now) : -1;
 if (!admin || step<=admin.last_step || step<0) {
  await audit(db,admin?.id ?? null,action,null,'denied').run();
  return problem('invalid_credentials',401);
 }
 const token = randomToken();
 const hash = await adminSessionHash(env.ADMIN_TOTP_KEY!,token);
 const results = await db.batch([
  db.prepare(`UPDATE ops_admins SET last_step=? WHERE id=? AND enabled=1
   AND last_step<? AND password_hash=? AND totp_envelope=? AND role=?
   AND (? IS NULL OR EXISTS(SELECT 1 FROM ops_sessions WHERE hash=? AND admin_id=? AND expires_at>? AND idle_until>?))`)
   .bind(step,admin.id,step,admin.password_hash,admin.totp_envelope,admin.role,actor?.hash ?? null,actor?.hash ?? null,admin.id,now,now),
  db.prepare('INSERT INTO ops_sessions SELECT ?,?,?,?,? WHERE changes()=1')
   .bind(hash,admin.id,now,now+absoluteMs,now+idleMs),
  audit(db,admin.id,action,null,'ok',true),
  db.prepare('DELETE FROM ops_sessions WHERE hash=? AND changes()=1').bind(actor?.hash ?? ''),
 ]);
 if (!results[0].meta.changes) {
  await audit(db,admin.id,action,null,'denied').run();
  return problem('invalid_credentials',401);
 }
 return json({role:admin.role},200,cookie(token,absoluteMs/1000));
}

export async function signOut(db:D1Database,actor:Actor) {
 await db.batch([db.prepare('DELETE FROM ops_sessions WHERE hash=?').bind(actor.hash),
  audit(db,actor.id,'sign_out',null,'ok',true)]);
 return json({ok:true},200,cookie('',0));
}

// Append this predicate to sensitive SQL mutations to close the authorization-to-write race.
export const activeActor = `EXISTS(SELECT 1 FROM ops_sessions s JOIN ops_admins a ON a.id=s.admin_id
 WHERE s.hash=? AND a.id=? AND a.role=? AND a.enabled=1 AND s.idle_until>? AND s.expires_at>?
 AND s.authenticated_at>=?)`;
export function activeActorArgs(actor:Actor) {
 const now=Date.now();
 return [actor.hash,actor.id,actor.role,now,now,now-recentMs] as const;
}
