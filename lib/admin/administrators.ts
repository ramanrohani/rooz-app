import { activeActor, activeActorArgs, audit, body, json, problem, recent, type Actor } from './auth';

export async function auditList(db:D1Database,url:URL) {
 const raw=url.searchParams.get('before');
 if (raw && !/^\d{1,15}$/.test(raw)) return problem('invalid_request',400);
 const {results}=await db.prepare(`SELECT event_id,actor_id,action,target_id,happened_at,outcome
  FROM ops_audit WHERE event_id<? ORDER BY event_id DESC LIMIT 51`)
  .bind(raw?Number(raw):Number.MAX_SAFE_INTEGER).all<{event_id:number}>();
 return json({items:results.slice(0,50),next:results.length>50?results[49].event_id:null});
}

export async function listAdministrators(db:D1Database) {
 const {results}=await db.prepare('SELECT id,handle,role,enabled,created_at FROM ops_admins ORDER BY handle LIMIT 100').all();
 return json({items:results});
}

export async function updateAdministrator(request:Request,db:D1Database,actor:Actor,id:string,operation:string) {
 if (!recent(actor)) return problem('reauthentication_required',403);
 const data=await body(request);
 if (data.confirm!==true) return problem('confirmation_required',400);
 const gate=activeActorArgs(actor);
 if (operation==='revoke') {
  const [write]=await db.batch([
   db.prepare(`INSERT INTO ops_audit(actor_id,action,target_id,happened_at,outcome) SELECT ?,'admin_sessions_revoke',?,?,'ok'
    WHERE EXISTS(SELECT 1 FROM ops_admins WHERE id=?) AND ${activeActor}`).bind(actor.id,id,Date.now(),id,...gate),
   db.prepare('DELETE FROM ops_sessions WHERE admin_id=? AND changes()=1').bind(id),
  ]);
  if (write.meta.changes) return json({ok:true});
 } else {
  const role=data.role;
  const enabled=data.enabled;
  if (typeof role!=='string'||!['super','support','read'].includes(role)||typeof enabled!=='boolean'||id===actor.id) {
   return problem('invalid_request',400);
  }
  const [write]=await db.batch([
   db.prepare(`UPDATE ops_admins SET role=?,enabled=? WHERE id=? AND ${activeActor}`)
    .bind(role,Number(enabled),id,...gate),
   audit(db,actor.id,'admin_role_'+role+(enabled?'_enabled':'_disabled'),id,'ok',true),
  ]);
  if (write.meta.changes) return json({ok:true});
 }
 await audit(db,actor.id,'admin_change',id,'denied').run();
 return problem('forbidden',403);
}
