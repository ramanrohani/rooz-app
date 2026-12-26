/* eslint-disable @typescript-eslint/no-explicit-any */
import {disabledCleanupHasNoWork,disabledGoogleResponse,googleOmitted,LIMITED_GOOGLE_CODE,LIMITED_GOOGLE_MESSAGE} from './staging-integration-mode';
import {recordStagingFailure} from './staging-monitoring';
import {
 appOrigin,
 currentUser,
 digest,
 randomToken,
 rateLimit,
 readBody,
 reply,
 sessionCookie,
 type MultiEnv,
} from './multiuser-auth';
import {
 constantTimeEqual,
 decryptSecret,
 encryptSecret,
 generatePkcePair,
 hasValidEncryptionKey,
} from './google-calendar-crypto';
import {
 addIsoDays,
 computeEventSyncHash,
 extractOriginalStartDate,
 normalizeGoogleEventToRooz,
 roozEventToGooglePayload,
 type GoogleApiEvent,
} from './google-calendar-events';

export type GoogleCalendarEnv = MultiEnv & {
 GOOGLE_CLIENT_ID?: string;
 GOOGLE_CLIENT_SECRET?: string;
 GOOGLE_REDIRECT_URI?: string;
 GOOGLE_TOKEN_ENCRYPTION_KEY?: string;
};

export const GOOGLE_REQUIRED_SCOPES = [
 'https://www.googleapis.com/auth/calendar.events',
 'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

const OAUTH_STATE_TTL_MS = 10 * 60_000;
const REFRESH_LEASE_MS = 20_000;
const SYNC_LEASE_MS = 90_000;
const OUTBOX_LEASE_MS = 45_000;
const MAX_OUTBOX_ATTEMPTS = 6;
const AUTO_SYNC_POLL_FALLBACK_MS = 10 * 60_000;
const WATCH_RENEW_THRESHOLD_MS = 24 * 3600_000;

// In-isolate singleflight map complements the cross-isolate D1 refresh lock.
const inFlightTokenRefreshes = new Map<string, Promise<string>>();

class GoogleApiError extends Error {
 status: number;
 code: string;
 retryable: boolean;
 constructor(status: number, code: string, message: string, retryable = false) {
  super(message);
  this.status = status;
  this.code = code;
  this.retryable = retryable;
 }
}

class GoogleSyncPaused extends GoogleApiError {
 constructor() {
  super(403, 'ACCOUNT_SUSPENDED', 'همگام‌سازی تقویم گوگل برای این حساب موقتاً متوقف است.');
 }
}

async function googleSyncPaused(db: D1Database, userId: string):Promise<boolean> {
 return Boolean(await db.prepare('SELECT 1 FROM ops_user_state WHERE user_id=? AND suspended=1').bind(userId).first());
}

async function requireGoogleSyncActive(db: D1Database, userId: string):Promise<void> {
 if (await googleSyncPaused(db, userId)) throw new GoogleSyncPaused();
}

async function requireConnectionSyncActive(db:D1Database,connectionId:string):Promise<void> {
 const current=await db.prepare('SELECT COALESCE(o.suspended,0) AS suspended FROM mu_gcal_connections c LEFT JOIN ops_user_state o ON o.user_id=c.user_id WHERE c.id=?')
  .bind(connectionId).first<{suspended:number}>();
 if (!current) throw new GoogleApiError(401, 'NOT_CONNECTED', 'اتصال تقویم گوگل فعال نیست.');
 if (current.suspended) throw new GoogleSyncPaused();
}

function extractSessionToken(cookieHeader: string): string | null {
 const token = cookieHeader
  .split(';')
  .map(v => v.trim())
  .find(v => v.startsWith(sessionCookie + '='))
  ?.slice(sessionCookie.length + 1);
 if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
 return token;
}

export function checkGoogleBindings(env: GoogleCalendarEnv): {
 ok: boolean;
 code?: string;
 error?: string;
 redirectUri?: string;
} {
 if(googleOmitted(env))return {ok:false,code:LIMITED_GOOGLE_CODE,error:LIMITED_GOOGLE_MESSAGE};
 let origin: string;
 try {
  origin = appOrigin(env);
 } catch {
  return { ok: false, code: 'APP_ORIGIN_INVALID', error: 'آدرس اصلی سرویس به‌درستی تنظیم نشده است.' };
 }
 const expectedCallback = `${origin}/api/google-calendar/callback`;
 if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
  return {
   ok: false,
   code: 'OAUTH_BINDINGS_MISSING',
   error: 'تنظیمات اتصال تقویم گوگل در سرور کامل نیست (شناسه یا کلید OAuth ثبت نشده است).',
  };
 }
 let parsedRedirect: URL;
 try {
  parsedRedirect = new URL(env.GOOGLE_REDIRECT_URI);
 } catch {
  return { ok: false, code: 'REDIRECT_URI_INVALID', error: 'نشانی بازگشت (Redirect URI) تقویم گوگل معتبر نیست.' };
 }
 if (parsedRedirect.protocol !== 'https:' || parsedRedirect.href !== expectedCallback) {
  return {
   ok: false,
   code: 'REDIRECT_URI_MISMATCH',
   error: 'نشانی بازگشت تقویم گوگل با دامنهٔ محیط فعلی مطابقت ندارد.',
  };
 }
 if (!hasValidEncryptionKey(env.GOOGLE_TOKEN_ENCRYPTION_KEY)) {
  return {
   ok: false,
   code: 'ENCRYPTION_KEY_MISSING',
   error: 'کلید رمزنگاری توکن‌های گوگل (GOOGLE_TOKEN_ENCRYPTION_KEY) هنوز روی سرور تنظیم نشده است.',
  };
 }
 return { ok: true, redirectUri: expectedCallback };
}

function safeSettingsRedirect(env: GoogleCalendarEnv, statusParam: string): Response {
 let base = 'https://therealraman.shop';
 try {
  base = appOrigin(env);
 } catch {
  /* fallback handled */
 }
 const target = `${base}/?page=settings&gcal=${encodeURIComponent(statusParam)}`;
 return new Response(null, {
  status: 302,
  headers: {
   Location: target,
   'Cache-Control': 'private, no-store',
   'Referrer-Policy': 'no-referrer',
  },
 });
}

function oauthFailure(env: GoogleCalendarEnv, code: string, status?: number): Response {
 console.warn({ component: 'rooz-staging', event: 'google_oauth_failed', code, status });
 return safeSettingsRedirect(env, code);
}

function computeBackoffMs(attempts: number): number {
 const base = Math.min(30 * 60_000, 15_000 * Math.pow(2, Math.max(0, attempts - 1)));
 const jitter = Math.floor(Math.random() * 5000);
 return base + jitter;
}

async function sleep(ms: number): Promise<void> {
 await new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithControlledRetry(
 url: string,
 init: RequestInit,
 maxRetries = 2,
 beforeAttempt?: () => Promise<void>
): Promise<Response> {
 let attempt = 0;
 while (true) {
  // Recheck before every outbound attempt, not just when selecting Cron work.
  await beforeAttempt?.();
  try {
   const res = await fetch(url, {
    ...init,
    // Reject redirects without forwarding credentials, including on Workers
    // compatibility dates that do not support the native error mode.
    redirect: 'manual',
    signal: AbortSignal.timeout(12_000),
   });
   if (res.status >= 300 && res.status < 400) {
    throw new GoogleApiError(502, 'PROVIDER_REDIRECT', 'گوگل پاسخ معتبر برای این درخواست نداد.');
   }
   if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
    attempt++;
    const retryHeader = Number(res.headers.get('Retry-After') || '0');
     const delay = retryHeader > 0 && retryHeader <= 5 ? retryHeader * 1000 : 250 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
    await sleep(delay);
    continue;
   }
   return res;
  } catch (err) {
   if (err instanceof GoogleApiError) throw err;
   if (attempt < maxRetries) {
    attempt++;
     await sleep(200 * attempt + Math.floor(Math.random() * 120));
    continue;
   }
   throw new GoogleApiError(503, 'NETWORK_ERROR', 'ارتباط با سرویس تقویم گوگل برقرار نشد؛ اتصال شبکه را بررسی کن.', true);
  }
 }
}

function hasAllRequiredScopes(scopeStr: string): boolean {
 const granted = new Set(scopeStr.split(/\s+/).map(s => s.trim()).filter(Boolean));
 return GOOGLE_REQUIRED_SCOPES.every(reqScope => granted.has(reqScope));
}

async function revokeGoogleTokenBestEffort(token: string): Promise<boolean> {
 try {
  const res = await fetch(GOOGLE_REVOKE_ENDPOINT, {
   method: 'POST',
   redirect: 'manual',
   headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
   body: new URLSearchParams({ token }).toString(),
   signal: AbortSignal.timeout(8000),
  });
  return res.ok;
 } catch {
  return false;
 }
}

export async function cleanupDeletedGoogleAccount(env:GoogleCalendarEnv,job:{
 user_id:string; access_token_enc:string; refresh_token_enc:string; channels:string; attempts:number;
}, stopWatchesOnly=false){
 if(googleOmitted(env))return disabledCleanupHasNoWork(job);
 const read=async(cipher:string,purpose:'access_token'|'refresh_token')=>
  cipher?decryptSecret(cipher,env.GOOGLE_TOKEN_ENCRYPTION_KEY,job.user_id,purpose).catch(()=>''):'';
 const refresh=await read(job.refresh_token_enc,'refresh_token');
 let access=await read(job.access_token_enc,'access_token');
 const channels=JSON.parse(job.channels) as {id:string;resourceId:string}[];
 // A watch may outlive the access token. Refresh only for stopping watches.
 if(channels.length&&refresh&&env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET){
  try{
   const response=await fetchWithControlledRetry(GOOGLE_TOKEN_ENDPOINT,{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({
     grant_type:'refresh_token',refresh_token:refresh,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
    }).toString(),
   },0);
   if(response.ok){
    const data=await response.json() as {access_token?:string};
    access=data.access_token||access;
   }
  }catch{ /* Try the last stored access token. */ }
 }
 let stopped=!channels.length||!!access;
 for(let i=0;access&&i<channels.length;i+=5){
  const outcomes=await Promise.all(channels.slice(i,i+5).map(async channel=>{
   try{
    const response=await fetchWithControlledRetry(GOOGLE_CALENDAR_API+'/channels/stop',{
     method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(channel),
    },0);
    return response.ok||[404,410].includes(response.status);
   }catch{return false}
  }));
  stopped=stopped&&outcomes.every(Boolean);
 }
 if (stopWatchesOnly) return stopped;
 const token=refresh||access;
 // Keep credentials for a bounded retry if some watches could not be stopped.
 if(!stopped&&job.attempts<3)return false;
 const revoked=token?await revokeGoogleTokenBestEffort(token):!job.refresh_token_enc&&!job.access_token_enc;
 return stopped&&revoked;
}

async function getValidAccessToken(
 env: GoogleCalendarEnv,
 connectionId: string,
 forceRefresh = false
): Promise<string> {
 const db = env.DB;
 const now = Date.now();
 const conn = await db
  .prepare('SELECT * FROM mu_gcal_connections WHERE id=?')
  .bind(connectionId)
  .first<any>();
 if (!conn || conn.status === 'disconnected') {
  throw new GoogleApiError(401, 'NOT_CONNECTED', 'اتصال تقویم گوگل فعال نیست.');
 }
 await requireGoogleSyncActive(db, conn.user_id);
 if (conn.status === 'reauth_required') {
  throw new GoogleApiError(401, 'REAUTH_REQUIRED', conn.last_error_message || 'نیاز به اتصال مجدد تقویم گوگل است.');
 }
 if (!forceRefresh && conn.token_expires_at > now + 60_000) {
  return decryptSecret(conn.access_token_enc, env.GOOGLE_TOKEN_ENCRYPTION_KEY, conn.user_id, 'access_token');
 }

 const existingFlight = inFlightTokenRefreshes.get(connectionId);
 if (existingFlight) return existingFlight;

 const refreshPromise = (async () => {
  const lockOwner = randomToken().slice(0, 24);
  const lockNow = Date.now();
  const claim = await db
   .prepare(
    "UPDATE mu_gcal_connections SET refresh_lock_owner=?, refresh_lock_until=? WHERE id=? AND refresh_lock_until<? AND status<>'disconnected' AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=mu_gcal_connections.user_id AND o.suspended=1)"
   )
   .bind(lockOwner, lockNow + REFRESH_LEASE_MS, connectionId, lockNow)
   .run();

  if (!claim.meta.changes) {
   // Another Worker isolate is refreshing right now; wait briefly and read updated token.
   for (let waitStep = 0; waitStep < 6; waitStep++) {
    await sleep(120 * (waitStep + 1));
    await requireGoogleSyncActive(db, conn.user_id);
    const latest = await db
     .prepare('SELECT * FROM mu_gcal_connections WHERE id=?')
     .bind(connectionId)
     .first<any>();
    if (!latest || latest.status === 'disconnected') throw new GoogleApiError(401, 'NOT_CONNECTED', 'اتصال تقویم گوگل پیدا نشد.');
    if (latest.status === 'reauth_required') {
     throw new GoogleApiError(401, 'REAUTH_REQUIRED', latest.last_error_message || 'نیاز به اتصال مجدد تقویم گوگل است.');
    }
    if (latest.token_expires_at > Date.now() + 30_000 && latest.refresh_lock_until <= Date.now()) {
     return decryptSecret(latest.access_token_enc, env.GOOGLE_TOKEN_ENCRYPTION_KEY, latest.user_id, 'access_token');
    }
   }
   throw new GoogleApiError(503, 'REFRESH_BUSY', 'در حال تازه‌سازی مجوز گوگل؛ چند ثانیه بعد دوباره تلاش کن.', true);
  }

  try {
   const freshConn = await db
    .prepare('SELECT * FROM mu_gcal_connections WHERE id=?')
    .bind(connectionId)
    .first<any>();
   if (!freshConn || freshConn.status === 'disconnected') throw new GoogleApiError(401, 'NOT_CONNECTED', 'اتصال تقویم گوگل پیدا نشد.');
   if (freshConn.status === 'reauth_required') {
    throw new GoogleApiError(401, 'REAUTH_REQUIRED', freshConn.last_error_message || 'نیاز به اتصال مجدد تقویم گوگل است.');
   }
   if (!forceRefresh && freshConn.token_expires_at > Date.now() + 60_000) {
    return decryptSecret(freshConn.access_token_enc, env.GOOGLE_TOKEN_ENCRYPTION_KEY, freshConn.user_id, 'access_token');
   }
   const refreshToken = await decryptSecret(
    freshConn.refresh_token_enc,
    env.GOOGLE_TOKEN_ENCRYPTION_KEY,
    freshConn.user_id,
    'refresh_token'
   );
   const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID || '',
    client_secret: env.GOOGLE_CLIENT_SECRET || '',
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
   });
   const res = await fetchWithControlledRetry(
    GOOGLE_TOKEN_ENDPOINT,
    {
     method: 'POST',
     headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
     body: body.toString(),
    },
    1,
    () => requireGoogleSyncActive(db, freshConn.user_id)
   );
   // Keep bookkeeping for a token exchange already dispatched; Calendar calls
   // still recheck suspension before using the refreshed credential.
   let payload: any = {};
   try {
    payload = await res.json();
   } catch {
    payload = {};
   }
   if (!res.ok || !payload.access_token) {
    await requireGoogleSyncActive(db,freshConn.user_id);
    const errType = String(payload.error || '');
    if (res.status === 400 && errType === 'invalid_grant') {
     const msg =
      'دسترسی تقویم گوگل منقضی یا لغو شده است (در حالت آزمایشی گوگل، مجوز هر ۷ روز نیاز به تمدید دارد). لطفاً «اتصال مجدد» را بزن.';
     await db
      .prepare(
       "UPDATE mu_gcal_connections SET status='reauth_required', status_reason='token_expired_or_revoked', last_error_code='INVALID_GRANT', last_error_message=?, last_error_at=?, updated_at=? WHERE id=?"
      )
      .bind(msg, Date.now(), Date.now(), connectionId)
      .run();
     throw new GoogleApiError(401, 'INVALID_GRANT', msg, false);
    }
    throw new GoogleApiError(
     res.status === 429 ? 429 : 502,
     'TOKEN_REFRESH_FAILED',
     res.status === 429
      ? 'سقف درخواست‌های گوگل موقتاً پر شده است؛ کمی بعد تلاش کن.'
      : 'تمدید خودکار دسترسی تقویم گوگل انجام نشد؛ دوباره تلاش کن.',
     true
    );
   }
   if (typeof payload.scope === 'string' && !hasAllRequiredScopes(payload.scope)) {
    const msg = 'مجوزهای لازم تقویم گوگل ناقص است. لطفاً با «اتصال مجدد» دسترسی کامل به تقویم را تأیید کن.';
    await db
     .prepare(
      "UPDATE mu_gcal_connections SET status='reauth_required', status_reason='missing_scopes', last_error_code='MISSING_SCOPES', last_error_message=?, last_error_at=?, updated_at=? WHERE id=?"
     )
     .bind(msg, Date.now(), Date.now(), connectionId)
     .run();
    throw new GoogleApiError(403, 'MISSING_SCOPES', msg, false);
   }

   const accessEnc = await encryptSecret(
    String(payload.access_token),
    env.GOOGLE_TOKEN_ENCRYPTION_KEY,
    freshConn.user_id,
    'access_token'
   );
   // Preserve existing refresh token when Google omits a replacement.
   const refreshEnc =
    typeof payload.refresh_token === 'string' && payload.refresh_token.trim()
     ? await encryptSecret(
        payload.refresh_token.trim(),
        env.GOOGLE_TOKEN_ENCRYPTION_KEY,
        freshConn.user_id,
        'refresh_token'
       )
     : freshConn.refresh_token_enc;
   const expiresInSec = Math.max(60, Number(payload.expires_in || 3600));
   const updatedNow = Date.now();
   await db
    .prepare(
     "UPDATE mu_gcal_connections SET access_token_enc=?, refresh_token_enc=?, token_expires_at=?, granted_scopes=COALESCE(?, granted_scopes), status='connected', status_reason='', updated_at=? WHERE id=?"
    )
    .bind(
     accessEnc,
     refreshEnc,
     updatedNow + expiresInSec * 1000,
     typeof payload.scope === 'string' ? payload.scope : null,
     updatedNow,
     connectionId
    )
    .run();
   return String(payload.access_token);
  } finally {
   await db
    .prepare('UPDATE mu_gcal_connections SET refresh_lock_until=0 WHERE id=? AND refresh_lock_owner=?')
    .bind(connectionId, lockOwner)
    .run();
  }
 })();

 inFlightTokenRefreshes.set(connectionId, refreshPromise);
 try {
  return await refreshPromise;
 } finally {
  inFlightTokenRefreshes.delete(connectionId);
 }
}

async function googleApiCall(
 env: GoogleCalendarEnv,
 connectionId: string,
 path: string,
 init: RequestInit = {},
 maxRetries = 2
): Promise<{ status: number; data: any; headers: Headers }> {
 let token = await getValidAccessToken(env, connectionId, false);
 for (let authAttempt = 0; authAttempt < 2; authAttempt++) {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
   headers.set('Content-Type', 'application/json');
  }
  const res = await fetchWithControlledRetry(`${GOOGLE_CALENDAR_API}${path}`, { ...init, headers }, maxRetries,
   () => requireConnectionSyncActive(env.DB,connectionId));
  if ((init.method || 'GET') === 'GET' || !res.ok) {
   try {await requireConnectionSyncActive(env.DB,connectionId)}
   catch(err){await res.body?.cancel().catch(()=>{});throw err}
  }
  if (res.status === 401 && authAttempt === 0) {
   token = await getValidAccessToken(env, connectionId, true);
   continue;
  }
  if (res.status === 204) {
   return { status: 204, data: null, headers: res.headers };
  }
  let data: any = null;
  try {
   data = await res.json();
  } catch {
   data = null;
  }
  if (!res.ok) {
   const reason = String(data?.error?.errors?.[0]?.reason || data?.error?.status || '');
   if (res.status === 401) {
    const msg = 'نشست دسترسی گوگل معتبر نیست. لطفاً «اتصال مجدد» را انجام بده.';
    await env.DB.prepare(
     "UPDATE mu_gcal_connections SET status='reauth_required', status_reason='unauthorized', last_error_code='UNAUTHORIZED', last_error_message=?, last_error_at=?, updated_at=? WHERE id=?"
    )
     .bind(msg, Date.now(), Date.now(), connectionId)
     .run();
    throw new GoogleApiError(401, 'UNAUTHORIZED', msg, false);
   }
   if (res.status === 403 && (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded' || reason === 'quotaExceeded')) {
    throw new GoogleApiError(429, 'RATE_LIMITED', 'محدودیت نرخ درخواست تقویم گوگل فعال شد؛ کمی بعد دوباره تلاش می‌شود.', true);
   }
   if (res.status === 403 && reason === 'insufficientPermissions') {
    const msg = 'مجوز دسترسی به تقویم گوگل تغییر کرده یا کافی نیست. لطفاً «اتصال مجدد» را بزن.';
    await env.DB.prepare(
     "UPDATE mu_gcal_connections SET status='reauth_required', status_reason='insufficient_permissions', last_error_code='INSUFFICIENT_PERMISSIONS', last_error_message=?, last_error_at=?, updated_at=? WHERE id=?"
    )
     .bind(msg, Date.now(), Date.now(), connectionId)
     .run();
    throw new GoogleApiError(403, 'INSUFFICIENT_PERMISSIONS', msg, false);
   }
   return { status: res.status, data, headers: res.headers };
  }
  return { status: res.status, data, headers: res.headers };
 }
 throw new GoogleApiError(401, 'UNAUTHORIZED', 'احراز هویت تقویم گوگل ناموفق بود.');
}

async function fetchCalendarListWithToken(accessToken: string): Promise<any[]> {
 const items: any[] = [];
 let pageToken = '';
 for (let page = 0; page < 10; page++) {
  const qs = new URLSearchParams({ maxResults: '250', showDeleted: 'false', showHidden: 'true' });
  if (pageToken) qs.set('pageToken', pageToken);
  const res = await fetchWithControlledRetry(`${GOOGLE_CALENDAR_API}/users/me/calendarList?${qs.toString()}`, {
   method: 'GET',
   headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
   const body = await res.json().catch(() => null) as { error?: { errors?: unknown; details?: unknown } } | null;
   const legacy = body?.error?.errors;
   const details = body?.error?.details;
   const disabled = res.status === 403 && (
    (Array.isArray(legacy) && legacy.some(entry => entry?.reason === 'accessNotConfigured' || entry?.reason === 'serviceDisabled')) ||
    (Array.isArray(details) && details.some(entry => entry?.reason === 'SERVICE_DISABLED'))
   );
   throw new GoogleApiError(res.status, disabled ? 'API_DISABLED' : 'CALENDAR_LIST_FAILED', 'دریافت فهرست تقویم‌های گوگل انجام نشد.');
  }
  const data: any = await res.json();
  if (Array.isArray(data.items)) items.push(...data.items.filter((item: {primary?: boolean; hidden?: boolean}) => item?.primary || !item?.hidden));
  if (!data.nextPageToken) return items;
  pageToken = String(data.nextPageToken);
 }
 throw new GoogleApiError(502, 'CALENDAR_LIST_INCOMPLETE', 'فهرست تقویم‌های گوگل کامل دریافت نشد.');
}

export async function refreshConnectionCalendars(
 env: GoogleCalendarEnv,
 connectionId: string,
 userId: string
): Promise<{ calendars: any[]; permissionWarning?: string }> {
 if(googleOmitted(env))throw new GoogleApiError(503,LIMITED_GOOGLE_CODE,LIMITED_GOOGLE_MESSAGE);
 const db = env.DB;
 const items: any[] = [];
 let pageToken = '';
 for (let page = 0; page < 10; page++) {
  const qs = new URLSearchParams({ maxResults: '250', showDeleted: 'false', showHidden: 'false' });
  if (pageToken) qs.set('pageToken', pageToken);
  const res = await googleApiCall(env, connectionId, `/users/me/calendarList?${qs.toString()}`, { method: 'GET' });
  if (res.status !== 200) {
   throw new GoogleApiError(res.status, 'CALENDAR_LIST_FAILED', 'دریافت فهرست تقویم‌های گوگل ناموفق بود.');
  }
  if (Array.isArray(res.data?.items)) items.push(...res.data.items);
  if (!res.data?.nextPageToken) break;
  pageToken = String(res.data.nextPageToken);
 }

 await requireGoogleSyncActive(db,userId);
 const now = Date.now();
 const seenIds = new Set<string>();
 let primaryEmail = '';
 let primaryLabel = '';

 for (const item of items) {
  if (!item?.id || typeof item.id !== 'string') continue;
  const calId = item.id;
  seenIds.add(calId);
  const role = String(item.accessRole || 'reader');
  const isWritable = role === 'owner' || role === 'writer' ? 1 : 0;
  const isPrimary = item.primary === true ? 1 : 0;
  const summary = String(item.summaryOverride || item.summary || calId).trim().slice(0, 160);
  const tz = typeof item.timeZone === 'string' && item.timeZone.trim() ? item.timeZone.trim() : 'Asia/Tehran';
  const color = typeof item.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.backgroundColor) ? item.backgroundColor : '#AFCBE6';
  if (isPrimary) {
   primaryEmail = calId.includes('@') ? calId : '';
   primaryLabel = summary;
  }
  await db
   .prepare(
    `INSERT INTO mu_gcal_calendars(connection_id, user_id, calendar_id, summary, time_zone, access_role, is_primary, is_writable, background_color, selected_import, remote_deleted, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
     ON CONFLICT(connection_id, calendar_id) DO UPDATE SET
      summary=excluded.summary,
      time_zone=excluded.time_zone,
      access_role=excluded.access_role,
      is_primary=excluded.is_primary,
      is_writable=excluded.is_writable,
      background_color=excluded.background_color,
      remote_deleted=0,
      updated_at=excluded.updated_at`
   )
   .bind(connectionId, userId, calId, summary, tz, role, isPrimary, isWritable, color, now)
   .run();
 }

 if (primaryEmail || primaryLabel) {
  await db
   .prepare(
    'UPDATE mu_gcal_connections SET google_account_email=CASE WHEN ?<>\'\' THEN ? ELSE google_account_email END, google_account_label=CASE WHEN ?<>\'\' THEN ? ELSE google_account_label END, updated_at=? WHERE id=?'
   )
   .bind(primaryEmail, primaryEmail, primaryLabel, primaryLabel, now, connectionId)
   .run();
 }

 // Detect deleted or revoked calendars.
 const existingRows = (
  await db
   .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=?')
   .bind(connectionId)
   .all<any>()
 ).results;
 const conn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE id=?').bind(connectionId).first<any>();
 let permissionWarning = '';

 for (const row of existingRows) {
  if (!seenIds.has(row.calendar_id)) {
   if (row.selected_import || conn?.export_calendar_id === row.calendar_id) {
    permissionWarning = `تقویم «${row.summary}» در گوگل حذف شده یا دسترسی آن برداشته شده است؛ تنظیمات تقویم را بررسی کن.`;
   }
   await db
    .prepare('UPDATE mu_gcal_calendars SET remote_deleted=1, selected_import=0, sync_token=NULL, updated_at=? WHERE connection_id=? AND calendar_id=?')
    .bind(now, connectionId, row.calendar_id)
    .run();
  }
 }

 // Check if configured export destination lost write permission or was deleted.
 if (conn?.export_calendar_id) {
  const exportCal = await db
   .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND calendar_id=?')
   .bind(connectionId, conn.export_calendar_id)
   .first<any>();
  if (!exportCal || exportCal.remote_deleted || !exportCal.is_writable) {
   permissionWarning =
    permissionWarning ||
    'تقویم مقصد ارسال دیگر قابل‌ویرایش یا در دسترس نیست. لطفاً یک تقویم قابل‌ویرایش جدید انتخاب کن.';
   await db
    .prepare('UPDATE mu_gcal_connections SET export_calendar_id=NULL, last_error_code=?, last_error_message=?, last_error_at=?, updated_at=? WHERE id=?')
    .bind('EXPORT_CALENDAR_UNWRITABLE', permissionWarning, now, now, connectionId)
    .run();
  }
 }

 const updatedCalendars = (
  await db
   .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND remote_deleted=0 ORDER BY is_primary DESC, summary ASC')
   .bind(connectionId)
   .all<any>()
 ).results;

 return { calendars: updatedCalendars, ...(permissionWarning ? { permissionWarning } : {}) };
}

async function stopWatchChannelBestEffort(env: GoogleCalendarEnv, channel: any): Promise<void> {
 try {
  if (channel.resource_id && channel.status === 'active') {
   await googleApiCall(
    env,
    channel.connection_id,
    '/channels/stop',
    {
     method: 'POST',
     body: JSON.stringify({ id: channel.channel_id, resourceId: channel.resource_id }),
    },
    0
   );
  }
 } catch (err) {
  // A pause preserves the connection and the current local watch checkpoint.
  if (err instanceof GoogleSyncPaused) throw err;
  /* Channel may already be expired or revoked; always clean up locally. */
 }
 await env.DB.prepare("UPDATE mu_gcal_watch_channels SET status='stopped', updated_at=? WHERE channel_id=?")
  .bind(Date.now(), channel.channel_id)
  .run();
}

async function reconcileWatchChannels(env: GoogleCalendarEnv, connectionId: string, userId: string): Promise<void> {
 const db = env.DB;
 await requireGoogleSyncActive(db,userId);
 const conn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE id=?').bind(connectionId).first<any>();
 const activeChannels = (
  await db
   .prepare("SELECT * FROM mu_gcal_watch_channels WHERE connection_id=? AND status='active'")
   .bind(connectionId)
   .all<any>()
 ).results;

 const shouldWatch =
  conn &&
  conn.status === 'connected' &&
  conn.auto_sync === 1 &&
  conn.sync_enabled === 1 &&
  conn.sync_mode !== 'export_only';

 if (!shouldWatch) {
  for (const ch of activeChannels) {
   await stopWatchChannelBestEffort(env, ch);
  }
  return;
 }

 const selectedCals = (
  await db
   .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND selected_import=1 AND remote_deleted=0')
   .bind(connectionId)
   .all<any>()
 ).results;
 const selectedSet = new Set(selectedCals.map(c => c.calendar_id));

 for (const ch of activeChannels) {
  if (!selectedSet.has(ch.calendar_id)) {
   await stopWatchChannelBestEffort(env, ch);
  }
 }

 let webhookAddress = '';
 try {
  webhookAddress = `${appOrigin(env)}/api/google-calendar/webhook`;
 } catch {
  return;
 }

 const now = Date.now();
 for (const cal of selectedCals) {
  const existing = activeChannels.find(ch => ch.calendar_id === cal.calendar_id);
  if (existing && existing.expiration > now + WATCH_RENEW_THRESHOLD_MS) continue;
  if (existing) await stopWatchChannelBestEffort(env, existing);

  const channelId = crypto.randomUUID();
  const rawToken = randomToken();
  const tokenHash = await digest(rawToken);
  const desiredExp = now + 6 * 86400_000;
  try {
   const res = await googleApiCall(
    env,
    connectionId,
    `/calendars/${encodeURIComponent(cal.calendar_id)}/events/watch`,
    {
     method: 'POST',
     body: JSON.stringify({
      id: channelId,
      type: 'web_hook',
      address: webhookAddress,
      token: rawToken,
      expiration: String(desiredExp),
     }),
    },
    0
   );
   if (res.status === 200 && res.data?.resourceId) {
    const exp = Number(res.data.expiration) || desiredExp;
    await db
     .prepare(
      `INSERT INTO mu_gcal_watch_channels(channel_id, connection_id, user_id, calendar_id, resource_id, token_hash, expiration, last_message_number, dirty, status, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, 'active', ?, ?)
       ON CONFLICT(connection_id, calendar_id) DO UPDATE SET
        channel_id=excluded.channel_id,
        resource_id=excluded.resource_id,
        token_hash=excluded.token_hash,
        expiration=excluded.expiration,
        last_message_number=0,
        status='active',
        updated_at=excluded.updated_at`
     )
     .bind(channelId, connectionId, userId, cal.calendar_id, String(res.data.resourceId), tokenHash, exp, now, now)
     .run();
   }
  } catch (err) {
   if (err instanceof GoogleSyncPaused) throw err;
   // Push channels are an optimization; Cron incremental sync remains active as fallback.
  }
 }
}

async function importCalendarIncremental(
 env: GoogleCalendarEnv,
 conn: any,
 calRow: any,
 soloSpaceId: string
): Promise<{ imported: number; updated: number; deleted: number; conflicts: number }> {
 const db = env.DB;
 let syncToken: string | null = calRow.sync_token || null;
 let fullResync = !syncToken;

 for (let syncPass = 0; syncPass < 2; syncPass++) {
  const allItems: GoogleApiEvent[] = [];
  let pageToken = '';
  let nextSyncToken = '';
  let got410 = false;

  for (let page = 0; page < 25; page++) {
   const qs = new URLSearchParams({
    maxResults: '250',
    singleEvents: 'false',
    showDeleted: 'true',
   });
   if (syncToken) {
    qs.set('syncToken', syncToken);
   } else {
    // Bounded initial window: 90 days back onward so historical multi-year clutter isn't pulled unnecessarily.
    const timeMin = new Date(Date.now() - 90 * 86400_000).toISOString();
    qs.set('timeMin', timeMin);
   }
   if (pageToken) qs.set('pageToken', pageToken);

   const res = await googleApiCall(
    env,
    conn.id,
    `/calendars/${encodeURIComponent(calRow.calendar_id)}/events?${qs.toString()}`,
    { method: 'GET' }
   );

   if (res.status === 410) {
    // Sync token invalidated by Google — clear token and perform clean recovery pass.
    await db
     .prepare('UPDATE mu_gcal_calendars SET sync_token=NULL, updated_at=? WHERE connection_id=? AND calendar_id=?')
     .bind(Date.now(), conn.id, calRow.calendar_id)
     .run();
    syncToken = null;
    fullResync = true;
    got410 = true;
    break;
   }
   if (res.status === 404) {
    await db
     .prepare('UPDATE mu_gcal_calendars SET remote_deleted=1, selected_import=0, sync_token=NULL, updated_at=? WHERE connection_id=? AND calendar_id=?')
     .bind(Date.now(), conn.id, calRow.calendar_id)
     .run();
    throw new GoogleApiError(404, 'CALENDAR_DELETED', `تقویم «${calRow.summary}» دیگر در گوگل وجود ندارد.`);
   }
   if (res.status !== 200) {
    throw new GoogleApiError(res.status, 'EVENTS_FETCH_FAILED', 'دریافت رویدادهای تقویم گوگل انجام نشد.');
   }
   if (Array.isArray(res.data?.items)) allItems.push(...res.data.items);
   if (res.data?.nextPageToken) {
    pageToken = String(res.data.nextPageToken);
   } else {
    nextSyncToken = String(res.data?.nextSyncToken || '');
    break;
   }
  }

  if (got410) continue;
  if (!nextSyncToken) {
   throw new GoogleApiError(502, 'INCOMPLETE_EVENT_LIST', 'فهرست رویدادهای گوگل کامل دریافت نشد؛ دوباره تلاش کن.', true);
  }

  // Process master events before recurrence exceptions so excluded_occurrence_dates attach cleanly.
  const masters = allItems.filter(item => !item.recurringEventId);
  const exceptions = allItems.filter(item => Boolean(item.recurringEventId));
  const ordered = [...masters, ...exceptions];
  const seenRemoteIds = new Set<string>();

  let imported = 0;
  let updated = 0;
  let deleted = 0;
  let conflicts = 0;
  const now = Date.now();

  await requireGoogleSyncActive(db,conn.user_id);
  for (const gEvent of ordered) {
   const gId = typeof gEvent.id === 'string' ? gEvent.id : '';
   if (!gId) continue;
   if (gEvent.status !== 'cancelled') seenRemoteIds.add(gId);

   // Handle recurrence exception linking to master recurring event.
   if (gEvent.recurringEventId) {
    const masterMapping = await db
     .prepare(
      "SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND google_calendar_id=? AND google_event_id=? AND rooz_record_kind='events'"
     )
     .bind(conn.id, calRow.calendar_id, gEvent.recurringEventId)
     .first<any>();
    const origDate = extractOriginalStartDate(gEvent.originalStartTime, calRow.time_zone);
    if (masterMapping && origDate) {
     const masterRecord = await db
      .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
      .bind(masterMapping.rooz_event_id, conn.user_id)
      .first<any>();
     if (masterRecord) {
      const mBody = JSON.parse(masterRecord.body);
      const exSet = new Set<string>(Array.isArray(mBody.excluded_occurrence_dates) ? mBody.excluded_occurrence_dates : []);
      if (!exSet.has(origDate)) {
       exSet.add(origDate);
       mBody.excluded_occurrence_dates = Array.from(exSet).sort((a, b) => a.localeCompare(b, 'en'));
       const mHash = await computeEventSyncHash(mBody);
       await db.batch([
        db
         .prepare('UPDATE mu_records SET body=?, revision=revision+1, updated=? WHERE id=? AND owner_id=?')
         .bind(JSON.stringify(mBody), now, masterRecord.id, conn.user_id),
        db
         .prepare('UPDATE mu_gcal_event_mappings SET last_synced_rooz_revision=?, last_synced_hash=?, updated_at=? WHERE id=?')
         .bind(masterRecord.revision + 1, mHash, now, masterMapping.id),
       ]);
      }
     }
    }
   }

   let mapping = await db
    .prepare('SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND google_calendar_id=? AND google_event_id=?')
    .bind(conn.id, calRow.calendar_id, gId)
    .first<any>();

   // Idempotent recovery: if an event exported from Roozama lacked a saved mapping due to an interrupted invocation.
   const privRoozId = gEvent.extendedProperties?.private?.roozEventId;
   const privKind = gEvent.extendedProperties?.private?.roozKind === 'goal_session' ? 'goal_session' : 'events';
   if (!mapping && privRoozId) {
    const existingByRooz = await db
     .prepare('SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind=? AND rooz_event_id=?')
     .bind(conn.id, privKind, privRoozId)
     .first<any>();
    if (existingByRooz) {
     mapping = existingByRooz;
    } else if (privKind === 'events') {
     const ownedRecord = await db
      .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
      .bind(privRoozId, conn.user_id)
      .first<any>();
     if (ownedRecord && gEvent.status !== 'cancelled') {
      const ownedBody = JSON.parse(ownedRecord.body);
      const syncHash = await computeEventSyncHash(ownedBody);
      const mapId = crypto.randomUUID();
      await db
       .prepare(
        `INSERT OR IGNORE INTO mu_gcal_event_mappings(id, user_id, connection_id, rooz_record_kind, rooz_event_id, google_calendar_id, google_event_id, source_provider, etag, google_updated, last_synced_rooz_revision, last_synced_hash, sync_state, deletion_state, last_synced_at, updated_at)
         VALUES(?, ?, ?, 'events', ?, ?, ?, 'roozama', ?, ?, ?, ?, 'synced', 'active', ?, ?)`
       )
       .bind(
        mapId,
        conn.user_id,
        conn.id,
        privRoozId,
        calRow.calendar_id,
        gId,
        String(gEvent.etag || ''),
        String(gEvent.updated || ''),
        ownedRecord.revision,
        syncHash,
        now,
        now
       )
       .run();
      mapping = await db
       .prepare('SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND google_calendar_id=? AND google_event_id=?')
       .bind(conn.id, calRow.calendar_id, gId)
       .first<any>();
     }
    }
   }

   if (mapping?.rooz_record_kind === 'goal_session') {
    // Goal sessions are managed from Roozama Smart Goals; update ETag if active.
    if (gEvent.status !== 'cancelled' && gEvent.etag) {
     await db
      .prepare('UPDATE mu_gcal_event_mappings SET etag=?, google_updated=?, last_synced_at=?, updated_at=? WHERE id=?')
      .bind(String(gEvent.etag), String(gEvent.updated || ''), now, now, mapping.id)
      .run();
    }
    continue;
   }

   if (gEvent.status === 'cancelled') {
    if (!mapping || mapping.deletion_state !== 'active') continue;
    const localRec = await db
     .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
     .bind(mapping.rooz_event_id, conn.user_id)
     .first<any>();
    if (!localRec) {
     await db
      .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_both', updated_at=? WHERE id=?")
      .bind(now, mapping.id)
      .run();
     continue;
    }
    const localBody = JSON.parse(localRec.body);
    const localHash = await computeEventSyncHash(localBody);
    const localEdited = localRec.revision > mapping.last_synced_rooz_revision && localHash !== mapping.last_synced_hash;
    if (localEdited) {
     // Conflict: edited locally in Roozama while deleted remotely in Google! Preserve local version & mark conflict.
     const conflictPayload = {
      reason: 'remote_deleted_local_edited',
      detectedAt: now,
      local: localBody,
      remote: { deleted: true, googleEventId: gId },
      remoteEtag: String(gEvent.etag || ''),
     };
     localBody.has_conflict = true;
     await db.batch([
      db
       .prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE connection_id=? AND rooz_event_id=? AND status='pending'")
       .bind(now, conn.id, localRec.id),
      db
       .prepare('UPDATE mu_records SET body=?, updated=? WHERE id=? AND owner_id=?')
       .bind(JSON.stringify(localBody), now, localRec.id, conn.user_id),
      db
       .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
       .bind(JSON.stringify(conflictPayload), now, mapping.id),
     ]);
     conflicts++;
    } else {
     await db.batch([
      db.prepare('DELETE FROM mu_records WHERE id=? AND owner_id=?').bind(localRec.id, conn.user_id),
      db
       .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_remote', last_synced_at=?, updated_at=? WHERE id=?")
       .bind(now, now, mapping.id),
     ]);
     deleted++;
    }
    continue;
   }

   // Non-cancelled event
   const existingRec = mapping
    ? await db
       .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
       .bind(mapping.rooz_event_id, conn.user_id)
       .first<any>()
    : null;
   const existingBody = existingRec ? JSON.parse(existingRec.body) : null;

   const normalized = normalizeGoogleEventToRooz(gEvent, {
    calendarTimeZone: calRow.time_zone,
    calendarName: calRow.summary,
    calendarColor: calRow.background_color,
    isWritable: calRow.is_writable === 1,
    existingVisibility: existingBody?.visibility,
    existingCategory: existingBody?.category,
    existingColor: existingBody?.color,
    existingExcludedDates: existingBody?.excluded_occurrence_dates,
   });
   if (!normalized) continue;

   const remoteHash = await computeEventSyncHash(normalized);

   if (!mapping) {
    const newRoozId = crypto.randomUUID();
    const mapId = crypto.randomUUID();
    await db.batch([
     db
      .prepare("INSERT INTO mu_records(id, space_id, owner_id, kind, body, revision, updated) VALUES(?, ?, ?, 'events', ?, 1, ?)")
      .bind(newRoozId, soloSpaceId, conn.user_id, JSON.stringify(normalized), now),
     db
      .prepare(
       `INSERT INTO mu_gcal_event_mappings(id, user_id, connection_id, rooz_record_kind, rooz_event_id, google_calendar_id, google_event_id, recurring_event_id, original_start_time, source_provider, etag, google_updated, last_synced_rooz_revision, last_synced_hash, sync_state, deletion_state, last_synced_at, updated_at)
        VALUES(?, ?, ?, 'events', ?, ?, ?, ?, ?, 'google', ?, ?, 1, ?, 'synced', 'active', ?, ?)`
      )
      .bind(
       mapId,
       conn.user_id,
       conn.id,
       newRoozId,
       calRow.calendar_id,
       gId,
       String(gEvent.recurringEventId || ''),
       extractOriginalStartDate(gEvent.originalStartTime, calRow.time_zone),
       String(gEvent.etag || ''),
       String(gEvent.updated || ''),
       remoteHash,
       now,
       now
      ),
    ]);
    imported++;
    continue;
   }

   if (mapping.deletion_state === 'deleted_local') {
    // User deleted this imported copy locally in import-only mode; do not resurrect unless remote actually changed!
    if (String(gEvent.etag || '') === mapping.etag || remoteHash === mapping.last_synced_hash) {
     continue;
    }
   }

   if (!existingRec) {
    // Local record missing; recreate if remote updated.
    if (remoteHash === mapping.last_synced_hash) continue;
    const restoredId = mapping.rooz_event_id || crypto.randomUUID();
    await db.batch([
     db
      .prepare("INSERT OR REPLACE INTO mu_records(id, space_id, owner_id, kind, body, revision, updated) VALUES(?, ?, ?, 'events', ?, 1, ?)")
      .bind(restoredId, soloSpaceId, conn.user_id, JSON.stringify(normalized), now),
     db
      .prepare(
       "UPDATE mu_gcal_event_mappings SET rooz_event_id=?, etag=?, google_updated=?, last_synced_rooz_revision=1, last_synced_hash=?, sync_state='synced', deletion_state='active', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?"
      )
      .bind(restoredId, String(gEvent.etag || ''), String(gEvent.updated || ''), remoteHash, now, now, mapping.id),
    ]);
    imported++;
    continue;
   }

   const localHash = await computeEventSyncHash(existingBody);
   const remoteChanged = String(gEvent.etag || '') !== mapping.etag && remoteHash !== mapping.last_synced_hash;
   const localChanged = existingRec.revision > mapping.last_synced_rooz_revision && localHash !== mapping.last_synced_hash;

   if (!remoteChanged) {
    if (gEvent.etag && gEvent.etag !== mapping.etag) {
     await db
      .prepare('UPDATE mu_gcal_event_mappings SET etag=?, google_updated=?, last_synced_at=?, updated_at=? WHERE id=?')
      .bind(String(gEvent.etag), String(gEvent.updated || ''), now, now, mapping.id)
      .run();
    }
    continue;
   }

   if (localChanged && localHash !== remoteHash) {
    // Both Roozama and Google Calendar changed divergently before sync completed!
    const conflictPayload = {
     reason: 'both_modified',
     detectedAt: now,
     local: existingBody,
     remote: normalized,
     remoteEtag: String(gEvent.etag || ''),
     remoteUpdated: String(gEvent.updated || ''),
    };
    const markedLocal = { ...existingBody, has_conflict: true };
    await db.batch([
     db
      .prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE connection_id=? AND rooz_event_id=? AND status='pending'")
      .bind(now, conn.id, existingRec.id),
     db
      .prepare('UPDATE mu_records SET body=?, updated=? WHERE id=? AND owner_id=?')
      .bind(JSON.stringify(markedLocal), now, existingRec.id, conn.user_id),
     db
      .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
      .bind(JSON.stringify(conflictPayload), now, mapping.id),
    ]);
    conflicts++;
    continue;
   }

   // Safe remote-only update (or convergent identical change)
   const mergedBody = {
    ...existingBody,
    ...normalized,
    shared: existingBody.shared || 0,
    google_sync: existingBody.google_sync,
    has_conflict: false,
   };
   const nextRev = existingRec.revision + 1;
   await db.batch([
    db
     .prepare('UPDATE mu_records SET body=?, revision=?, updated=? WHERE id=? AND owner_id=?')
     .bind(JSON.stringify(mergedBody), nextRev, now, existingRec.id, conn.user_id),
    db
     .prepare(
      "UPDATE mu_gcal_event_mappings SET etag=?, google_updated=?, last_synced_rooz_revision=?, last_synced_hash=?, sync_state='synced', deletion_state='active', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?"
     )
     .bind(String(gEvent.etag || ''), String(gEvent.updated || ''), nextRev, remoteHash, now, now, mapping.id),
   ]);
   updated++;
  }

  // After a full resync (initial or HTTP 410 recovery), reconcile mapped Google-sourced events absent from remote window.
  if (fullResync) {
   await requireGoogleSyncActive(db,conn.user_id);
   const windowMinDate = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
   const activeGoogleMappings = (
    await db
     .prepare(
      "SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND google_calendar_id=? AND source_provider='google' AND deletion_state='active' AND rooz_record_kind='events'"
     )
     .bind(conn.id, calRow.calendar_id)
     .all<any>()
   ).results;
   for (const m of activeGoogleMappings) {
    if (seenRemoteIds.has(m.google_event_id)) continue;
    const rec = await db
     .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
     .bind(m.rooz_event_id, conn.user_id)
     .first<any>();
    if (!rec) continue;
    const recBody = JSON.parse(rec.body);
    if (recBody.date && recBody.date < windowMinDate && (!recBody.repeat_rule || recBody.repeat_rule === 'none')) {
     continue;
    }
    const localHash = await computeEventSyncHash(recBody);
    const localEdited = rec.revision > m.last_synced_rooz_revision && localHash !== m.last_synced_hash;
    if (localEdited) {
     const conflictPayload = {
      reason: 'remote_deleted_local_edited',
      detectedAt: now,
      local: recBody,
      remote: { deleted: true, googleEventId: m.google_event_id },
      remoteEtag: '',
     };
     recBody.has_conflict = true;
     await db.batch([
      db.prepare('UPDATE mu_records SET body=?, updated=? WHERE id=? AND owner_id=?').bind(JSON.stringify(recBody), now, rec.id, conn.user_id),
      db
       .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
       .bind(JSON.stringify(conflictPayload), now, m.id),
     ]);
     conflicts++;
    } else {
     await db.batch([
      db.prepare('DELETE FROM mu_records WHERE id=? AND owner_id=?').bind(rec.id, conn.user_id),
      db
       .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_remote', updated_at=? WHERE id=?")
       .bind(now, m.id),
     ]);
     deleted++;
    }
   }
  }

  await requireGoogleSyncActive(db,conn.user_id);
  await db
   .prepare('UPDATE mu_gcal_calendars SET sync_token=?, last_synced_at=?, updated_at=? WHERE connection_id=? AND calendar_id=?')
   .bind(nextSyncToken || null, now, now, conn.id, calRow.calendar_id)
   .run();
  await db
   .prepare('UPDATE mu_gcal_watch_channels SET dirty=0, updated_at=? WHERE connection_id=? AND calendar_id=?')
   .bind(now, conn.id, calRow.calendar_id)
   .run();

  return { imported, updated, deleted, conflicts };
 }

 throw new GoogleApiError(502, 'SYNC_TOKEN_RECOVERY_FAILED', 'بازیابی توکن همگام‌سازی تقویم گوگل کامل نشد؛ دوباره تلاش کن.', true);
}

async function processOutboxItem(env: GoogleCalendarEnv, conn: any, item: any): Promise<'done' | 'conflict' | 'skipped'> {
 const db = env.DB;
 await requireGoogleSyncActive(db,conn.user_id);
 const now = Date.now();

 if (conn.sync_mode === 'import_only' || !conn.sync_enabled) {
  await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
  return 'skipped';
 }

 const mapping = await db
  .prepare('SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind=? AND rooz_event_id=?')
  .bind(conn.id, item.rooz_record_kind, item.rooz_event_id)
  .first<any>();

 if (mapping?.sync_state === 'conflict') {
  await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
  return 'skipped';
 }

 const targetCalId = mapping?.google_calendar_id || item.target_calendar_id || conn.export_calendar_id;
 if (!targetCalId) {
  throw new GoogleApiError(400, 'NO_EXPORT_CALENDAR', 'تقویم مقصد برای ارسال انتخاب نشده است.', false);
 }
 const calRow = await db
  .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND calendar_id=?')
  .bind(conn.id, targetCalId)
  .first<any>();
 if (!calRow || calRow.remote_deleted || !calRow.is_writable) {
  throw new GoogleApiError(403, 'CALENDAR_NOT_WRITABLE', 'تقویم مقصد در گوگل قابل‌ویرایش نیست.', false);
 }

 if (item.operation === 'delete') {
  // Only synchronize deletions for events with verified mappings and user authorization!
  if (!mapping || mapping.deletion_state !== 'active' || mapping.user_id !== conn.user_id) {
   await db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'done';
  }
  if (conn.sync_mode === 'export_only' && mapping.source_provider !== 'roozama') {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  const headers: Record<string, string> = {};
  if (mapping.etag) headers['If-Match'] = mapping.etag;

  const delRes = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
   { method: 'DELETE', headers }
  );

  if (delRes.status === 412) {
   // Remote event was modified in Google before local delete synced! Preserve remote version instead of destroying it!
   const remoteFetch = await googleApiCall(
    env,
    conn.id,
    `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
    { method: 'GET' }
   );
   if (remoteFetch.status === 200 && remoteFetch.data && remoteFetch.data.status !== 'cancelled') {
    const normalizedRemote = normalizeGoogleEventToRooz(remoteFetch.data, {
     calendarTimeZone: calRow.time_zone,
     calendarName: calRow.summary,
     calendarColor: calRow.background_color,
     isWritable: true,
    });
    const conflictPayload = {
     reason: 'local_deleted_remote_edited',
     detectedAt: now,
     local: { deleted: true, roozEventId: item.rooz_event_id },
     remote: normalizedRemote,
     remoteEtag: String(remoteFetch.data.etag || ''),
    };
    await db.batch([
     db
      .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
      .bind(JSON.stringify(conflictPayload), now, mapping.id),
     db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
    ]);
    return 'conflict';
   }
  }

  if (delRes.status !== 204 && delRes.status !== 200 && delRes.status !== 404 && delRes.status !== 410) {
   throw new GoogleApiError(delRes.status, 'DELETE_FAILED', 'حذف رویداد همگام‌شده در تقویم گوگل انجام نشد.', delRes.status >= 500);
  }

  await db.batch([
   db
    .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_both', last_synced_at=?, updated_at=? WHERE id=?")
    .bind(now, now, mapping.id),
   db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
  ]);
  return 'done';
 }

 // Upsert operation
 let localPayload: any = null;
 let currentRevision = 1;

 if (item.rooz_record_kind === 'goal_session') {
  if (!conn.export_goal_sessions) {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  const sessionRow = await db
   .prepare(
    "SELECT s.*, g.title, g.icon, g.owner_id FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id WHERE s.id=? AND g.owner_id=?"
   )
   .bind(item.rooz_event_id, conn.user_id)
   .first<any>();
  if (!sessionRow || sessionRow.status !== 'scheduled') {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  currentRevision = sessionRow.revision;
  localPayload = {
   title: `${sessionRow.icon || '🎯'} ${sessionRow.title}`,
   date: sessionRow.date,
   start: sessionRow.start,
   end: sessionRow.end,
   notes: '',
   repeat_rule: 'none',
   repeat_until: '',
   transparency: 'opaque',
  };
 } else {
  const rec = await db
   .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
   .bind(item.rooz_event_id, conn.user_id)
   .first<any>();
  if (!rec) {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  const body = JSON.parse(rec.body);
  // Strict eligibility check: never export declined events or non-opted-in events in export_only.
  if (body.invitation_status === 'declined') {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  if (conn.sync_mode === 'export_only' && body.google_sync !== true) {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  if (conn.sync_mode === 'two_way' && (body.google_sync === false || (body.shared && body.google_sync !== true))) {
   await db.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE id=?").bind(now, item.id).run();
   return 'skipped';
  }
  currentRevision = rec.revision;
  localPayload = body;
 }

 const googleBody = roozEventToGooglePayload(localPayload, item.rooz_event_id, item.rooz_record_kind);
 const localSyncHash = await computeEventSyncHash(localPayload);

 if (mapping && mapping.deletion_state === 'active') {
  const headers: Record<string, string> = {};
  if (mapping.etag) headers['If-Match'] = mapping.etag;
  const putRes = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
   { method: 'PATCH', headers, body: JSON.stringify(googleBody) }
  );

  if (putRes.status === 412) {
   // ETag mismatch: Google event changed concurrently! Fetch remote, preserve both, mark conflict.
   const remoteFetch = await googleApiCall(
    env,
    conn.id,
    `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
    { method: 'GET' }
   );
   const remoteNorm =
    remoteFetch.status === 200 && remoteFetch.data && remoteFetch.data.status !== 'cancelled'
     ? normalizeGoogleEventToRooz(remoteFetch.data, {
        calendarTimeZone: calRow.time_zone,
        calendarName: calRow.summary,
        calendarColor: calRow.background_color,
        isWritable: true,
       })
     : null;
   const conflictPayload = {
    reason: 'etag_mismatch',
    detectedAt: now,
    local: localPayload,
    remote: remoteNorm || { deleted: true, googleEventId: mapping.google_event_id },
    remoteEtag: String(remoteFetch.data?.etag || ''),
   };
   if (item.rooz_record_kind === 'events') {
    const updatedLocal = { ...localPayload, has_conflict: true };
    await db
     .prepare('UPDATE mu_records SET body=?, updated=? WHERE id=? AND owner_id=?')
     .bind(JSON.stringify(updatedLocal), now, item.rooz_event_id, conn.user_id)
     .run();
   }
   await db.batch([
    db
     .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
     .bind(JSON.stringify(conflictPayload), now, mapping.id),
    db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
   ]);
   return 'conflict';
  }

  if (putRes.status === 404 || putRes.status === 410) {
   // Remote event was deleted on Google!
   const conflictPayload = {
    reason: 'remote_deleted_local_edited',
    detectedAt: now,
    local: localPayload,
    remote: { deleted: true, googleEventId: mapping.google_event_id },
    remoteEtag: '',
   };
   await db.batch([
    db
     .prepare("UPDATE mu_gcal_event_mappings SET sync_state='conflict', conflict_data=?, updated_at=? WHERE id=?")
     .bind(JSON.stringify(conflictPayload), now, mapping.id),
    db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
   ]);
   return 'conflict';
  }

  if (putRes.status !== 200) {
   throw new GoogleApiError(putRes.status, 'EXPORT_UPDATE_FAILED', 'به‌روزرسانی رویداد در تقویم گوگل انجام نشد.', putRes.status >= 500);
  }

  await db.batch([
   db
    .prepare(
     "UPDATE mu_gcal_event_mappings SET etag=?, google_updated=?, last_synced_rooz_revision=?, last_synced_hash=?, sync_state='synced', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?"
    )
    .bind(
     String(putRes.data?.etag || ''),
     String(putRes.data?.updated || ''),
     currentRevision,
     localSyncHash,
     now,
     now,
     mapping.id
    ),
   db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
  ]);
  return 'done';
 }

 // Check Google by privateExtendedProperty before POST to guarantee idempotent duplicate prevention on retries!
 const lookupQs = new URLSearchParams({
  privateExtendedProperty: `roozEventId=${item.rooz_event_id}`,
  showDeleted: 'false',
  maxResults: '2',
 });
 const existingRemote = await googleApiCall(
  env,
  conn.id,
  `/calendars/${encodeURIComponent(targetCalId)}/events?${lookupQs.toString()}`,
  { method: 'GET' }
 );
 if (existingRemote.status !== 200) {
  throw new GoogleApiError(existingRemote.status, 'EXPORT_LOOKUP_FAILED', 'بررسی رویداد موجود در تقویم گوگل انجام نشد.', existingRemote.status === 429 || existingRemote.status >= 500);
 }
 let createdEvent: any =
  existingRemote.status === 200 && Array.isArray(existingRemote.data?.items) && existingRemote.data.items.length > 0
   ? existingRemote.data.items[0]
   : null;

 if (!createdEvent) {
  const postRes = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(targetCalId)}/events`,
   { method: 'POST', body: JSON.stringify(googleBody) },
   0 // Retry through the outbox so each new attempt looks up the remote event first.
  );
  if (postRes.status !== 200 && postRes.status !== 201) {
   throw new GoogleApiError(postRes.status, 'EXPORT_CREATE_FAILED', 'ارسال رویداد به تقویم گوگل انجام نشد.', postRes.status >= 500);
  }
  createdEvent = postRes.data;
 }

 const mapId = mapping?.id || crypto.randomUUID();
 await db.batch([
  db
   .prepare(
    `INSERT INTO mu_gcal_event_mappings(id, user_id, connection_id, rooz_record_kind, rooz_event_id, google_calendar_id, google_event_id, source_provider, etag, google_updated, last_synced_rooz_revision, last_synced_hash, sync_state, deletion_state, last_synced_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, 'roozama', ?, ?, ?, ?, 'synced', 'active', ?, ?)
     ON CONFLICT(connection_id, rooz_record_kind, rooz_event_id) DO UPDATE SET
      google_calendar_id=excluded.google_calendar_id,
      google_event_id=excluded.google_event_id,
      etag=excluded.etag,
      google_updated=excluded.google_updated,
      last_synced_rooz_revision=excluded.last_synced_rooz_revision,
      last_synced_hash=excluded.last_synced_hash,
      sync_state='synced',
      deletion_state='active',
      conflict_data=NULL,
      last_synced_at=excluded.last_synced_at,
      updated_at=excluded.updated_at`
   )
   .bind(
    mapId,
    conn.user_id,
    conn.id,
    item.rooz_record_kind,
    item.rooz_event_id,
    targetCalId,
    String(createdEvent.id),
    String(createdEvent.etag || ''),
    String(createdEvent.updated || ''),
    currentRevision,
    localSyncHash,
    now,
    now
   ),
  db.prepare("UPDATE mu_gcal_outbox SET status='done', updated_at=? WHERE id=?").bind(now, item.id),
 ]);

 return 'done';
}

export async function flushConnectionOutbox(
 env: GoogleCalendarEnv,
 connectionId: string,
 limit = 15
): Promise<{ processed: number; conflicts: number; failed: number }> {
 if(googleOmitted(env))return {processed:0,conflicts:0,failed:0};
 const db = env.DB;
 const conn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE id=?').bind(connectionId).first<any>();
 if (!conn || !['connected','error'].includes(conn.status) || !conn.sync_enabled || conn.sync_mode === 'import_only' || await googleSyncPaused(db,conn.user_id)) {
  return { processed: 0, conflicts: 0, failed: 0 };
 }

 const now = Date.now();
 const due = (
  await db
   .prepare(
    "SELECT * FROM mu_gcal_outbox WHERE connection_id=? AND status IN ('pending','processing') AND next_attempt_at<=? AND lease_until<? ORDER BY created_at ASC LIMIT ?"
   )
   .bind(connectionId, now, now, limit)
   .all<any>()
 ).results;

 let processed = 0;
 let conflicts = 0;
 let failed = 0;

 for (const row of due) {
  const leaseOwner = randomToken().slice(0, 20);
  const claimNow = Date.now();
  const claim = await db
   .prepare(
    "UPDATE mu_gcal_outbox SET status='processing', lease_owner=?, lease_until=?, updated_at=? WHERE id=? AND status IN ('pending','processing') AND lease_until<? AND EXISTS(SELECT 1 FROM mu_gcal_connections c WHERE c.id=mu_gcal_outbox.connection_id AND c.status IN ('connected','error') AND c.sync_enabled=1 AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=c.user_id AND o.suspended=1))"
   )
   .bind(leaseOwner, claimNow + OUTBOX_LEASE_MS, claimNow, row.id, claimNow)
   .run();
  if (!claim.meta.changes) continue;

  try {
   const outcome = await processOutboxItem(env, conn, row);
   processed++;
   if (outcome === 'conflict') conflicts++;
  } catch (err) {
   if (err instanceof GoogleSyncPaused || await googleSyncPaused(db,conn.user_id)) {
    // Put an interrupted claim back unchanged; no retry penalty or error state.
    await db.prepare("UPDATE mu_gcal_outbox SET status='pending', lease_owner='', lease_until=0 WHERE id=? AND status='processing' AND lease_owner=?")
     .bind(row.id,leaseOwner).run();
    break;
   }
   failed++;
   const attempts = (row.attempts || 0) + 1;
   const msg = err instanceof GoogleApiError ? err.message : 'ارسال تغییر به تقویم گوگل موقتاً ناموفق بود.';
   const retryable = err instanceof GoogleApiError ? err.retryable : true;
   const terminal = !retryable || attempts >= MAX_OUTBOX_ATTEMPTS;
   await db
    .prepare(
     "UPDATE mu_gcal_outbox SET status=?, attempts=?, next_attempt_at=?, lease_until=0, last_error=?, updated_at=? WHERE id=?"
    )
    .bind(
     terminal ? 'failed' : 'pending',
     attempts,
     Date.now() + computeBackoffMs(attempts),
     msg,
     Date.now(),
     row.id
    )
    .run();
   if (!retryable && err instanceof GoogleApiError && err.status === 401) {
    break;
   }
  }
 }

 if(failed)recordStagingFailure('google_outbox_failed');
 return { processed, conflicts, failed };
}

export async function runConnectionSync(
 env: GoogleCalendarEnv,
 connectionId: string
): Promise<{
 ok: boolean;
 imported: number;
 updated: number;
 deleted: number;
 exported: number;
 conflicts: number;
 warning?: string;
}> {
 if(googleOmitted(env))throw new GoogleApiError(503,LIMITED_GOOGLE_CODE,LIMITED_GOOGLE_MESSAGE);
 const db = env.DB;
 const conn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE id=?').bind(connectionId).first<any>();
 if (!conn || conn.status === 'disconnected') {
  throw new GoogleApiError(400, 'NOT_CONNECTED', 'ابتدا حساب تقویم گوگل را متصل کن.');
 }
 await requireGoogleSyncActive(db,conn.user_id);
 if (!conn.sync_enabled) {
  throw new GoogleApiError(400, 'SYNC_NOT_CONFIGURED', 'ابتدا تقویم‌ها و نوع همگام‌سازی را انتخاب و ذخیره کن.');
 }

 const lockOwner = randomToken().slice(0, 24);
 const now = Date.now();
 const claim = await db
  .prepare("UPDATE mu_gcal_connections SET sync_lock_owner=?, sync_lock_until=? WHERE id=? AND sync_lock_until<? AND status<>'disconnected' AND sync_enabled=1 AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=mu_gcal_connections.user_id AND o.suspended=1)")
  .bind(lockOwner, now + SYNC_LEASE_MS, connectionId, now)
  .run();
 if (!claim.meta.changes) {
  await requireGoogleSyncActive(db,conn.user_id);
  throw new GoogleApiError(409, 'SYNC_IN_PROGRESS', 'همگام‌سازی در حال انجام است؛ چند لحظه صبر کن.', true);
 }

 try {
  const solo = await db
   .prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'")
   .bind(conn.user_id)
   .first<{ space_id: string }>();
  if (!solo) throw new GoogleApiError(503, 'SOLO_SPACE_MISSING', 'فضای شخصی حساب پیدا نشد.');

  const calRefresh = await refreshConnectionCalendars(env, conn.id, conn.user_id);
  const freshConn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE id=?').bind(connectionId).first<any>();

  let imported = 0;
  let updated = 0;
  let deleted = 0;
  let exported = 0;
  let conflicts = 0;

  if (freshConn.sync_mode !== 'export_only') {
   const selectedImports = (
    await db
     .prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND selected_import=1 AND remote_deleted=0')
     .bind(conn.id)
     .all<any>()
   ).results;
   for (const cal of selectedImports) {
    const r = await importCalendarIncremental(env, freshConn, cal, solo.space_id);
    imported += r.imported;
    updated += r.updated;
    deleted += r.deleted;
    conflicts += r.conflicts;
   }
  }

  if (freshConn.sync_mode !== 'import_only') {
   if (!freshConn.export_calendar_id) {
    throw new GoogleApiError(400, 'EXPORT_CALENDAR_REQUIRED', 'تقویم مقصد برای ارسال رویدادها انتخاب نشده است.');
   }
   // Enqueue any newly eligible events or goal sessions that lack mappings yet.
   await enqueueUnmappedEligibleItems(env, freshConn);
   const outboxRes = await flushConnectionOutbox(env, conn.id, 25);
   exported += outboxRes.processed;
   conflicts += outboxRes.conflicts;
   if (outboxRes.failed > 0) {
    throw new GoogleApiError(502, 'PARTIAL_EXPORT_FAILURE', 'بخشی از ارسال رویدادها با خطا روبه‌رو شد و در صف تلاش مجدد قرار گرفت.', true);
   }
  }

  await requireGoogleSyncActive(db,conn.user_id);
  const totalOpenConflicts =
   (
    await db
     .prepare("SELECT COUNT(*) AS n FROM mu_gcal_event_mappings WHERE connection_id=? AND sync_state='conflict'")
     .bind(conn.id)
     .first<{ n: number }>()
   )?.n || 0;

  const doneAt = Date.now();
  const conflictNotice =
   totalOpenConflicts > 0
    ? `${totalOpenConflicts} تداخل همگام‌سازی نیاز به تصمیم تو دارد.`
    : calRefresh.permissionWarning || '';
  await db
   .prepare(
    "UPDATE mu_gcal_connections SET status='connected', status_reason='', last_sync_at=?, last_error_code=?, last_error_message=?, last_error_at=?, updated_at=? WHERE id=?"
   )
   .bind(
    doneAt,
    conflictNotice ? 'ATTENTION_REQUIRED' : '',
    conflictNotice,
    conflictNotice ? doneAt : null,
    doneAt,
    conn.id
   )
   .run();

  return {
   ok: true,
   imported,
   updated,
   deleted,
   exported,
   conflicts: totalOpenConflicts,
   ...(conflictNotice ? { warning: conflictNotice } : {}),
  };
 } catch (err) {
  if (err instanceof GoogleSyncPaused || await googleSyncPaused(db,conn.user_id)) throw new GoogleSyncPaused();
  const errNow = Date.now();
  const code = err instanceof GoogleApiError ? err.code : 'SYNC_ERROR';
  const msg = err instanceof GoogleApiError ? err.message : 'همگام‌سازی تقویم گوگل انجام نشد؛ دوباره تلاش کن.';
  const nextStatus =
   err instanceof GoogleApiError && (err.status === 401 || err.code === 'INVALID_GRANT' || err.code === 'MISSING_SCOPES' || err.code === 'INSUFFICIENT_PERMISSIONS')
    ? 'reauth_required'
    : 'error';
  await db
   .prepare(
    'UPDATE mu_gcal_connections SET status=?, last_error_code=?, last_error_message=?, last_error_at=?, updated_at=? WHERE id=?'
   )
   .bind(nextStatus, code, msg, errNow, errNow, connectionId)
   .run();
  throw err;
 } finally {
  await db
   .prepare('UPDATE mu_gcal_connections SET sync_lock_until=0 WHERE id=? AND sync_lock_owner=?')
   .bind(connectionId, lockOwner)
   .run();
 }
}

async function enqueueUnmappedEligibleItems(env: GoogleCalendarEnv, conn: any): Promise<void> {
 if (!conn.export_calendar_id || conn.sync_mode === 'import_only' || !conn.sync_enabled) return;
 const db = env.DB;
 await requireGoogleSyncActive(db,conn.user_id);
 const now = Date.now();

 const records = (
  await db
   .prepare("SELECT r.* FROM mu_records r WHERE r.owner_id=? AND r.kind='events' ORDER BY r.updated DESC LIMIT 200")
   .bind(conn.user_id)
   .all<any>()
 ).results;

 for (const rec of records) {
  const body = JSON.parse(rec.body);
  if (body.external_source === 'google' || body.invitation_status === 'declined') continue;
  const eligible = conn.sync_mode === 'export_only' || body.shared ? body.google_sync === true : body.google_sync !== false;
  if (!eligible) continue;
  const existingMap = await db
   .prepare(`SELECT id FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=? AND deletion_state='active'
    UNION ALL SELECT id FROM mu_gcal_outbox WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=? AND status IN ('pending','processing') LIMIT 1`)
   .bind(conn.id, rec.id, conn.id, rec.id)
   .first();
  if (existingMap) continue;
  const idem = `upsert:events:${rec.id}:rev:${rec.revision}`;
  await db
   .prepare(
    `INSERT OR IGNORE INTO mu_gcal_outbox(id, user_id, connection_id, rooz_record_kind, rooz_event_id, operation, target_calendar_id, payload, idempotency_key, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES(?, ?, ?, 'events', ?, 'upsert', ?, ?, ?, 'pending', 0, ?, ?, ?)`
   )
   .bind(crypto.randomUUID(), conn.user_id, conn.id, rec.id, conn.export_calendar_id, rec.body, idem, now, now, now)
   .run();
 }

 if (conn.export_goal_sessions) {
  const todayIso = new Date(now + 12600_000).toISOString().slice(0, 10);
  const sessions = (
   await db
    .prepare(
     "SELECT s.* FROM mu_goal_sessions s JOIN mu_goals g ON g.id=s.goal_id WHERE g.owner_id=? AND s.status='scheduled' AND s.date>=? LIMIT 100"
    )
    .bind(conn.user_id, todayIso)
    .all<any>()
  ).results;
  for (const s of sessions) {
  const existingMap = await db
   .prepare(`SELECT id FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=?
    UNION ALL SELECT id FROM mu_gcal_outbox WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=? AND status IN ('pending','processing') LIMIT 1`)
   .bind(conn.id, s.id, conn.id, s.id)
    .first();
   if (existingMap) continue;
   const idem = `upsert:goal_session:${s.id}:rev:${s.revision}`;
   await db
    .prepare(
     `INSERT OR IGNORE INTO mu_gcal_outbox(id, user_id, connection_id, rooz_record_kind, rooz_event_id, operation, target_calendar_id, payload, idempotency_key, status, attempts, next_attempt_at, created_at, updated_at)
      VALUES(?, ?, ?, 'goal_session', ?, 'upsert', ?, '{}', ?, 'pending', 0, ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), conn.user_id, conn.id, s.id, conn.export_calendar_id, idem, now, now, now)
    .run();
  }
 }
}

export async function enqueueLocalEventSync(
 env: GoogleCalendarEnv,
 userId: string,
 eventId: string,
 operation: 'upsert' | 'delete',
 eventBody?: any,
 revision = 1
): Promise<void> {
 if(googleOmitted(env))return;
 try {
  const db = env.DB;
  const conn = await db
   .prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?')
   .bind(userId)
   .first<any>();
  if (!conn || conn.status === 'disconnected') return;

  const now = Date.now();
  const mapping = await db
   .prepare("SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=?")
   .bind(conn.id, eventId)
   .first<any>();

  if (conn.sync_mode === 'import_only' || !conn.sync_enabled) {
   if (operation === 'delete' && mapping && mapping.source_provider === 'google') {
    await db
     .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_local', updated_at=? WHERE id=?")
     .bind(now, mapping.id)
     .run();
   }
   return;
  }

  if (operation === 'upsert') {
   if (mapping?.source_provider === 'google') {
    if (conn.sync_mode !== 'two_way' || eventBody?.read_only_remote) return;
   } else {
    const eligible = conn.sync_mode === 'export_only' || eventBody?.shared ? eventBody?.google_sync === true : eventBody?.google_sync !== false;
    if (!eligible) return;
   }
  } else if (operation === 'delete') {
   if (!mapping || mapping.deletion_state !== 'active') return;
   if (conn.sync_mode === 'export_only' && mapping.source_provider !== 'roozama') return;
   if (eventBody?.read_only_remote) {
    await db
     .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_local', updated_at=? WHERE id=?")
     .bind(now, mapping.id)
     .run();
    return;
   }
  }

  const targetCalendarId = mapping?.google_calendar_id || conn.export_calendar_id;
  if (!targetCalendarId) return;

  // Supersede older pending outbox operations for the same record.
  await db
   .prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE connection_id=? AND rooz_record_kind='events' AND rooz_event_id=? AND status='pending'")
   .bind(now, conn.id, eventId)
   .run();

  const idem = `${operation}:events:${eventId}:rev:${revision}:${now}`;
  await db
   .prepare(
    `INSERT INTO mu_gcal_outbox(id, user_id, connection_id, rooz_record_kind, rooz_event_id, operation, target_calendar_id, payload, idempotency_key, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES(?, ?, ?, 'events', ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`
   )
   .bind(
    crypto.randomUUID(),
    userId,
    conn.id,
    eventId,
    operation,
    targetCalendarId,
    JSON.stringify(eventBody || {}),
    idem,
    now,
    now,
    now
   )
   .run();
 } catch {
  /* Never break primary local calendar writes if outbox scheduling encounters an unexpected state. */
 }
}

export async function enqueueGoalSessionSync(
 env: GoogleCalendarEnv,
 userId: string,
 sessionId: string,
 operation: 'upsert' | 'delete',
 revision = 1
): Promise<void> {
 if(googleOmitted(env))return;
 try {
  const db = env.DB;
  const conn = await db
   .prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?')
   .bind(userId)
   .first<any>();
  if (!conn || conn.status === 'disconnected' || !conn.sync_enabled || conn.sync_mode === 'import_only') return;
  if (operation === 'upsert' && !conn.export_goal_sessions) return;

  const mapping = await db
   .prepare("SELECT * FROM mu_gcal_event_mappings WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=?")
   .bind(conn.id, sessionId)
   .first<any>();
  if (operation === 'delete' && (!mapping || mapping.deletion_state !== 'active')) return;

  const targetCalendarId = mapping?.google_calendar_id || conn.export_calendar_id;
  if (!targetCalendarId) return;

  const now = Date.now();
  await db
   .prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE connection_id=? AND rooz_record_kind='goal_session' AND rooz_event_id=? AND status='pending'")
   .bind(now, conn.id, sessionId)
   .run();
  const idem = `${operation}:goal_session:${sessionId}:rev:${revision}:${now}`;
  await db
   .prepare(
    `INSERT INTO mu_gcal_outbox(id, user_id, connection_id, rooz_record_kind, rooz_event_id, operation, target_calendar_id, payload, idempotency_key, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES(?, ?, ?, 'goal_session', ?, ?, ?, '{}', ?, 'pending', 0, ?, ?, ?)`
   )
   .bind(crypto.randomUUID(), userId, conn.id, sessionId, operation, targetCalendarId, idem, now, now, now)
   .run();
 } catch {
  /* Never block goal session updates. */
 }
}

async function resolveMappingConflict(
 env: GoogleCalendarEnv,
 conn: any,
 mappingId: string,
 resolution: 'keep_local' | 'keep_google'
): Promise<void> {
 const db = env.DB;
 const mapping = await db
  .prepare("SELECT * FROM mu_gcal_event_mappings WHERE id=? AND connection_id=? AND user_id=? AND sync_state='conflict'")
  .bind(mappingId, conn.id, conn.user_id)
  .first<any>();
 if (!mapping || !mapping.conflict_data) {
  throw new GoogleApiError(404, 'CONFLICT_NOT_FOUND', 'تداخل موردنظر پیدا نشد یا قبلاً حل شده است.');
 }
 const conflict = JSON.parse(mapping.conflict_data);
 const now = Date.now();
 const solo = await db
  .prepare("SELECT space_id FROM mu_members WHERE user_id=? AND kind='solo'")
  .bind(conn.user_id)
  .first<{ space_id: string }>();
 if (!solo) throw new GoogleApiError(503, 'SOLO_SPACE_MISSING', 'فضای شخصی پیدا نشد.');

 if (resolution === 'keep_google') {
  if (mapping.rooz_record_kind === 'goal_session') {
   // A Google copy is not a Smart Goals session. Keep the external version
   // without changing scheduled time, progress, or history in Roozama.
   const deleted = Boolean(conflict.remote?.deleted);
   await db.prepare(`UPDATE mu_gcal_event_mappings SET etag=?, sync_state=?, deletion_state=?,
    conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?`)
    .bind(conflict.remoteEtag || mapping.etag, deleted ? 'deleted' : 'synced',
     deleted ? 'deleted_remote' : 'active', now, now, mapping.id).run();
   return;
  }
  if (conflict.remote?.deleted) {
   await db.batch([
    db.prepare('DELETE FROM mu_records WHERE id=? AND owner_id=?').bind(mapping.rooz_event_id, conn.user_id),
    db
     .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_both', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?")
     .bind(now, now, mapping.id),
   ]);
   return;
  }
  const remoteEvent = { ...conflict.remote, has_conflict: false };
  const remoteHash = await computeEventSyncHash(remoteEvent);
  const existingRec = await db
   .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
   .bind(mapping.rooz_event_id, conn.user_id)
   .first<any>();
  const nextRev = existingRec ? existingRec.revision + 1 : 1;
  await db.batch([
   existingRec
    ? db
       .prepare('UPDATE mu_records SET body=?, revision=?, updated=? WHERE id=? AND owner_id=?')
       .bind(JSON.stringify(remoteEvent), nextRev, now, mapping.rooz_event_id, conn.user_id)
    : db
       .prepare("INSERT INTO mu_records(id, space_id, owner_id, kind, body, revision, updated) VALUES(?, ?, ?, 'events', ?, 1, ?)")
       .bind(mapping.rooz_event_id, solo.space_id, conn.user_id, JSON.stringify(remoteEvent), now),
   db
    .prepare(
     "UPDATE mu_gcal_event_mappings SET etag=?, last_synced_rooz_revision=?, last_synced_hash=?, sync_state='synced', deletion_state='active', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?"
    )
    .bind(String(conflict.remoteEtag || mapping.etag || ''), nextRev, remoteHash, now, now, mapping.id),
  ]);
  return;
 }

 // keep_local
 if (conn.sync_mode === 'import_only') {
  // In import_only, keep local edits locally without writing to Google.
  const rec = await db
   .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
   .bind(mapping.rooz_event_id, conn.user_id)
   .first<any>();
  if (rec) {
   const cleanBody = { ...JSON.parse(rec.body), has_conflict: false };
   const h = await computeEventSyncHash(cleanBody);
   await db.batch([
    db.prepare('UPDATE mu_records SET body=?, revision=revision+1, updated=? WHERE id=? AND owner_id=?').bind(JSON.stringify(cleanBody), now, rec.id, conn.user_id),
    db
     .prepare("UPDATE mu_gcal_event_mappings SET last_synced_rooz_revision=?, last_synced_hash=?, sync_state='synced', conflict_data=NULL, updated_at=? WHERE id=?")
     .bind(rec.revision + 1, h, now, mapping.id),
   ]);
  }
  return;
 }

 if (conflict.local?.deleted) {
  const deleted = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
   { method: 'DELETE', headers: conflict.remoteEtag ? { 'If-Match': conflict.remoteEtag } : {} }
  );
  if (![200, 204, 404, 410].includes(deleted.status)) {
   throw new GoogleApiError(deleted.status, 'CONFLICT_RESOLVE_FAILED', 'نسخهٔ گوگل تغییر کرده یا حذف انجام نشد. تداخل هنوز باز است.');
  }
  await db
   .prepare("UPDATE mu_gcal_event_mappings SET sync_state='deleted', deletion_state='deleted_both', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?")
   .bind(now, now, mapping.id)
   .run();
  return;
 }

 const rec = mapping.rooz_record_kind === 'events' ? await db
  .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
  .bind(mapping.rooz_event_id, conn.user_id)
  .first<any>() : null;
 const localSource = rec ? { ...JSON.parse(rec.body), has_conflict: false } : { ...conflict.local, has_conflict: false };
 const googlePayload = roozEventToGooglePayload(localSource, mapping.rooz_event_id, mapping.rooz_record_kind);

 let remoteResult: any;
 if (conflict.remote?.deleted) {
  const postRes = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events`,
   { method: 'POST', body: JSON.stringify(googlePayload) }
  );
  if (postRes.status !== 200 && postRes.status !== 201) {
   throw new GoogleApiError(postRes.status, 'CONFLICT_RESOLVE_FAILED', 'بازنویسی نسخهٔ روزاما در تقویم گوگل انجام نشد.');
  }
  remoteResult = postRes.data;
 } else {
  const patchRes = await googleApiCall(
   env,
   conn.id,
   `/calendars/${encodeURIComponent(mapping.google_calendar_id)}/events/${encodeURIComponent(mapping.google_event_id)}`,
   { method: 'PATCH', headers: conflict.remoteEtag ? { 'If-Match': conflict.remoteEtag } : {}, body: JSON.stringify(googlePayload) }
  );
  if (patchRes.status !== 200) {
   throw new GoogleApiError(patchRes.status, 'CONFLICT_RESOLVE_FAILED', 'اعمال نسخهٔ روزاما روی تقویم گوگل انجام نشد.');
  }
  remoteResult = patchRes.data;
 }

 const syncHash = await computeEventSyncHash(localSource);
 const nextRev = rec ? rec.revision + 1 : 1;
 await db.batch([
  ...(mapping.rooz_record_kind === 'goal_session' ? [] : [rec
   ? db.prepare('UPDATE mu_records SET body=?, revision=?, updated=? WHERE id=? AND owner_id=?').bind(JSON.stringify(localSource), nextRev, now, rec.id, conn.user_id)
   : db
      .prepare("INSERT INTO mu_records(id, space_id, owner_id, kind, body, revision, updated) VALUES(?, ?, ?, 'events', ?, 1, ?)")
      .bind(mapping.rooz_event_id, solo.space_id, conn.user_id, JSON.stringify(localSource), now)]),
  db
   .prepare(
    "UPDATE mu_gcal_event_mappings SET google_event_id=?, etag=?, google_updated=?, last_synced_rooz_revision=?, last_synced_hash=?, sync_state='synced', deletion_state='active', conflict_data=NULL, last_synced_at=?, updated_at=? WHERE id=?"
   )
   .bind(
    String(remoteResult.id || mapping.google_event_id),
    String(remoteResult.etag || ''),
    String(remoteResult.updated || ''),
    nextRev,
    syncHash,
    now,
    now,
    mapping.id
   ),
 ]);
}

export async function purgeUserGoogleCalendarData(
 db: D1Database,
 userId: string,
 importedEventsAction: 'delete' | 'keep' = 'delete'
): Promise<{ removedEvents: number; keptEvents: number }> {
 const googleMappings = (
  await db
   .prepare(
    "SELECT rooz_event_id FROM mu_gcal_event_mappings WHERE user_id=? AND rooz_record_kind='events' AND source_provider='google'"
   )
   .bind(userId)
   .all<{ rooz_event_id: string }>()
 ).results;

 let removedEvents = 0;
 let keptEvents = 0;
 const now = Date.now();

 for (const m of googleMappings) {
  if (importedEventsAction === 'delete') {
   const r = await db
    .prepare("DELETE FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
    .bind(m.rooz_event_id, userId)
    .run();
   if (r.meta.changes) removedEvents++;
  } else {
   const rec = await db
    .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
    .bind(m.rooz_event_id, userId)
    .first<any>();
   if (rec) {
    const body = JSON.parse(rec.body);
    // A retained copy is editable and no longer linked, but its Google provenance persists.
    body.originated_in_google = true;
    delete body.source_timezone;
    delete body.external_source;
    delete body.read_only_remote;
    delete body.has_conflict;
    delete body.calendar_name;
    delete body.google_start_iso;
    delete body.google_end_iso;
    await db
     .prepare('UPDATE mu_records SET body=?, revision=revision+1, updated=? WHERE id=? AND owner_id=?')
     .bind(JSON.stringify(body), now, rec.id, userId)
     .run();
    keptEvents++;
   }
  }
 }

 // Also clear any conflict markers on local Roozama-originated events.
 const localConflictMappings = (
  await db
   .prepare(
    "SELECT rooz_event_id FROM mu_gcal_event_mappings WHERE user_id=? AND rooz_record_kind='events' AND source_provider='roozama' AND sync_state='conflict'"
   )
   .bind(userId)
   .all<{ rooz_event_id: string }>()
 ).results;
 for (const m of localConflictMappings) {
  const rec = await db
   .prepare("SELECT * FROM mu_records WHERE id=? AND owner_id=? AND kind='events'")
   .bind(m.rooz_event_id, userId)
   .first<any>();
  if (rec) {
   const body = JSON.parse(rec.body);
   delete body.has_conflict;
   await db
    .prepare('UPDATE mu_records SET body=?, updated=? WHERE id=? AND owner_id=?')
    .bind(JSON.stringify(body), now, rec.id, userId)
    .run();
  }
 }

 await db.batch([
  db.prepare('DELETE FROM mu_gcal_oauth_states WHERE user_id=?').bind(userId),
  db.prepare('DELETE FROM mu_gcal_watch_channels WHERE user_id=?').bind(userId),
  db.prepare('DELETE FROM mu_gcal_outbox WHERE user_id=?').bind(userId),
  db.prepare('DELETE FROM mu_gcal_event_mappings WHERE user_id=?').bind(userId),
  db.prepare('DELETE FROM mu_gcal_calendars WHERE user_id=?').bind(userId),
  db.prepare('DELETE FROM mu_gcal_connections WHERE user_id=?').bind(userId),
 ]);

 return { removedEvents, keptEvents };
}

export async function googleCalendarWebhook(
 req: Request,
 env: GoogleCalendarEnv,
 ctx?: { waitUntil?: (promise: Promise<unknown>) => void }
): Promise<Response> {
 if(googleOmitted(env))return disabledGoogleResponse(req,env);
 if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
 const channelId = req.headers.get('X-Goog-Channel-ID') || '';
 const channelToken = req.headers.get('X-Goog-Channel-Token') || '';
 const resourceId = req.headers.get('X-Goog-Resource-ID') || '';
 const resourceState = req.headers.get('X-Goog-Resource-State') || '';
 const msgNumRaw = req.headers.get('X-Goog-Message-Number') || '0';

 if (!channelId || !channelToken || !resourceId || !/^[a-f0-9-]{36}$/i.test(channelId) || !/^[a-f0-9]{64}$/.test(channelToken)) {
  return reply({ error: 'Unauthorized notification' }, 401);
 }

 const db = env.DB;
 const channel = await db
  .prepare("SELECT w.* FROM mu_gcal_watch_channels w JOIN mu_gcal_connections c ON c.id=w.connection_id AND c.user_id=w.user_id WHERE w.channel_id=? AND w.status='active'")
  .bind(channelId)
  .first<any>();
 if (!channel || channel.expiration <= Date.now()) {
  return reply({ error: 'Unknown or expired channel' }, 401);
 }

 const incomingHash = await digest(channelToken);
 if (!constantTimeEqual(incomingHash, channel.token_hash) || channel.resource_id !== resourceId) {
  return reply({ error: 'Forbidden channel token or resource' }, 403);
 }

 const msgNum = Number(msgNumRaw);
 if (!/^\d+$/.test(msgNumRaw) || !Number.isSafeInteger(msgNum) || msgNum <= 0) {
  return reply({ error: 'Invalid message number' }, 400);
 }

 if (await googleSyncPaused(db,channel.user_id)) return reply({ ok: true });

 // Ignore initial handshake ('sync') and duplicate/out-of-order lower message numbers.
 if (resourceState === 'sync') {
  await db
   .prepare('UPDATE mu_gcal_watch_channels SET last_message_number=MAX(last_message_number, ?), updated_at=? WHERE channel_id=? AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=mu_gcal_watch_channels.user_id AND o.suspended=1)')
   .bind(msgNum, Date.now(), channelId)
   .run();
  return reply({ ok: true });
 }

 if (msgNum <= channel.last_message_number) {
  return reply({ ok: true, duplicate: true });
 }

 const claimed = await db
  .prepare('UPDATE mu_gcal_watch_channels SET last_message_number=?, dirty=1, updated_at=? WHERE channel_id=? AND last_message_number<? AND NOT EXISTS(SELECT 1 FROM ops_user_state o WHERE o.user_id=mu_gcal_watch_channels.user_id AND o.suspended=1)')
  .bind(msgNum, Date.now(), channelId, msgNum)
  .run();
 if(!claimed.meta.changes)return reply({ok:true,duplicate:true});

 const syncTask = runConnectionSync(env, channel.connection_id).catch(err => {
  if (!(err instanceof GoogleSyncPaused)) recordStagingFailure('google_sync_failed');
 });
 if (ctx?.waitUntil) {
  ctx.waitUntil(syncTask);
 } else {
  await syncTask;
 }
 return reply({ ok: true });
}

export async function runGoogleCalendarCron(env: GoogleCalendarEnv): Promise<void> {
 if(googleOmitted(env))return;
 const check = checkGoogleBindings(env);
 if (!check.ok || !env.DB) return;
 const db = env.DB;
 const now = Date.now();

 // Global Cron lease prevents overlapping minute ticks from duplicating scheduled work.
 const leaseOwner = crypto.getRandomValues(new Uint32Array(1))[0];
 const claim = await db
  .prepare(
   "INSERT INTO mu_limits(key, count, expires) VALUES('gcal-cron-lease', ?, ?) ON CONFLICT(key) DO UPDATE SET count=excluded.count, expires=excluded.expires WHERE expires<?"
  )
  .bind(leaseOwner, now + 55_000, now)
  .run();
 if (!claim.meta.changes) return;

 try {
  // Clean up expired single-use OAuth states.
  await db.prepare('DELETE FROM mu_gcal_oauth_states WHERE expires_at<?').bind(now).run();

  // 1. Flush due pending outbox operations across connected accounts (bounded).
  const outboxConns = (
   await db
    .prepare(
     "SELECT DISTINCT o.connection_id FROM mu_gcal_outbox o JOIN mu_gcal_connections c ON c.id=o.connection_id WHERE o.status='pending' AND o.next_attempt_at<=? AND c.status='connected' AND c.sync_enabled=1 AND NOT EXISTS(SELECT 1 FROM ops_user_state u WHERE u.user_id=c.user_id AND u.suspended=1) LIMIT 5"
    )
    .bind(now)
    .all<{ connection_id: string }>()
  ).results;
  for (const row of outboxConns) {
   try {
    await flushConnectionOutbox(env, row.connection_id, 10);
   } catch (err) {
    if (!(err instanceof GoogleSyncPaused)) recordStagingFailure('google_outbox_failed');
   }
  }

  // 2. Renew expiring active watch channels.
  const expiringChannels = (
   await db
    .prepare("SELECT DISTINCT w.connection_id, w.user_id FROM mu_gcal_watch_channels w JOIN mu_gcal_connections c ON c.id=w.connection_id AND c.user_id=w.user_id WHERE w.status='active' AND w.expiration<=? AND NOT EXISTS(SELECT 1 FROM ops_user_state u WHERE u.user_id=w.user_id AND u.suspended=1) LIMIT 5")
    .bind(now + WATCH_RENEW_THRESHOLD_MS)
    .all<{ connection_id: string; user_id: string }>()
  ).results;
  for (const row of expiringChannels) {
   try {
    await reconcileWatchChannels(env, row.connection_id, row.user_id);
   } catch (err) {
    if (!(err instanceof GoogleSyncPaused)) recordStagingFailure('google_watch_failed');
   }
  }

  // 3. Run bounded incremental sync for auto_sync connections signaled by push channels or fallback interval.
  const dueConns = (
   await db
    .prepare(
     `SELECT c.id FROM mu_gcal_connections c
      WHERE c.status='connected' AND c.auto_sync=1 AND c.sync_enabled=1 AND c.sync_lock_until<?
      AND NOT EXISTS(SELECT 1 FROM ops_user_state u WHERE u.user_id=c.user_id AND u.suspended=1)
      AND (
       EXISTS(SELECT 1 FROM mu_gcal_watch_channels w WHERE w.connection_id=c.id AND w.dirty=1)
       OR c.last_sync_at IS NULL
       OR c.last_sync_at<=?
      )
      ORDER BY COALESCE(c.last_sync_at, 0) ASC LIMIT 3`
    )
    .bind(now, now - AUTO_SYNC_POLL_FALLBACK_MS)
    .all<{ id: string }>()
  ).results;

  for (const row of dueConns) {
   try {
    await runConnectionSync(env, row.id);
   } catch (err) {
    if (!(err instanceof GoogleSyncPaused)) recordStagingFailure('google_sync_failed');
   }
  }
 } finally {
  await db
   .prepare("UPDATE mu_limits SET expires=0 WHERE key='gcal-cron-lease' AND count=?")
   .bind(leaseOwner)
   .run();
 }
}

async function buildStatusPayload(env: GoogleCalendarEnv, userId: string) {
 const config = checkGoogleBindings(env);
 const db = env.DB;
 const conn = await db.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(userId).first<any>();
 if (!conn || conn.status === 'disconnected') {
  return {
   configured: config.ok,
   configError: config.ok ? '' : config.error || '',
   connected: false,
   status: 'disconnected',
   statusReason: '',
   accountEmail: '',
   accountLabel: '',
   syncMode: 'import_only',
   syncEnabled: false,
   autoSync: false,
   exportCalendarId: null,
   exportGoalSessions: false,
   lastSyncAt: null,
   lastErrorMessage: '',
   pendingOutboxCount: 0,
   calendars: [],
   conflicts: [],
  };
 }

 const calendars = (
  await db
   .prepare('SELECT calendar_id, summary, time_zone, access_role, is_primary, is_writable, background_color, selected_import, last_synced_at FROM mu_gcal_calendars WHERE connection_id=? AND remote_deleted=0 ORDER BY is_primary DESC, summary ASC')
   .bind(conn.id)
   .all<any>()
 ).results.map(c => ({
  id: c.calendar_id,
  summary: c.summary,
  timeZone: c.time_zone,
  accessRole: c.access_role,
  primary: Boolean(c.is_primary),
  writable: Boolean(c.is_writable),
  color: c.background_color,
  selectedImport: Boolean(c.selected_import),
  lastSyncedAt: c.last_synced_at || null,
 }));

 const conflictRows = (
  await db
   .prepare("SELECT id, rooz_event_id, google_calendar_id, conflict_data, updated_at FROM mu_gcal_event_mappings WHERE connection_id=? AND sync_state='conflict' ORDER BY updated_at DESC LIMIT 25")
   .bind(conn.id)
   .all<any>()
 ).results;

 const conflicts = conflictRows.map(row => {
  let parsed: any = {};
  try {
   parsed = JSON.parse(row.conflict_data || '{}');
  } catch {
   parsed = {};
  }
  return {
   mappingId: row.id,
   roozEventId: row.rooz_event_id,
   reason: parsed.reason || 'both_modified',
   detectedAt: parsed.detectedAt || row.updated_at,
   local: parsed.local
    ? {
       deleted: Boolean(parsed.local.deleted),
       title: parsed.local.title || '',
       date: parsed.local.date || '',
       start: parsed.local.start || '',
       end: parsed.local.end || '',
       allDay: Boolean(parsed.local.all_day),
      }
    : null,
   remote: parsed.remote
    ? {
       deleted: Boolean(parsed.remote.deleted),
       title: parsed.remote.title || '',
       date: parsed.remote.date || '',
       start: parsed.remote.start || '',
       end: parsed.remote.end || '',
       allDay: Boolean(parsed.remote.all_day),
      }
    : null,
  };
 });

 const pendingOutbox =
  (
   await db
    .prepare("SELECT COUNT(*) AS n FROM mu_gcal_outbox WHERE connection_id=? AND status IN ('pending','processing')")
    .bind(conn.id)
    .first<{ n: number }>()
  )?.n || 0;

 return {
  configured: config.ok,
  configError: config.ok ? '' : config.error || '',
  connected: true,
  status: conn.status,
  statusReason: conn.status_reason || '',
  accountEmail: conn.google_account_email || '',
  accountLabel: conn.google_account_label || '',
  syncMode: conn.sync_mode,
  syncEnabled: Boolean(conn.sync_enabled),
  autoSync: Boolean(conn.auto_sync),
  exportCalendarId: conn.export_calendar_id || null,
  exportGoalSessions: Boolean(conn.export_goal_sessions),
  lastSyncAt: conn.last_sync_at || null,
  lastErrorMessage: conn.last_error_message || '',
  pendingOutboxCount: pendingOutbox,
  calendars,
  conflicts,
 };
}

export async function googleCalendarRequest(
 req: Request,
 env: GoogleCalendarEnv,
 ctx?: { waitUntil?: (promise: Promise<unknown>) => void }
): Promise<Response> {
 if(googleOmitted(env))return disabledGoogleResponse(req,env);
 const url = new URL(req.url);
 const path = url.pathname;

 if (path === '/api/google-calendar/webhook') {
  return googleCalendarWebhook(req, env, ctx);
 }

 // OAuth Callback (GET redirect from Google)
 if (path === '/api/google-calendar/callback') {
  if (req.method !== 'GET') return reply({ error: 'درخواست نامعتبر' }, 405);
  const config = checkGoogleBindings(env);
  if (!config.ok) return oauthFailure(env, 'config_error');
  if (`${url.origin}${url.pathname}` !== config.redirectUri) {
   return safeSettingsRedirect(env, 'redirect_mismatch');
  }

  const cookie = req.headers.get('cookie') || '';
  const user = await currentUser(cookie, env);
  const sessionToken = extractSessionToken(cookie);
  if (!user || !sessionToken) {
   return safeSettingsRedirect(env, 'auth_required');
  }
  const currentSessionHash = await digest(sessionToken);

  const oauthError = url.searchParams.get('error');
  const stateParam = url.searchParams.get('state') || '';
  if (oauthError) {
   if (/^[a-f0-9]{64}$/.test(stateParam)) {
    await env.DB.prepare('DELETE FROM mu_gcal_oauth_states WHERE state_hash=? AND user_id=? AND session_hash=?')
     .bind(await digest(stateParam), user.id, currentSessionHash)
     .run();
   }
   if (oauthError === 'access_denied') return safeSettingsRedirect(env, 'denied');
   return oauthFailure(env, oauthError === 'admin_policy_enforced' ? 'google_policy_blocked' : 'oauth_error');
  }

  const code = url.searchParams.get('code') || '';
  if (!/^[a-f0-9]{64}$/.test(stateParam) || !code || code.length > 2048) {
   return safeSettingsRedirect(env, 'invalid_state');
  }

  // Single-use atomic state consumption prevents replay & race attacks.
  const stateHash = await digest(stateParam);
  const consumed = await env.DB.prepare('DELETE FROM mu_gcal_oauth_states WHERE state_hash=? AND user_id=? AND session_hash=? RETURNING *')
   .bind(stateHash,user.id,currentSessionHash)
   .first<any>();

  if (!consumed) {
   return safeSettingsRedirect(env, 'invalid_state');
  }
  if (consumed.expires_at <= Date.now()) {
   return safeSettingsRedirect(env, 'expired_state');
  }
  if (consumed.redirect_uri !== config.redirectUri) {
   return safeSettingsRedirect(env, 'redirect_mismatch');
  }

  let codeVerifier: string;
  try {
   codeVerifier = await decryptSecret(
    consumed.code_verifier_enc,
    env.GOOGLE_TOKEN_ENCRYPTION_KEY,
    user.id,
    'pkce_verifier'
   );
  } catch {
   return safeSettingsRedirect(env, 'invalid_state');
  }

  // Exchange authorization code with PKCE verifier.
  let tokenData: any;
  try {
   const tokenRes = await fetchWithControlledRetry(
    GOOGLE_TOKEN_ENDPOINT,
    {
     method: 'POST',
     headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
     body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: config.redirectUri!,
     }).toString(),
    },
    0
   );
   tokenData = await tokenRes.json().catch(() => null);
   if (!tokenRes.ok) {
    const code = tokenData?.error === 'invalid_client' || tokenData?.error === 'unauthorized_client'
     ? 'google_client_error' : tokenData?.error === 'invalid_grant' ? 'google_grant_invalid' : 'exchange_failed';
    return oauthFailure(env, code, tokenRes.status);
   }
   if (typeof tokenData?.access_token !== 'string' || !tokenData.access_token) {
    return oauthFailure(env, 'exchange_failed', tokenRes.status);
   }
  } catch (error) {
   if (error instanceof GoogleApiError && error.code === 'PROVIDER_REDIRECT') {
    return oauthFailure(env, 'exchange_failed', error.status);
   }
   return oauthFailure(env, 'google_network_error');
  }

  const isSessionActive = () => env.DB.prepare('SELECT 1 FROM mu_sessions WHERE hash=? AND user_id=? AND expires>?')
   .bind(consumed.session_hash, user.id, Date.now()).first().then(Boolean);
  if (!await isSessionActive()) {
   await revokeGoogleTokenBestEffort(tokenData.access_token);
   return oauthFailure(env, 'session_expired');
  }

  const grantedScopeStr = typeof tokenData.scope === 'string' ? tokenData.scope : '';
  if (!hasAllRequiredScopes(grantedScopeStr)) {
   await revokeGoogleTokenBestEffort(String(tokenData.access_token));
   return safeSettingsRedirect(env, 'missing_scopes');
  }

  // Fetch user's calendarList using the newly granted access token to verify API access & identify primary calendar.
  let calItems: any[] = [];
  try {
   calItems = await fetchCalendarListWithToken(String(tokenData.access_token));
  } catch (error) {
   if (error instanceof GoogleApiError) {
    return oauthFailure(env, error.code === 'API_DISABLED' ? 'google_api_disabled' : 'calendar_fetch_failed', error.status);
   }
   return oauthFailure(env, 'calendar_fetch_failed');
  }

  const primaryItem = calItems.find(c => c?.primary === true);
  const discoveredEmail =
   primaryItem && typeof primaryItem.id === 'string' && primaryItem.id.includes('@')
    ? primaryItem.id.trim().toLowerCase()
    : '';
  if (!discoveredEmail) return oauthFailure(env, 'google_identity_unverified');
  const discoveredLabel = String(primaryItem.summaryOverride || primaryItem.summary || discoveredEmail).slice(0, 120);

  const existingConn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?')
   .bind(user.id)
   .first<any>();

  // Prevent mixing data if a user previously connected a DIFFERENT Google account without disconnecting first!
  if (
   existingConn &&
   existingConn.google_account_email &&
   discoveredEmail &&
   existingConn.google_account_email.toLowerCase() !== discoveredEmail
  ) {
   await revokeGoogleTokenBestEffort(String(tokenData.access_token));
   return safeSettingsRedirect(env, 'different_google_account');
  }

  const newRefreshRaw = typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token.trim() : '';
  if (!newRefreshRaw && (!existingConn?.refresh_token_enc || existingConn.google_account_email?.toLowerCase() !== discoveredEmail)) {
   await revokeGoogleTokenBestEffort(String(tokenData.access_token));
   return safeSettingsRedirect(env, 'missing_refresh_token');
  }

  const accessEnc = await encryptSecret(
   String(tokenData.access_token),
   env.GOOGLE_TOKEN_ENCRYPTION_KEY,
   user.id,
   'access_token'
  );
  const refreshEnc = newRefreshRaw
   ? await encryptSecret(newRefreshRaw, env.GOOGLE_TOKEN_ENCRYPTION_KEY, user.id, 'refresh_token')
   : existingConn.refresh_token_enc;

  const now = Date.now();
  const expiresIn = Number(tokenData.expires_in);
  const expiresInSec = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600;
  const connId = existingConn?.id || crypto.randomUUID();

  // A consumed OAuth state can outlive its session while Google responds.
  const activeSession = 'EXISTS(SELECT 1 FROM mu_sessions WHERE hash=? AND user_id=? AND expires>?)';
  const sessionParams = [consumed.session_hash, user.id, now] as const;
  const connectionWrite = existingConn
   ? env.DB.prepare(
    `UPDATE mu_gcal_connections SET
      google_account_email=CASE WHEN ?<>'' THEN ? ELSE google_account_email END,
      google_account_label=CASE WHEN ?<>'' THEN ? ELSE google_account_label END,
      access_token_enc=?,
      refresh_token_enc=?,
      token_expires_at=?,
      granted_scopes=?,
      status='connected',
      status_reason='',
      last_error_code='',
      last_error_message='',
      last_error_at=NULL,
      updated_at=?
     WHERE id=? AND user_id=? AND access_token_enc=? AND refresh_token_enc=? AND ${activeSession}`
   )
    .bind(
     discoveredEmail,
     discoveredEmail,
     discoveredLabel,
     discoveredLabel,
     accessEnc,
     refreshEnc,
     now + expiresInSec * 1000,
     grantedScopeStr,
     now,
     connId,
     user.id,
     existingConn.access_token_enc,
     existingConn.refresh_token_enc,
     ...sessionParams
    )
   : env.DB.prepare(
    `INSERT INTO mu_gcal_connections(id, user_id, google_account_email, google_account_label, access_token_enc, refresh_token_enc, token_expires_at, granted_scopes, status, status_reason, sync_mode, sync_enabled, auto_sync, export_calendar_id, export_goal_sessions, connected_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'connected', '', 'import_only', 0, 0, NULL, 0, ?, ? WHERE ${activeSession}`
   )
    .bind(connId, user.id, discoveredEmail, discoveredLabel, accessEnc, refreshEnc, now + expiresInSec * 1000, grantedScopeStr, now, now, ...sessionParams);
  const writes = [connectionWrite];
  for (const item of calItems) {
   if (!item?.id || typeof item.id !== 'string') continue;
   const role = String(item.accessRole || 'reader');
   const isWritable = role === 'owner' || role === 'writer' ? 1 : 0;
   const isPrimary = item.primary === true ? 1 : 0;
   const summary = String(item.summaryOverride || item.summary || item.id).trim().slice(0, 160);
   const tz = typeof item.timeZone === 'string' && item.timeZone.trim() ? item.timeZone.trim() : 'Asia/Tehran';
   const color = typeof item.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.backgroundColor) ? item.backgroundColor : '#AFCBE6';
   writes.push(env.DB.prepare(
    `INSERT INTO mu_gcal_calendars(connection_id, user_id, calendar_id, summary, time_zone, access_role, is_primary, is_writable, background_color, selected_import, remote_deleted, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?
     WHERE EXISTS (SELECT 1 FROM mu_gcal_connections WHERE id=? AND user_id=? AND access_token_enc=?)
     ON CONFLICT(connection_id, calendar_id) DO UPDATE SET
      summary=excluded.summary,
      time_zone=excluded.time_zone,
      access_role=excluded.access_role,
      is_primary=excluded.is_primary,
      is_writable=excluded.is_writable,
      background_color=excluded.background_color,
      remote_deleted=0,
      updated_at=excluded.updated_at`
   )
    .bind(connId, user.id, item.id, summary, tz, role, isPrimary, isWritable, color, now, connId, user.id, accessEnc));
  }
  try {
   const [saved] = await env.DB.batch(writes);
   if (!saved.meta.changes) {
    if (await isSessionActive()) return oauthFailure(env, 'google_connection_changed');
    await revokeGoogleTokenBestEffort(tokenData.access_token);
    return oauthFailure(env, 'session_expired');
   }
  } catch {
   return oauthFailure(env, 'google_save_failed');
  }

  return safeSettingsRedirect(env, 'connected');
 }

 // Authenticated user-scoped endpoints
 const cookie = req.headers.get('cookie') || '';
 const user = await currentUser(cookie, env);
 if (!user) return reply({ error: 'وارد حساب شو.' }, 401);

 if (req.method === 'GET') {
  if (path === '/api/google-calendar/status') {
   return reply(await buildStatusPayload(env, user.id));
  }
  if (path === '/api/google-calendar/calendars') {
   const config = checkGoogleBindings(env);
   if (!config.ok) return reply({ error: config.error }, 503);
   const conn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(user.id).first<any>();
   if (!conn || conn.status === 'disconnected') return reply({ error: 'تقویم گوگل متصل نیست.' }, 400);
   try {
    await refreshConnectionCalendars(env, conn.id, user.id);
    const statusPayload = await buildStatusPayload(env, user.id);
    return reply({ ok: true, calendars: statusPayload.calendars });
   } catch (err) {
    const msg = err instanceof GoogleApiError ? err.message : 'دریافت تقویم‌های گوگل انجام نشد.';
    const code = err instanceof GoogleApiError ? err.status : 502;
    return reply({ error: msg }, code >= 400 && code < 600 ? code : 502);
   }
  }
  return reply({ error: 'مسیر نامعتبر' }, 404);
 }

 // POST endpoints require strict same-origin CSRF check
 if (req.method !== 'POST' || req.headers.get('origin') !== url.origin) {
  return reply({ error: 'درخواست نامعتبر' }, 403);
 }

 if (path === '/api/google-calendar/connect') {
  const config = checkGoogleBindings(env);
  if (!config.ok) return reply({ error: config.error, code: config.code }, 503);
  if (!(await rateLimit(env, 'gcal-connect:' + user.id, 10, 600_000))) {
   return reply({ error: 'کمی بعد دوباره برای اتصال تلاش کن.' }, 429);
  }
  const sessionToken = extractSessionToken(cookie);
  if (!sessionToken) return reply({ error: 'نشست معتبر نیست؛ دوباره وارد شو.' }, 401);

  const body = req.headers.get('content-length') === '0' ? {} : await readBody(req).catch(() => ({}));
  const reconnect = Boolean((body as any)?.reconnect);

  const state = randomToken();
  const stateHash = await digest(state);
  const sessionHash = await digest(sessionToken);
  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const verifierEnc = await encryptSecret(codeVerifier, env.GOOGLE_TOKEN_ENCRYPTION_KEY, user.id, 'pkce_verifier');
  const now = Date.now();

  await env.DB.batch([
   env.DB.prepare('DELETE FROM mu_gcal_oauth_states WHERE user_id=? AND expires_at<=?').bind(user.id, now),
   env.DB.prepare(
    'INSERT INTO mu_gcal_oauth_states(state_hash, user_id, session_hash, code_verifier_enc, redirect_uri, reconnect, expires_at, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)'
   ).bind(stateHash, user.id, sessionHash, verifierEnc, config.redirectUri!, reconnect ? 1 : 0, now + OAUTH_STATE_TTL_MS, now),
  ]);

  const existingConn = reconnect
   ? await env.DB.prepare('SELECT google_account_email FROM mu_gcal_connections WHERE user_id=?')
      .bind(user.id)
      .first<{ google_account_email?: string }>()
   : null;

  const authParams = new URLSearchParams({
   client_id: env.GOOGLE_CLIENT_ID!,
   redirect_uri: config.redirectUri!,
   response_type: 'code',
   scope: GOOGLE_REQUIRED_SCOPES.join(' '),
   state,
   code_challenge: codeChallenge,
   code_challenge_method: 'S256',
   access_type: 'offline',
   include_granted_scopes: 'true',
   prompt: 'consent',
   ...(existingConn?.google_account_email ? { login_hint: existingConn.google_account_email } : {}),
  });

  return reply({ ok: true, url: `${GOOGLE_AUTH_ENDPOINT}?${authParams.toString()}` });
 }

 if (path === '/api/google-calendar/calendars') {
  const config = checkGoogleBindings(env);
  if (!config.ok) return reply({ error: config.error }, 503);
  if (!(await rateLimit(env, 'gcal-calendars:' + user.id, 20, 60_000))) {
   return reply({ error: 'کمی صبر کن.' }, 429);
  }
  const conn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(user.id).first<any>();
  if (!conn || conn.status === 'disconnected') return reply({ error: 'تقویم گوگل متصل نیست.' }, 400);
  try {
   const refreshed = await refreshConnectionCalendars(env, conn.id, user.id);
   const statusPayload = await buildStatusPayload(env, user.id);
   return reply({ ok: true, ...statusPayload, warning: refreshed.permissionWarning || '' });
  } catch (err) {
   const msg = err instanceof GoogleApiError ? err.message : 'به‌روزرسانی فهرست تقویم‌ها انجام نشد.';
   return reply({ error: msg }, err instanceof GoogleApiError && err.status === 401 ? 401 : 502);
  }
 }

 if (path === '/api/google-calendar/settings') {
  if (!(await rateLimit(env, 'gcal-settings:' + user.id, 30, 60_000))) {
   return reply({ error: 'کمی صبر کن.' }, 429);
  }
  const conn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(user.id).first<any>();
  if (!conn || conn.status === 'disconnected') return reply({ error: 'ابتدا حساب تقویم گوگل را متصل کن.' }, 400);

  const b: any = await readBody(req);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({ error: 'تنظیمات نامعتبر است.' }, 400);

  const syncMode = b.syncMode;
  if (!['import_only', 'export_only', 'two_way'].includes(syncMode)) {
   return reply({ error: 'نوع همگام‌سازی معتبر نیست.' }, 400);
  }
  if (!Array.isArray(b.selectedImportCalendarIds) || b.selectedImportCalendarIds.length > 50 || !b.selectedImportCalendarIds.every((x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 256)) {
   return reply({ error: 'فهرست تقویم‌های انتخاب‌شده معتبر نیست.' }, 400);
  }
  const autoSync = Boolean(b.autoSync);
  const exportGoalSessions = Boolean(b.exportGoalSessions);
  const exportCalendarId = typeof b.exportCalendarId === 'string' && b.exportCalendarId.trim() ? b.exportCalendarId.trim() : null;

  const knownCals = (
   await env.DB.prepare('SELECT * FROM mu_gcal_calendars WHERE connection_id=? AND remote_deleted=0')
    .bind(conn.id)
    .all<any>()
  ).results;
  const knownById = new Map(knownCals.map(c => [c.calendar_id, c]));

  const validImportIds = Array.from(new Set(b.selectedImportCalendarIds as string[])).filter(id => knownById.has(id));

  if (syncMode === 'import_only' && validImportIds.length === 0 && (b.enableSync !== false && (autoSync || b.requireSelection !== false))) {
   if (b.selectedImportCalendarIds.length > 0) {
    return reply({ error: 'تقویم انتخاب‌شده دیگر معتبر نیست؛ فهرست تقویم‌ها را تازه کن.' }, 400);
   }
  }

  if (syncMode === 'export_only' || syncMode === 'two_way') {
   if (!exportCalendarId) {
    return reply({ error: 'برای ارسال به گوگل، باید یک تقویم مقصد قابل‌ویرایش انتخاب کنی.' }, 400);
   }
   const targetCal = knownById.get(exportCalendarId);
   if (!targetCal) {
    return reply({ error: 'تقویم مقصد انتخاب‌شده پیدا نشد.' }, 400);
   }
   if (!targetCal.is_writable) {
    return reply({ error: 'تقویم انتخاب‌شده فقط خواندنی است؛ یک تقویم قابل‌ویرایش انتخاب کن.' }, 400);
   }
  }

  if (syncMode === 'two_way' && validImportIds.length === 0) {
   return reply({ error: 'در همگام‌سازی دوطرفه، دست‌کم یک تقویم برای ورود رویدادها انتخاب کن.' }, 400);
  }

  const syncEnabled =
   syncMode === 'import_only'
    ? validImportIds.length > 0
    : syncMode === 'export_only'
      ? Boolean(exportCalendarId)
      : validImportIds.length > 0 && Boolean(exportCalendarId);

  const now = Date.now();
  const statements = [
   env.DB.prepare('UPDATE mu_gcal_calendars SET selected_import=0, updated_at=? WHERE connection_id=?').bind(now, conn.id),
   ...validImportIds.map(calId =>
    env.DB.prepare('UPDATE mu_gcal_calendars SET selected_import=1, updated_at=? WHERE connection_id=? AND calendar_id=?').bind(now, conn.id, calId)
   ),
   env.DB.prepare(
    'UPDATE mu_gcal_connections SET sync_mode=?, sync_enabled=?, auto_sync=?, export_calendar_id=?, export_goal_sessions=?, last_error_code=CASE WHEN last_error_code=\'EXPORT_CALENDAR_UNWRITABLE\' THEN \'\' ELSE last_error_code END, last_error_message=CASE WHEN last_error_code=\'EXPORT_CALENDAR_UNWRITABLE\' THEN \'\' ELSE last_error_message END, updated_at=? WHERE id=? AND user_id=?'
   ).bind(
    syncMode,
    syncEnabled ? 1 : 0,
    autoSync && syncEnabled ? 1 : 0,
    syncMode === 'import_only' ? null : exportCalendarId,
    syncMode === 'import_only' ? 0 : exportGoalSessions ? 1 : 0,
    now,
    conn.id,
    user.id
   ),
  ];
  await env.DB.batch(statements);

  if (checkGoogleBindings(env).ok) {
   await reconcileWatchChannels(env, conn.id, user.id);
  }

  return reply({ ok: true, ...(await buildStatusPayload(env, user.id)) });
 }

 if (path === '/api/google-calendar/sync') {
  const config = checkGoogleBindings(env);
  if (!config.ok) return reply({ error: config.error }, 503);
  if (!(await rateLimit(env, 'gcal-sync:' + user.id, 15, 60_000))) {
   return reply({ error: 'تعداد درخواست‌های همگام‌سازی زیاد است؛ کمی صبر کن.' }, 429);
  }
  const conn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(user.id).first<any>();
  if (!conn || conn.status === 'disconnected') return reply({ error: 'ابتدا تقویم گوگل را متصل کن.' }, 400);

  const b: any = req.headers.get('content-length') === '0' ? {} : await readBody(req).catch(() => ({}));
  if (b?.action === 'resolve_conflict') {
   if (typeof b.mappingId !== 'string' || !['keep_local', 'keep_google'].includes(b.resolution)) {
    return reply({ error: 'گزینهٔ حل تداخل نامعتبر است.' }, 400);
   }
   try {
    await resolveMappingConflict(env, conn, b.mappingId, b.resolution);
    return reply({ ok: true, ...(await buildStatusPayload(env, user.id)) });
   } catch (err) {
    const msg = err instanceof GoogleApiError ? err.message : 'حل تداخل انجام نشد؛ دوباره تلاش کن.';
    return reply({ error: msg }, err instanceof GoogleApiError ? err.status : 502);
   }
  }

  try {
   const summary = await runConnectionSync(env, conn.id);
   return reply({ ok: true, syncSummary: summary, ...(await buildStatusPayload(env, user.id)) });
  } catch (err) {
   const msg = err instanceof GoogleApiError ? err.message : 'همگام‌سازی انجام نشد؛ دوباره تلاش کن.';
   const status = err instanceof GoogleApiError && err.status >= 400 && err.status < 600 ? err.status : 502;
   return reply({ error: msg, ...(await buildStatusPayload(env, user.id)) }, status);
  }
 }

 if (path === '/api/google-calendar/disconnect') {
  if (!(await rateLimit(env, 'gcal-disconnect:' + user.id, 10, 60_000))) {
   return reply({ error: 'کمی صبر کن.' }, 429);
  }
  const b: any = await readBody(req);
  if (!b || b.confirm !== true || !['delete', 'keep'].includes(b.importedEventsAction)) {
   return reply({ error: 'تأیید قطع اتصال و نحوهٔ مدیریت رویدادهای واردشده لازم است.' }, 400);
  }

  const conn = await env.DB.prepare('SELECT * FROM mu_gcal_connections WHERE user_id=?').bind(user.id).first<any>();
  if (!conn) {
   return reply({ ok: true, revoked: true, ...(await buildStatusPayload(env, user.id)) });
  }

  // 1. Immediately disable future sync and cancel pending outbox operations.
  const now = Date.now();
  await env.DB.batch([
   env.DB.prepare('UPDATE mu_gcal_connections SET sync_enabled=0, auto_sync=0, updated_at=? WHERE id=?').bind(now, conn.id),
   env.DB.prepare("UPDATE mu_gcal_outbox SET status='cancelled', updated_at=? WHERE connection_id=? AND status IN ('pending','processing')").bind(now, conn.id),
  ]);

  // 2. Stop active Google push notification channels best-effort while the connection token is still usable.
  if (hasValidEncryptionKey(env.GOOGLE_TOKEN_ENCRYPTION_KEY)) {
   const activeChannels = (
    await env.DB.prepare("SELECT * FROM mu_gcal_watch_channels WHERE connection_id=? AND status='active'")
     .bind(conn.id)
     .all<any>()
   ).results;
   for (const ch of activeChannels) {
    try { await stopWatchChannelBestEffort(env, ch); }
    catch (err) { if (!(err instanceof GoogleSyncPaused)) throw err; }
   }
  }

  await env.DB.prepare("UPDATE mu_gcal_connections SET status='disconnected', updated_at=? WHERE id=?").bind(Date.now(), conn.id).run();

  // 3. Revoke OAuth refresh/access token at Google and report honestly if revocation fails.
  let revoked = false;
  if (hasValidEncryptionKey(env.GOOGLE_TOKEN_ENCRYPTION_KEY)) {
   let tokenToRevoke = '';
   try {
    tokenToRevoke = await decryptSecret(conn.refresh_token_enc, env.GOOGLE_TOKEN_ENCRYPTION_KEY, user.id, 'refresh_token');
   } catch {
    try {
     tokenToRevoke = await decryptSecret(conn.access_token_enc, env.GOOGLE_TOKEN_ENCRYPTION_KEY, user.id, 'access_token');
    } catch {
     tokenToRevoke = '';
    }
   }
   if (tokenToRevoke) {
    revoked = await revokeGoogleTokenBestEffort(tokenToRevoke);
   }
  }

  // 4. Remove tokens, mappings, channels, and keep/delete imported Google copies locally (never touching Google Calendar events!).
  const cleanup = await purgeUserGoogleCalendarData(env.DB, user.id, b.importedEventsAction);

  return reply({
   ok: true,
   revoked,
   revocationWarning: !revoked
    ? 'اتصال در روزاما قطع و تمام توکن‌های ذخیره‌شده حذف شدند، اما لغو خودکار دسترسی در سرور گوگل تأیید نشد. برای اطمینان کامل، از بخش Security → Third-party connections در حساب گوگل خود (myaccount.google.com/permissions) دسترسی Roozama را بررسی و لغو کن.'
    : '',
   removedEvents: cleanup.removedEvents,
   keptEvents: cleanup.keptEvents,
   ...(await buildStatusPayload(env, user.id)),
  });
 }

 return reply({ error: 'مسیر نامعتبر' }, 404);
}
