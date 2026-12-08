import { activeActor, activeActorArgs, audit, body, configured, json, problem, recent, type Actor, type AdminEnv } from './auth';

const defaults={maintenance:false,analytics:true,support_intake:true,premium_preview:false} as const;
type Flag=keyof typeof defaults;
type Row={name:Flag;scope:'staging'|'global';enabled:number};
let snapshot:{db:D1Database;until:number;values:Row[]}|undefined;

async function settings(env:AdminEnv) {
 if (!configured(env)) return [];
 if (snapshot?.db===env.DB && snapshot.until>Date.now()) return snapshot.values;
 try {
  const {results}=await env.DB.prepare('SELECT name,scope,enabled FROM ops_flags LIMIT 8').all<Row>();
  snapshot={db:env.DB,until:Date.now()+15000,values:results};
  return results;
 } catch {
  // Old schemas use shipped defaults. The deployment runbook applies migrations before activation.
  return [];
 }
}
export async function featureEnabled(env:AdminEnv,name:Flag) {
 const rows=await settings(env);
 const value=rows.find(row=>row.name===name&&row.scope==='staging'&&env.APP_ENV==='staging') ??
  rows.find(row=>row.name===name&&row.scope==='global');
 return value?value.enabled===1:defaults[name];
}

export async function hasPremiumPreview(env:AdminEnv,userId:string) {
 if (!await featureEnabled(env,'premium_preview')) return false;
 return Boolean(await env.DB.prepare(`SELECT 1 FROM ops_entitlements WHERE user_id=? AND entitlement='premium'
  AND (expires_at IS NULL OR expires_at>?)`).bind(userId,Date.now()).first());
}

export async function listFlags(db:D1Database) {
 const {results}=await db.prepare('SELECT name,scope,enabled,updated_at FROM ops_flags ORDER BY name,scope').all();
 return json({defaults,overrides:results});
}
export async function changeFlag(request:Request,db:D1Database,actor:Actor) {
 if (!recent(actor)) return problem('reauthentication_required',403);
 const {name,scope,enabled,confirm}=await body(request);
 if (confirm!==true) return problem('confirmation_required',400);
 if (typeof name!=='string'||!Object.hasOwn(defaults,name)||!['global','staging'].includes(String(scope))||
     (typeof enabled!=='boolean'&&enabled!==null)) return problem('invalid_request',400);
 const target=name+':'+String(scope);
 const gate=activeActorArgs(actor);
 const write=enabled===null?
  db.prepare(`DELETE FROM ops_flags WHERE name=? AND scope=? AND ${activeActor}`).bind(name,scope,...gate):
  db.prepare(`INSERT INTO ops_flags(name,scope,enabled,updated_at) SELECT ?,?,?,? WHERE ${activeActor}
   ON CONFLICT(name,scope) DO UPDATE SET enabled=excluded.enabled,updated_at=excluded.updated_at`)
   .bind(name,scope,Number(enabled),Date.now(),...gate);
 const action=enabled===null?'flag_clear':enabled?'flag_enable':'flag_disable';
 const [result]=await db.batch([write,audit(db,actor.id,action,target,'ok',true)]);
 if (!result.meta.changes) {
  await audit(db,actor.id,action,target,'failed').run();
  return problem('flag_unchanged',409);
 }
 snapshot=undefined;
 return json({ok:true});
}
