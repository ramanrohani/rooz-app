import { randomInt } from 'node:crypto';
// Roozama bug reporting, feature requests, private screenshot handling,
// report tracking, and protected administrator triage API.

import { appOrigin, currentUser, digest, rateLimit, readBody, readBodyBytes, RequestTooLarge, reply, type MultiEnv } from './multiuser-auth';
import { featureEnabled } from './admin/flags';
import { activeActor, activeActorArgs, audit, recent, type Actor } from './admin/auth';
import { recordStagingFailure } from './staging-monitoring';
import { createGitHubIssue, isGitHubFeedbackConfigured, notifyAdminTelegramNewReport } from './feedback-integrations';
import {
 ATTACHMENT_RETENTION_MS,
 buildSanitizedGitHubIssueDraft,
 FeedbackValidationError,
 isFeedbackCategory,
 isFeedbackPriority,
 isFeedbackStatus,
 MAX_ATTACHMENT_BYTES,
 REPORT_RETENTION_MS,
 sanitizeText,
 validateAndStripImage,
 validateReportInput,
 type AllowedDiagnostics,
 type FeedbackCategory,
 type FeedbackPriority,
 type FeedbackStatus,
 type ValidatedAttachment,
} from './feedback-validation';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MULTIPART_BYTES = MAX_ATTACHMENT_BYTES + 256 * 1024;

type ReportRow = {
 id: string;
 reference: string;
 user_id: string;
 category: FeedbackCategory;
 title: string;
 description: string;
 reproduction_steps: string;
 diagnostics_json: string | null;
 diagnostics_consent: number;
 status: FeedbackStatus;
 priority: FeedbackPriority;
 duplicate_of: string | null;
 admin_response: string;
 internal_notes: string;
 github_issue_number: number | null;
 github_issue_url: string;
 created_at: number;
 updated_at: number;
 attachment_id: string | null;
};

type ParsedSubmission = {
 category?: unknown;
 title?: unknown;
 description?: unknown;
 reproductionSteps?: unknown;
 idempotencyKey?: unknown;
 diagnosticsConsent?: unknown;
 diagnostics?: unknown;
 attachment?: ValidatedAttachment | null;
};

function generateTrackingReference(): string {
 const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
 const suffix = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
 return `RZ-${suffix}`;
}

function parseJsonSafe<T>(raw: string | null): T | null {
 if (!raw) return null;
 try {
  return JSON.parse(raw) as T;
 } catch {
  return null;
 }
}

function isSameOriginPost(req: Request, url: URL): boolean {
 return req.method === 'POST' && req.headers.get('origin') === url.origin;
}

async function parseSubmissionBody(req: Request): Promise<ParsedSubmission> {
 const contentType = req.headers.get('content-type') || '';
 if (contentType.toLowerCase().startsWith('multipart/form-data')) {
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_MULTIPART_BYTES) {
   throw new FeedbackValidationError('ATTACHMENT_TOO_LARGE', 'حجم درخواست از حد مجاز بیشتر است.');
  }
  const bytes = await readBodyBytes(req, MAX_MULTIPART_BYTES);
  const form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
  const diagRaw = form.get('diagnostics');
  const file = form.get('screenshot');
  let attachment: ValidatedAttachment | null = null;
  if (file instanceof File && file.size > 0) {
   const bytes = new Uint8Array(await file.arrayBuffer());
   attachment = await validateAndStripImage(bytes, file.type);
  }
  return {
   category: form.get('category'),
   title: form.get('title'),
   description: form.get('description'),
   reproductionSteps: form.get('reproductionSteps') ?? '',
   idempotencyKey: form.get('idempotencyKey'),
   diagnosticsConsent: form.get('diagnosticsConsent') === 'true',
   diagnostics: typeof diagRaw === 'string' && diagRaw ? parseJsonSafe(diagRaw) : null,
   attachment,
  };
 }
 const body = (await readBody(req, 32768)) as Record<string, unknown>;
 if (!body || typeof body !== 'object' || Array.isArray(body)) {
  throw new FeedbackValidationError('INVALID_TITLE', 'ساختار درخواست معتبر نیست.');
 }
 return {
  category: body.category,
  title: body.title,
  description: body.description,
  reproductionSteps: body.reproductionSteps ?? '',
  idempotencyKey: body.idempotencyKey,
  diagnosticsConsent: body.diagnosticsConsent === true,
  diagnostics: body.diagnostics ?? null,
  attachment: null,
 };
}

async function handleSubmitReport(
 req: Request,
 url: URL,
 env: MultiEnv,
 background?: { waitUntil(work: Promise<unknown>): void }
): Promise<Response> {
 if (!isSameOriginPost(req, url)) return reply({ error: 'درخواست نامعتبر است.' }, 403);
 const user = await currentUser(req.headers.get('cookie') || '', env);
 if (!user) return reply({ error: 'دوباره وارد حساب شو.' }, 401);
 if (!(await rateLimit(env, `feedback-submit:${user.id}`, 5, 900_000))) {
  return reply({ error: 'تعداد گزارش‌های ارسالی زیاد است. کمی بعد دوباره تلاش کن.' }, 429);
 }

 let parsed: ParsedSubmission;
 let validated: ReturnType<typeof validateReportInput>;
 try {
  parsed = await parseSubmissionBody(req);
  if (parsed.category==='support' && !await featureEnabled(env,'support_intake')) return reply({code:'unavailable'},503);
  validated = validateReportInput(parsed.category === 'support' ? {...parsed,category:'other'} : parsed);
 } catch (error) {
  if (error instanceof RequestTooLarge) return reply({ error: error.message }, 413);
  if (error instanceof FeedbackValidationError) {
   return reply({ error: error.message, code: error.code }, 400);
  }
  return reply({ error: 'ورودی درخواست معتبر نیست.' }, 400);
 }

 const existing = await env.DB.prepare(
  'SELECT id, reference, status, created_at FROM mu_feedback_reports WHERE user_id=? AND idempotency_key=?'
 )
  .bind(user.id, validated.idempotencyKey)
  .first<{ id: string; reference: string; status: FeedbackStatus; created_at: number }>();
 if (existing) {
  return reply({
   id: existing.id,
   reference: existing.reference,
   status: existing.status,
   createdAt: existing.created_at,
   deduplicated: true,
  });
 }

 const now = Date.now();
 const reportId = crypto.randomUUID();
 const reference = generateTrackingReference();
 const statements = [
  env.DB.prepare(
   `INSERT INTO mu_feedback_reports(
    id, reference, idempotency_key, user_id, category, title, description,
    reproduction_steps, diagnostics_json, diagnostics_consent, status, priority,
    created_at, updated_at, expires_at
   ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 'medium', ?, ?, ?)`
  ).bind(
   reportId,
   reference,
   validated.idempotencyKey,
   user.id,
   validated.category,
   validated.title,
   validated.description,
   validated.reproductionSteps,
   validated.diagnostics ? JSON.stringify(validated.diagnostics) : null,
   validated.diagnosticsConsent ? 1 : 0,
   now,
   now,
   now + REPORT_RETENTION_MS
  ),
 ];

 if (parsed.category === 'support') {
  statements.push(env.DB.prepare('UPDATE mu_feedback_reports SET support_request=1 WHERE id=?').bind(reportId));
 }
 if (parsed.attachment) {
  const attachmentId = crypto.randomUUID();
  const storageKey = `feedback/${reportId}/${attachmentId}.${parsed.attachment.extension}`;
  statements.push(
   env.DB.prepare(
    `INSERT INTO mu_feedback_attachments(
     id, report_id, user_id, mime_type, byte_size, sha256, storage_key, blob_data, created_at, expires_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
   ).bind(
    attachmentId,
    reportId,
    user.id,
    parsed.attachment.mimeType,
    parsed.attachment.byteSize,
    parsed.attachment.sha256,
    storageKey,
    parsed.attachment.cleanBytes,
    now,
    now + ATTACHMENT_RETENTION_MS
   )
  );

 }

 try {
  await env.DB.batch(statements);
 } catch (error) {
  if (error instanceof Error && error.message.includes('feedback attachment quota exceeded')) {
   return reply({ error: 'فضای ذخیره‌سازی پیوست‌ها پر است.' }, 507);
  }
  throw error;
 }

 const alertWork = notifyAdminTelegramNewReport(env, {
  reference,
  category: validated.category,
  createdAt: now,
 }).catch(() => { recordStagingFailure('feedback_admin_delivery_failed'); });
 if (background) background.waitUntil(alertWork);
 else await alertWork;

 return reply({ id: reportId, reference, status: 'new', createdAt: now, deduplicated: false }, 201);
}

async function handleListMyReports(req: Request, env: MultiEnv): Promise<Response> {
 if (req.method !== 'GET') return reply({ error: 'درخواست نامعتبر است.' }, 405, { Allow: 'GET' });
 const user = await currentUser(req.headers.get('cookie') || '', env);
 if (!user) return reply({ error: 'دوباره وارد حساب شو.' }, 401);

 const rows = await env.DB.prepare(
  `SELECT r.id, r.reference, r.category, r.title, r.status, r.admin_response,
    r.created_at, r.updated_at,
    (SELECT a.id FROM mu_feedback_attachments a WHERE a.report_id=r.id LIMIT 1) AS attachment_id
   FROM mu_feedback_reports r
   WHERE r.user_id=?
   ORDER BY r.created_at DESC
   LIMIT 100`
 )
  .bind(user.id)
  .all<{
   id: string;
   reference: string;
   category: FeedbackCategory;
   title: string;
   status: FeedbackStatus;
   admin_response: string;
   created_at: number;
   updated_at: number;
   attachment_id: string | null;
  }>();

 return reply({
  reports: rows.results.map(r => ({
   id: r.id,
   reference: r.reference,
   category: r.category,
   title: r.title,
   status: r.status,
   adminResponse: r.admin_response,
   createdAt: r.created_at,
   updatedAt: r.updated_at,
   hasAttachment: Boolean(r.attachment_id),
  })),
 });
}

async function handleGetAttachment(req: Request, attachmentId: string, env: MultiEnv): Promise<Response> {
 if (req.method !== 'GET') return reply({ error: 'درخواست نامعتبر است.' }, 405, { Allow: 'GET' });
 if (!UUID_PATTERN.test(attachmentId)) return reply({ error: 'شناسه پیوست معتبر نیست.' }, 400);
 const user = await currentUser(req.headers.get('cookie') || '', env);
 if (!user) return reply({ error: 'دوباره وارد حساب شو.' }, 401);

 const row = await env.DB.prepare(
  'SELECT user_id, mime_type, blob_data FROM mu_feedback_attachments WHERE id=? AND expires_at>? AND user_id=?'
 )
  .bind(attachmentId, Date.now(), user.id)
  .first<{ user_id: string; mime_type: string; blob_data: ArrayBuffer | number[] }>();
 if (!row) return reply({ error: 'پیوست پیدا نشد.' }, 404);

 const bytes = row.blob_data instanceof ArrayBuffer ? new Uint8Array(row.blob_data) : Uint8Array.from(row.blob_data);
 return new Response(bytes, {
  status: 200,
  headers: {
   'Content-Type': row.mime_type,
   'Cache-Control': 'private, no-store',
   'X-Content-Type-Options': 'nosniff',
   'Referrer-Policy': 'no-referrer',
   'Content-Security-Policy': "default-src 'none'",
   'Cross-Origin-Resource-Policy': 'same-origin',
  },
 });
}

async function loadReportForGitHub(reportId: string, env: MultiEnv) {
 return env.DB.prepare(
  'SELECT reference, category, priority, github_issue_number, github_issue_url FROM mu_feedback_reports WHERE id=? AND expires_at>?'
 )
  .bind(reportId,Date.now())
  .first<Pick<ReportRow, 'reference' | 'category' | 'priority' | 'github_issue_number' | 'github_issue_url'>>();
}

export async function handleAdminGitHub(
 req: Request,
 url: URL,
 reportId: string,
 mode: 'preview' | 'create',
 env: MultiEnv,
 actor: Actor,
): Promise<Response> {
 if (!isSameOriginPost(req, url)) return reply({ error: 'درخواست نامعتبر است.' }, 403);
 if (!UUID_PATTERN.test(reportId)) return reply({ error: 'شناسه گزارش معتبر نیست.' }, 400);

 const row = await loadReportForGitHub(reportId, env);
 if (!row) return reply({ error: 'گزارش پیدا نشد.' }, 404);

 const draft = buildSanitizedGitHubIssueDraft(row);

 if (mode === 'preview') {
  return reply({
   draft,
   alreadyCreated: Boolean(row.github_issue_number),
   githubIssueNumber: row.github_issue_number,
   githubIssueUrl: row.github_issue_url,
   githubConfigured: isGitHubFeedbackConfigured(env),
  });
 }

 if (!recent(actor)) {
  await audit(env.DB,actor.id,'feedback_github_create',reportId,'denied').run();
  return reply({code:'reauthentication_required'},403);
 }
 const body = (await readBody(req, 2048)) as Record<string, unknown> | null;
 if (body?.approved !== true) {
  return reply({ error: 'تأیید صریح مدیر برای ساخت Issue الزامی است.' }, 400);
 }
 if (row.github_issue_number) {
  return reply({
   error: 'برای این گزارش قبلاً Issue ثبت شده است.',
   githubIssueNumber: row.github_issue_number,
   githubIssueUrl: row.github_issue_url,
  }, 409);
 }
 if (!isGitHubFeedbackConfigured(env)) {
  return reply({ error: 'اتصال GitHub در سرور تنظیم نشده است.' }, 503);
 }

 // GitHub does not accept idempotency keys. Keep the claim if delivery is ambiguous.
 const [claim] = await env.DB.batch([
  env.DB.prepare(`UPDATE mu_feedback_reports SET github_issue_claimed_at=? WHERE id=? AND expires_at>?
   AND github_issue_number IS NULL AND github_issue_claimed_at IS NULL AND ${activeActor}`)
   .bind(Date.now(),reportId,Date.now(),...activeActorArgs(actor)),
  audit(env.DB,actor.id,'feedback_github_create',reportId,'attempted',true),
 ]);
 if (!claim.meta.changes) return reply({ error: 'درخواست ساخت Issue قبلاً ثبت شده است.' }, 409);

 try {
  const created = await createGitHubIssue(env, draft);
  const now = Date.now();
  const actorHash = await digest('admin:'+actor.id);
  await env.DB.batch([
   env.DB.prepare(
    'UPDATE mu_feedback_reports SET github_issue_number=?, github_issue_url=?, updated_at=? WHERE id=? AND github_issue_number IS NULL'
   ).bind(created.issueNumber, created.issueUrl, now, reportId),
   env.DB.prepare(
    'INSERT INTO mu_feedback_audit_log(id, report_id, actor_hash, action, detail_json, created_at) VALUES(?, ?, ?, ?, ?, ?)'
   ).bind(
    crypto.randomUUID(),
    reportId,
    actorHash,
    'github_issue_created',
    JSON.stringify({ issueNumber: created.issueNumber }),
    now
   ),
   audit(env.DB,actor.id,'feedback_github_create',reportId,'ok'),
  ]);
  return reply({ ok: true, githubIssueNumber: created.issueNumber, githubIssueUrl: created.issueUrl }, 201);
 } catch {
  await audit(env.DB,actor.id,'feedback_github_create',reportId,'failed').run();
  return reply({ error: 'ایجاد Issue در GitHub انجام نشد.' }, 502);
 }
}

export async function runFeedbackRetentionCleanup(env: MultiEnv): Promise<void> {
 const now = Date.now();
 await env.DB.batch([
  env.DB.prepare('DELETE FROM mu_feedback_attachments WHERE expires_at<=?').bind(now),
  env.DB.prepare('DELETE FROM mu_feedback_reports WHERE expires_at<=?').bind(now),
 ]);

}

export async function feedbackRequest(
 req: Request,
 env: MultiEnv,
 background?: { waitUntil(work: Promise<unknown>): void }
): Promise<Response> {
 const url = new URL(req.url);
 if (req.method === 'POST' && req.headers.get('origin') !== appOrigin(env)) return reply({ error: 'درخواست نامعتبر است.' }, 403);
 const path = url.pathname;

 if (path === '/api/feedback') {
  return handleSubmitReport(req, url, env, background);
 }
 if (path === '/api/feedback/mine') {
  return handleListMyReports(req, env);
 }
 if (path.startsWith('/api/feedback/attachments/')) {
  const attachmentId = path.slice('/api/feedback/attachments/'.length);
  return handleGetAttachment(req, attachmentId, env);
 }
 return reply({ error: 'مسیر پیدا نشد.' }, 404);
}

export { isFeedbackCategory, isFeedbackPriority, isFeedbackStatus };
