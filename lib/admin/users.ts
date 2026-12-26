import { activeActor, activeActorArgs, audit, auditListRead, can, json, problem, requireConfirmation, type Actor } from './auth';

const PAGE_SIZE=25;
const userSorts={
 name:'u.name COLLATE NOCASE',
 id:'u.id',
 registered:'COALESCE(m.registered_at,0)',
 active:'COALESCE(m.last_active_at,0)',
} as const;

function cursor(value:string|null) {
 if (!value) return null;
 if (value.length>2048) throw new RangeError('Cursor');
 try {
  const parsed:unknown=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
  if (Array.isArray(parsed) && parsed.length===2 && (typeof parsed[0]==='string'||typeof parsed[0]==='number') &&
      typeof parsed[1]==='string') return parsed as [string|number,string];
 } catch { /* Normalize malformed cursors. */ }
 throw new RangeError('Cursor');
}

export async function listUsers(db:D1Database,actor:Actor,url:URL) {
 const sortKey=url.searchParams.get('sort') ?? 'name';
 if (!Object.hasOwn(userSorts,sortKey)) return problem('invalid_request',400);
 const sort=userSorts[sortKey as keyof typeof userSorts];
 const asc=url.searchParams.get('order')!=='desc';
 const comparison=asc?'>':'<', order=asc?'ASC':'DESC';
 const next=cursor(url.searchParams.get('cursor'));
 const q=(url.searchParams.get('q') ?? '').trim().slice(0,100);
 const field=url.searchParams.get('field') ?? 'name';
 const emailAllowed=can(actor.role,'identity');
 if (!['name','id','email'].includes(field)) return problem('invalid_request',400);
 const status=url.searchParams.get('status');
 const mode=url.searchParams.get('mode');
 const verified=url.searchParams.get('verified');
 if ((verified||field==='email') && !emailAllowed) {
  await audit(db,actor.id,'authorization','user_identity','denied').run();
  return problem('forbidden',403);
 }
 const couple=`EXISTS(SELECT 1 FROM mu_members mm JOIN mu_spaces s ON s.id=mm.space_id
  WHERE mm.user_id=u.id AND mm.kind='couple' AND s.active=1)`;
 const where:string[]=[];
 const values:(string|number)[]=[];
 if (q) {
  const column=field==='email'?'u.email':field==='id'?'u.id':'u.name';
  where.push(column+" LIKE ? ESCAPE '\\'");
  values.push(q.replaceAll('\\','\\\\').replaceAll('%','\\%').replaceAll('_','\\_')+'%');
 }
 if (status==='active'||status==='suspended') {
  where.push('m.suspended=?');
  values.push(status==='suspended'?1:0);
 }
 if (mode==='solo'||mode==='couple') where.push(mode==='solo'?'NOT '+couple:couple);
 if (verified==='yes'||verified==='no') {
  where.push('u.verified=?');
  values.push(verified==='yes'?1:0);
 }
 if (next) {
  where.push(`(${sort},u.id) ${comparison} (?,?)`);
  values.push(...next);
 }
 const {results}=await db.prepare(`SELECT u.id,u.name,${emailAllowed?'u.email,u.verified,':''}
  m.registered_at,m.last_active_at,m.suspended,${couple} AS couple,${sort} AS sort_value,
  EXISTS(SELECT 1 FROM mu_telegram t WHERE t.user_id=u.id AND t.chat_id IS NOT NULL) AS telegram,
  EXISTS(SELECT 1 FROM mu_gcal_connections g WHERE g.user_id=u.id AND g.status='connected') AS google
  FROM mu_users u JOIN ops_user_state m ON m.user_id=u.id
  ${where.length?'WHERE '+where.join(' AND '):''}
  ORDER BY ${sort} ${order},u.id ${order} LIMIT ${PAGE_SIZE+1}`)
  .bind(...values).all<{id:string;sort_value:string|number}>();
 const visible=results.slice(0,PAGE_SIZE);
 await auditListRead(db,actor,emailAllowed?'user_identity_list':'user_directory_list',visible.length);
 const last=visible.at(-1);
 return json({items:visible.map(({sort_value,...item})=>item),next:results.length>PAGE_SIZE&&last?
  Buffer.from(JSON.stringify([last.sort_value,last.id])).toString('base64url'):null});
}

export async function changeUser(request:Request,db:D1Database,actor:Actor,id:string,action:string) {
 const confirmation=await requireConfirmation(request,db,actor,id,action);
 if (confirmation.error) return confirmation.error;
 const gate=activeActorArgs(actor);
 if (!await db.prepare('SELECT 1 FROM ops_user_state WHERE user_id=?').bind(id).first()) {
  await audit(db,actor.id,action,id,'failed').run();
  return problem('not_found',404);
 }
 // An UPDATE matching the target provides an atomic authorization check even when it has no sessions.
 const change=action==='revoke_user_sessions'
  ?db.prepare(`UPDATE ops_user_state SET suspended=suspended WHERE user_id=? AND ${activeActor}`).bind(id,...gate)
  :db.prepare(`UPDATE ops_user_state SET suspended=? WHERE user_id=? AND ${activeActor}`).bind(action==='suspend_user'?1:0,id,...gate);
 const statements=[change,audit(db,actor.id,action,id,'ok',true)];
 if (action==='revoke_user_sessions') statements.push(db.prepare('DELETE FROM mu_sessions WHERE user_id=? AND changes()=1').bind(id));
 const [result]=await db.batch(statements);
 if (!result.meta.changes) {
  await audit(db,actor.id,action,id,'denied').run();
  return problem('forbidden',403);
 }
 return json({ok:true});
}

export async function telegramChatAllowed(db:D1Database,chatId:string) {
 try {
  return !await db.prepare(`SELECT 1 FROM mu_telegram t JOIN ops_user_state s ON s.user_id=t.user_id
   WHERE t.chat_id=? AND s.suspended=1`).bind(chatId).first();
 } catch (error) {
  // The previous Staging schema has no administrative suspension state.
  if (error instanceof Error && error.message.includes('no such table: ops_user_state')) return true;
  throw error;
 }
}
