import { activeActor, activeActorArgs, audit, auditListRead, headers, json, problem, requireConfirmation, type Actor } from './auth';
import { findDuplicateCandidates, type FeedbackCategory, type FeedbackStatus, isFeedbackCategory, isFeedbackPriority, isFeedbackStatus, sanitizeText } from '../feedback-validation';
import { digest } from '../multiuser-auth';

export const reportIdPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reportColumns=`r.id,r.reference,r.category,r.support_request,r.title,r.status,r.priority,
 r.assigned_admin_id,r.created_at,r.updated_at`;

export async function listFeedback(db:D1Database,actor:Actor,url:URL) {
 const query=sanitizeText(url.searchParams.get('q') ?? '',100);
 const status=url.searchParams.get('status');
 const category=url.searchParams.get('category');
 const priority=url.searchParams.get('priority');
 const assignee=url.searchParams.get('assignee');
 const before=url.searchParams.get('before');
 const now=Date.now();
 const conditions=['r.expires_at>?'];
 const params:(string|number)[]=[now];
 if (isFeedbackStatus(status)) {conditions.push('r.status=?');params.push(status);}
 if (isFeedbackCategory(category)) {conditions.push('r.category=? AND r.support_request=0');params.push(category);}
 if (category==='support') conditions.push('r.support_request=1');
 if (isFeedbackPriority(priority)) {conditions.push('r.priority=?');params.push(priority);}
 if (assignee==='unassigned') conditions.push('r.assigned_admin_id IS NULL');
 else if (assignee && reportIdPattern.test(assignee)) {conditions.push('r.assigned_admin_id=?');params.push(assignee);}
 if (query) {
  const prefix=query.replaceAll('\\','\\\\').replaceAll('%','\\%').replaceAll('_','\\_')+'%';
  conditions.push("(r.reference LIKE ? ESCAPE '\\' OR r.title LIKE ? ESCAPE '\\')");
  params.push(prefix,prefix);
 }
 if (before) {
  const [timestamp,id]=before.split('.');
  if (!/^\d{13}$/.test(timestamp) || !reportIdPattern.test(id)) return problem('invalid_request',400);
  conditions.push('(r.created_at,r.id)<(?,?)');
  params.push(Number(timestamp),id);
 }
 const [reports,assignees,counts]=await Promise.all([
  db.prepare(`SELECT ${reportColumns} FROM mu_feedback_reports r WHERE ${conditions.join(' AND ')}
   ORDER BY r.created_at DESC,r.id DESC LIMIT 26`).bind(...params).all<{id:string;created_at:number}>(),
  db.prepare("SELECT id,handle FROM ops_admins WHERE enabled=1 AND role IN ('super','support') ORDER BY handle LIMIT 100").all(),
  db.prepare(`SELECT count(*) AS pending,COALESCE(SUM(status='new'),0) AS unread
   FROM mu_feedback_reports WHERE status IN ('new','in_review','needs_info','in_progress') AND expires_at>?`).bind(now).first(),
 ]);
 const items=reports.results.slice(0,25),last=items.at(-1);
 await auditListRead(db,actor,'feedback_list',items.length);
 return json({items,assignees:assignees.results,counts,next:reports.results.length>25&&last?last.created_at+'.'+last.id:null});
}

export async function feedbackDetail(db:D1Database,actor:Actor,id:string) {
 const row=await db.prepare(`SELECT ${reportColumns},r.description,r.reproduction_steps,r.admin_response,
  r.internal_notes,r.duplicate_of,r.github_issue_number,r.diagnostics_json,
  (SELECT id FROM mu_feedback_attachments WHERE report_id=r.id AND expires_at>? LIMIT 1) AS attachment_id
  FROM mu_feedback_reports r WHERE r.id=? AND r.expires_at>?`).bind(Date.now(),id,Date.now()).first<{
   id:string;title:string;category:FeedbackCategory;support_request:number;
  }>();
 await audit(db,actor.id,'feedback_read',id,row?'ok':'failed').run();
 if (!row) return problem('not_found',404);
 const [similar,history]=await Promise.all([
  db.prepare(`SELECT id,reference,title,category,status FROM mu_feedback_reports
   WHERE category=? AND support_request=? AND expires_at>? AND id<>? ORDER BY created_at DESC,id DESC LIMIT 100`)
   .bind(row.category,row.support_request,Date.now(),id)
   .all<{id:string;reference:string;title:string;category:FeedbackCategory;status:FeedbackStatus}>(),
  db.prepare(`SELECT action,created_at FROM mu_feedback_audit_log WHERE report_id=?
   ORDER BY created_at DESC LIMIT 25`).bind(id).all(),
 ]);
 return json({...row,duplicates:findDuplicateCandidates(row,similar.results),history:history.results});
}

export async function feedbackAttachment(db:D1Database,actor:Actor,report:string,attachment:string) {
 const row=await db.prepare(`SELECT a.mime_type,a.blob_data FROM mu_feedback_attachments a
  JOIN mu_feedback_reports r ON r.id=a.report_id WHERE a.id=? AND a.report_id=? AND a.expires_at>? AND r.expires_at>?`)
  .bind(attachment,report,Date.now(),Date.now()).first<{mime_type:string;blob_data:ArrayBuffer|number[]}>();
 await audit(db,actor.id,'attachment_read',report,row?'ok':'failed').run();
 if (!row) return problem('not_found',404);
 const result=headers(row.mime_type);
 result.set('Content-Disposition','inline');
 const bytes=row.blob_data instanceof ArrayBuffer?new Uint8Array(row.blob_data):Uint8Array.from(row.blob_data);
 return new Response(bytes,{headers:result});
}

export async function updateFeedback(request:Request,db:D1Database,actor:Actor,id:string) {
 const {error,data}=await requireConfirmation(request,db,actor,id,'feedback_update');
 if (error) return error;
 const {status,priority,assignedAdminId,version}=data;
 if (!isFeedbackStatus(status) || !isFeedbackPriority(priority) || !Number.isSafeInteger(version) ||
  (assignedAdminId!==null && (typeof assignedAdminId!=='string'||!reportIdPattern.test(assignedAdminId))) ||
  (data.duplicateOf!==undefined && data.duplicateOf!==null &&
   (typeof data.duplicateOf!=='string'||!reportIdPattern.test(data.duplicateOf)||data.duplicateOf===id))) {
  return problem('invalid_request',400);
 }
 const now=Date.now();
 const actorHash=await digest('admin:'+actor.id);
 const duplicate=data.duplicateOf as string|null|undefined;
 const [write]=await db.batch([
  db.prepare(`UPDATE mu_feedback_reports SET status=?,priority=?,assigned_admin_id=?,internal_notes=?,
   admin_response=?,duplicate_of=CASE WHEN ? THEN ? ELSE duplicate_of END,updated_at=max(updated_at+1,?)
   WHERE id=? AND expires_at>? AND updated_at=? AND ${activeActor}
   AND (? IS NULL OR EXISTS(SELECT 1 FROM ops_admins WHERE id=? AND role IN ('super','support') AND enabled=1))
   AND (? IS NULL OR EXISTS(SELECT 1 FROM mu_feedback_reports WHERE id=? AND expires_at>?))`)
   .bind(status,priority,assignedAdminId,sanitizeText(data.internalNotes,3000),sanitizeText(data.adminResponse,2000),
    duplicate!==undefined?1:0,duplicate??null,now,id,now,Number(version),...activeActorArgs(actor),
    assignedAdminId,assignedAdminId,duplicate??null,duplicate??null,now),
  audit(db,actor.id,'feedback_update',id,'ok',true),
  db.prepare(`INSERT INTO mu_feedback_audit_log(id,report_id,actor_hash,action,created_at)
   SELECT ?,?,?,'report_updated',? WHERE changes()=1`).bind(crypto.randomUUID(),id,actorHash,now),
 ]);
 if (!write.meta.changes) {
  await audit(db,actor.id,'feedback_update',id,'failed').run();
  return problem('feedback_conflict',409);
 }
 return json({ok:true});
}
