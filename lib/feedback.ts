// Roozama bug reporting, feature requests, private screenshot handling,
// report tracking, and protected administrator triage API.

import { appOrigin, currentUser, digest, rateLimit, readBody, readBodyBytes, RequestTooLarge, reply } from './multiuser-auth';
import { encryptFeedbackAttachment, decryptFeedbackAttachment } from './feedback-attachment-crypto';
import { recordStagingFailure } from './staging-monitoring';
import { isFeedbackAdminUser, type FeedbackAdminEnv } from './feedback-auth';
import { createGitHubIssue, isGitHubFeedbackConfigured, notifyAdminTelegramNewReport } from './feedback-integrations';
import {
 ATTACHMENT_RETENTION_MS,
 buildSanitizedGitHubIssueDraft,
 FeedbackValidationError,
 findDuplicateCandidates,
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

type AuditRow = {
 id: string;
 report_id: string;
 actor_hash: string;
 action: string;
 detail_json: string;
 created_at: number;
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
 const bytes = crypto.getRandomValues(new Uint8Array(6));
 let suffix = '';
 for (let i = 0; i < bytes.length; i++) {
  suffix += alphabet[bytes[i] % alphabet.length];
 }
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

async function storeAttachmentBytes(
 env: FeedbackAdminEnv,
 storageKey: string,
 attachment: ValidatedAttachment
) {
 const bucket = env.FEEDBACK_ATTACHMENTS_BUCKET;
 if (!bucket) return { inlineBlob: attachment.cleanBytes, encryptionKey: null };
 const now = Date.now();
 await env.DB.prepare('INSERT INTO mu_feedback_object_cleanup(storage_key, due_at) VALUES(?, ?)')
  .bind(storageKey, now + 3_600_000).run();
 const { key, ciphertext } = await encryptFeedbackAttachment(storageKey, attachment.cleanBytes);
 await bucket.put(storageKey, ciphertext);
 return { inlineBlob: null, encryptionKey: key };
}

async function handleSubmitReport(
 req: Request,
 url: URL,
 env: FeedbackAdminEnv,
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
  validated = validateReportInput(parsed);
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

 if (parsed.attachment) {
  const attachmentId = crypto.randomUUID();
  const storageKey = `feedback/${reportId}/${attachmentId}.${parsed.attachment.extension}`;
  const { inlineBlob, encryptionKey } = await storeAttachmentBytes(env, storageKey, parsed.attachment);
  statements.push(
   env.DB.prepare(
    `INSERT INTO mu_feedback_attachments(
     id, report_id, user_id, mime_type, byte_size, sha256, storage_key, blob_data, encryption_key, created_at, expires_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
   ).bind(
    attachmentId,
    reportId,
    user.id,
    parsed.attachment.mimeType,
    parsed.attachment.byteSize,
    parsed.attachment.sha256,
    storageKey,
    inlineBlob,
    encryptionKey,
    now,
    now + ATTACHMENT_RETENTION_MS
   )
  );
  if (encryptionKey) {
   statements.push(env.DB.prepare('DELETE FROM mu_feedback_object_cleanup WHERE storage_key=?').bind(storageKey));
  }
 }

 await env.DB.batch(statements);

 const alertWork = notifyAdminTelegramNewReport(env, {
  reference,
  category: validated.category,
  createdAt: now,
 }).catch(() => { recordStagingFailure('feedback_admin_delivery_failed'); });
 if (background) background.waitUntil(alertWork);
 else await alertWork;

 return reply({ id: reportId, reference, status: 'new', createdAt: now, deduplicated: false }, 201);
}

async function handleListMyReports(req: Request, env: FeedbackAdminEnv): Promise<Response> {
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

async function handleGetAttachment(req: Request, attachmentId: string, env: FeedbackAdminEnv): Promise<Response> {
 if (req.method !== 'GET') return reply({ error: 'درخواست نامعتبر است.' }, 405, { Allow: 'GET' });
 if (!UUID_PATTERN.test(attachmentId)) return reply({ error: 'شناسه پیوست معتبر نیست.' }, 400);
 const user = await currentUser(req.headers.get('cookie') || '', env);
 if (!user) return reply({ error: 'دوباره وارد حساب شو.' }, 401);

 const row = await env.DB.prepare(
  'SELECT id, user_id, mime_type, storage_key, blob_data, encryption_key FROM mu_feedback_attachments WHERE id=? AND expires_at>?'
 )
  .bind(attachmentId, Date.now())
  .first<{ id: string; user_id: string; mime_type: string; storage_key: string; blob_data: ArrayBuffer | null; encryption_key: ArrayBuffer | null }>();
 if (!row) return reply({ error: 'پیوست پیدا نشد.' }, 404);

 const allowed = row.user_id === user.id || isFeedbackAdminUser(user, env);
 if (!allowed) return reply({ error: 'دسترسی مجاز نیست.' }, 403);

 let bytes: ArrayBuffer | Uint8Array | null = null;
 if (env.FEEDBACK_ATTACHMENTS_BUCKET && row.encryption_key) {
  const object = await env.FEEDBACK_ATTACHMENTS_BUCKET.get(row.storage_key);
  if (object) bytes = await decryptFeedbackAttachment(row.storage_key, new Uint8Array(row.encryption_key), await object.arrayBuffer());
 }
 if (!bytes && row.blob_data) {
  bytes = row.blob_data instanceof Uint8Array ? row.blob_data : new Uint8Array(row.blob_data);
 }
 if (!bytes) return reply({ error: 'فایل پیوست در دسترس نیست.' }, 404);

 return new Response(bytes as BodyInit, {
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

async function requireAdmin(req: Request, env: FeedbackAdminEnv) {
 const user = await currentUser(req.headers.get('cookie') || '', env);
 if (!user) return { error: reply({ error: 'دوباره وارد حساب شو.' }, 401), user: null };
 if (!isFeedbackAdminUser(user, env)) {
  return { error: reply({ error: 'دسترسی مدیریت مجاز نیست.' }, 403), user: null };
 }
 return { error: null, user };
}

function computeStats(rows: readonly ReportRow[]) {
 const byStatus: Record<FeedbackStatus, number> = {
  new: 0,
  in_review: 0,
  needs_info: 0,
  in_progress: 0,
  resolved: 0,
  closed: 0,
 };
 let highPriorityOpen = 0;
 for (const row of rows) {
  byStatus[row.status]++;
  if ((row.priority === 'high' || row.priority === 'critical') && row.status !== 'resolved' && row.status !== 'closed') {
   highPriorityOpen++;
  }
 }
 return { total: rows.length, byStatus, highPriorityOpen };
}

function filterAdminRows(rows: readonly ReportRow[], url: URL): ReportRow[] {
 const q = sanitizeText(url.searchParams.get('q') || '', 100).toLowerCase();
 const status = url.searchParams.get('status') || '';
 const category = url.searchParams.get('category') || '';
 const priority = url.searchParams.get('priority') || '';

 return rows.filter(row => {
  if (status && row.status !== status) return false;
  if (category && row.category !== category) return false;
  if (priority && row.priority !== priority) return false;
  if (q) {
   const haystack = `${row.reference} ${row.title} ${row.description}`.toLowerCase();
   if (!haystack.includes(q)) return false;
  }
  return true;
 });
}

async function handleAdminList(req: Request, url: URL, env: FeedbackAdminEnv): Promise<Response> {
 if (req.method !== 'GET') return reply({ error: 'درخواست نامعتبر است.' }, 405, { Allow: 'GET' });
 const auth = await requireAdmin(req, env);
 if (auth.error) return auth.error;

 const [reportsRes, auditsRes] = await Promise.all([
  env.DB.prepare(
   `SELECT r.id, r.reference, r.user_id, r.category, r.title, r.description,
     r.reproduction_steps, r.diagnostics_json, r.diagnostics_consent, r.status,
     r.priority, r.duplicate_of, r.admin_response, r.internal_notes,
     r.github_issue_number, r.github_issue_url, r.created_at, r.updated_at,
     (SELECT a.id FROM mu_feedback_attachments a WHERE a.report_id=r.id LIMIT 1) AS attachment_id
    FROM mu_feedback_reports r
    ORDER BY r.created_at DESC
    LIMIT 200`
  ).all<ReportRow>(),
  env.DB.prepare(
   'SELECT id, report_id, actor_hash, action, detail_json, created_at FROM mu_feedback_audit_log ORDER BY created_at DESC LIMIT 500'
  ).all<AuditRow>(),
 ]);

 const allRows = reportsRes.results;
 const filtered = filterAdminRows(allRows, url);
 const auditMap = new Map<string, AuditRow[]>();
 for (const entry of auditsRes.results) {
  const list = auditMap.get(entry.report_id) || [];
  list.push(entry);
  auditMap.set(entry.report_id, list);
 }

 return reply({
  isAdmin: true,
  githubConfigured: isGitHubFeedbackConfigured(env),
  stats: computeStats(allRows),
  reports: filtered.map(row => ({
   id: row.id,
   reference: row.reference,
   category: row.category,
   title: row.title,
   description: row.description,
   reproductionSteps: row.reproduction_steps,
   diagnostics: parseJsonSafe<AllowedDiagnostics>(row.diagnostics_json),
   status: row.status,
   priority: row.priority,
   duplicateOf: row.duplicate_of,
   adminResponse: row.admin_response,
   internalNotes: row.internal_notes,
   githubIssueNumber: row.github_issue_number,
   githubIssueUrl: row.github_issue_url,
   attachmentId: row.attachment_id,
   createdAt: row.created_at,
   updatedAt: row.updated_at,
   duplicateCandidates: findDuplicateCandidates(row, allRows),
   auditHistory: (auditMap.get(row.id) || []).map(a => ({
    id: a.id,
    action: a.action,
    detail: parseJsonSafe<Record<string, unknown>>(a.detail_json) || {},
    createdAt: a.created_at,
   })),
  })),
 });
}

async function handleAdminUpdate(
 req: Request,
 url: URL,
 reportId: string,
 env: FeedbackAdminEnv
): Promise<Response> {
 if (!isSameOriginPost(req, url)) return reply({ error: 'درخواست نامعتبر است.' }, 403);
 if (!UUID_PATTERN.test(reportId)) return reply({ error: 'شناسه گزارش معتبر نیست.' }, 400);
 const auth = await requireAdmin(req, env);
 if (auth.error || !auth.user) return auth.error!;

 const body = (await readBody(req, 16384)) as Record<string, unknown>;
 const existing = await env.DB.prepare('SELECT id, status, priority, duplicate_of, admin_response, internal_notes FROM mu_feedback_reports WHERE id=?')
  .bind(reportId)
  .first<{ id: string; status: FeedbackStatus; priority: FeedbackPriority; duplicate_of: string | null; admin_response: string; internal_notes: string }>();
 if (!existing) return reply({ error: 'گزارش پیدا نشد.' }, 404);

 const nextStatus = body.status !== undefined ? body.status : existing.status;
 const nextPriority = body.priority !== undefined ? body.priority : existing.priority;
 if (!isFeedbackStatus(nextStatus)) return reply({ error: 'وضعیت معتبر نیست.' }, 400);
 if (!isFeedbackPriority(nextPriority)) return reply({ error: 'اولویت معتبر نیست.' }, 400);

 let nextDuplicate: string | null = existing.duplicate_of;
 if (body.duplicateOf !== undefined) {
  if (body.duplicateOf === null || body.duplicateOf === '') {
   nextDuplicate = null;
  } else if (typeof body.duplicateOf === 'string' && UUID_PATTERN.test(body.duplicateOf) && body.duplicateOf !== reportId) {
   const target = await env.DB.prepare('SELECT id FROM mu_feedback_reports WHERE id=?').bind(body.duplicateOf).first();
   if (!target) return reply({ error: 'گزارش مرجع تکراری پیدا نشد.' }, 400);
   nextDuplicate = body.duplicateOf;
  } else {
   return reply({ error: 'شناسه گزارش تکراری معتبر نیست.' }, 400);
  }
 }

 const nextResponse = body.adminResponse !== undefined ? sanitizeText(body.adminResponse, 2000) : existing.admin_response;
 const nextNotes = body.internalNotes !== undefined ? sanitizeText(body.internalNotes, 3000) : existing.internal_notes;
 const now = Date.now();
 const actorHash = await digest(`admin:${auth.user.id}`);

 const changes: Record<string, unknown> = {};
 if (nextStatus !== existing.status) changes.status = { from: existing.status, to: nextStatus };
 if (nextPriority !== existing.priority) changes.priority = { from: existing.priority, to: nextPriority };
 if (nextDuplicate !== existing.duplicate_of) changes.duplicateOf = nextDuplicate;
 if (nextResponse !== existing.admin_response) changes.adminResponseUpdated = true;
 if (nextNotes !== existing.internal_notes) changes.internalNotesUpdated = true;

 await env.DB.batch([
  env.DB.prepare(
   'UPDATE mu_feedback_reports SET status=?, priority=?, duplicate_of=?, admin_response=?, internal_notes=?, updated_at=? WHERE id=?'
  ).bind(nextStatus, nextPriority, nextDuplicate, nextResponse, nextNotes, now, reportId),
  env.DB.prepare(
   'INSERT INTO mu_feedback_audit_log(id, report_id, actor_hash, action, detail_json, created_at) VALUES(?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), reportId, actorHash, 'report_updated', JSON.stringify(changes), now),
 ]);

 return reply({ ok: true, updatedAt: now });
}

async function loadReportForGitHub(reportId: string, env: FeedbackAdminEnv) {
 return env.DB.prepare(
  'SELECT reference, category, priority, github_issue_number, github_issue_url FROM mu_feedback_reports WHERE id=?'
 )
  .bind(reportId)
  .first<Pick<ReportRow, 'reference' | 'category' | 'priority' | 'github_issue_number' | 'github_issue_url'>>();
}

async function handleAdminGitHub(
 req: Request,
 url: URL,
 reportId: string,
 mode: 'preview' | 'create',
 env: FeedbackAdminEnv
): Promise<Response> {
 if (!isSameOriginPost(req, url)) return reply({ error: 'درخواست نامعتبر است.' }, 403);
 if (!UUID_PATTERN.test(reportId)) return reply({ error: 'شناسه گزارش معتبر نیست.' }, 400);
 const auth = await requireAdmin(req, env);
 if (auth.error || !auth.user) return auth.error!;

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
 const claim = await env.DB.prepare(
  'UPDATE mu_feedback_reports SET github_issue_claimed_at=? WHERE id=? AND github_issue_number IS NULL AND github_issue_claimed_at IS NULL RETURNING id'
 ).bind(Date.now(), reportId).first<{ id: string }>();
 if (!claim) return reply({ error: 'درخواست ساخت Issue قبلاً ثبت شده است.' }, 409);

 try {
  const created = await createGitHubIssue(env, draft);
  const now = Date.now();
  const actorHash = await digest(`admin:${auth.user.id}`);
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
  ]);
  return reply({ ok: true, githubIssueNumber: created.issueNumber, githubIssueUrl: created.issueUrl }, 201);
 } catch {
  return reply({ error: 'ایجاد Issue در GitHub انجام نشد.' }, 502);
 }
}

export async function runFeedbackRetentionCleanup(env: FeedbackAdminEnv): Promise<void> {
 const now = Date.now();
 await env.DB.batch([
  env.DB.prepare('DELETE FROM mu_feedback_attachments WHERE expires_at<=?').bind(now),
  env.DB.prepare('DELETE FROM mu_feedback_reports WHERE expires_at<=?').bind(now),
 ]);
 const pending = await env.DB.prepare('SELECT storage_key FROM mu_feedback_object_cleanup WHERE due_at<=? ORDER BY due_at LIMIT 50')
  .bind(now).all<{ storage_key: string }>();
 if (!pending.results.length) return;
 const bucket = env.FEEDBACK_ATTACHMENTS_BUCKET;
 if (!bucket) throw new Error('Feedback attachment storage is unavailable');
 let failed = false;
 for (const { storage_key } of pending.results) {
  try {
   await bucket.delete(storage_key);
   await env.DB.prepare('DELETE FROM mu_feedback_object_cleanup WHERE storage_key=?').bind(storage_key).run();
  } catch {
   failed = true;
  }
 }
 if (failed) throw new Error('Feedback attachment cleanup will retry');
}

export async function feedbackRequest(
 req: Request,
 env: FeedbackAdminEnv,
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
 if (path === '/api/admin/feedback') {
  return handleAdminList(req, url, env);
 }
 const adminMatch = /^\/api\/admin\/feedback\/([^/]+)\/(update|github-preview|github-issue)$/.exec(path);
 if (adminMatch) {
  const [, reportId, action] = adminMatch;
  if (action === 'update') return handleAdminUpdate(req, url, reportId, env);
  return handleAdminGitHub(req, url, reportId, action === 'github-preview' ? 'preview' : 'create', env);
 }
 return reply({ error: 'مسیر پیدا نشد.' }, 404);
}

export { isFeedbackCategory, isFeedbackPriority, isFeedbackStatus };
