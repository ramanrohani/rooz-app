'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import { AlertCircle, Check, LoaderCircle, RefreshCw, Unplug } from 'lucide-react';
import { fa } from '../lib/calendar';
import ModalDialog from './modal-dialog';

export type GcalCalendarItem = {
 id: string;
 summary: string;
 timeZone: string;
 accessRole: string;
 primary: boolean;
 writable: boolean;
 color: string;
 selectedImport: boolean;
 lastSyncedAt: number | null;
};

export type GcalConflictItem = {
 mappingId: string;
 roozEventId: string;
 reason: string;
 detectedAt: number;
 local: { deleted: boolean; title: string; date: string; start: string; end: string; allDay: boolean } | null;
 remote: { deleted: boolean; title: string; date: string; start: string; end: string; allDay: boolean } | null;
};

export type GcalStatus = {
 configured: boolean;
 configError: string;
 connected: boolean;
 status: 'connected' | 'reauth_required' | 'error' | 'disconnected';
 statusReason: string;
 accountEmail: string;
 accountLabel: string;
 syncMode: 'import_only' | 'export_only' | 'two_way';
 syncEnabled: boolean;
 autoSync: boolean;
 exportCalendarId: string | null;
 exportGoalSessions: boolean;
 lastSyncAt: number | null;
 lastErrorMessage: string;
 pendingOutboxCount: number;
 calendars: GcalCalendarItem[];
 conflicts: GcalConflictItem[];
};

const emptyStatus: GcalStatus = {
 configured: false,
 configError: '',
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

export function normalizeGcalStatus(raw: unknown): GcalStatus {
 const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
 if (typeof obj.configured !== 'boolean' || typeof obj.connected !== 'boolean') {
  return emptyStatus;
 }
 return {
  configured: obj.configured,
  configError: typeof obj.configError === 'string' ? obj.configError : '',
  connected: obj.connected,
  status:
   obj.status === 'connected' || obj.status === 'reauth_required' || obj.status === 'error'
    ? obj.status
    : 'disconnected',
  statusReason: typeof obj.statusReason === 'string' ? obj.statusReason : '',
  accountEmail: typeof obj.accountEmail === 'string' ? obj.accountEmail : '',
  accountLabel: typeof obj.accountLabel === 'string' ? obj.accountLabel : '',
  syncMode:
   obj.syncMode === 'export_only' || obj.syncMode === 'two_way' ? obj.syncMode : 'import_only',
  syncEnabled: Boolean(obj.syncEnabled),
  autoSync: Boolean(obj.autoSync),
  exportCalendarId: typeof obj.exportCalendarId === 'string' ? obj.exportCalendarId : null,
  exportGoalSessions: Boolean(obj.exportGoalSessions),
  lastSyncAt: typeof obj.lastSyncAt === 'number' ? obj.lastSyncAt : null,
  lastErrorMessage: typeof obj.lastErrorMessage === 'string' ? obj.lastErrorMessage : '',
  pendingOutboxCount: typeof obj.pendingOutboxCount === 'number' ? obj.pendingOutboxCount : 0,
  calendars: Array.isArray(obj.calendars) ? (obj.calendars as GcalCalendarItem[]) : [],
  conflicts: Array.isArray(obj.conflicts) ? (obj.conflicts as GcalConflictItem[]) : [],
 };
}

function GoogleCalendarIcon() {
 return (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="gcal-brand-icon">
   <rect x="3" y="4" width="18" height="17" rx="3.5" fill="#4285F4" opacity="0.16" />
   <path d="M7 3v3M17 3v3M3.5 9h17" stroke="#4285F4" strokeWidth="2" strokeLinecap="round" />
   <rect x="3.5" y="4.5" width="17" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
   <circle cx="8.5" cy="13.5" r="1.4" fill="#EA4335" />
   <circle cx="12" cy="13.5" r="1.4" fill="#FBBC04" />
   <circle cx="15.5" cy="13.5" r="1.4" fill="#34A853" />
   <circle cx="8.5" cy="17" r="1.4" fill="#4285F4" />
   <circle cx="12" cy="17" r="1.4" fill="#34A853" />
  </svg>
 );
}

function formatTehranSyncTime(ts: number | null): string {
 if (!ts) return 'هنوز انجام نشده';
 try {
  return new Intl.DateTimeFormat('fa-IR', {
   timeZone: 'Asia/Tehran',
   month: 'short',
   day: 'numeric',
   hour: '2-digit',
   minute: '2-digit',
  }).format(new Date(ts));
 } catch {
  return 'انجام شده';
 }
}

export default function GoogleCalendarSettings({
 onSynced,
 toast,
 onStatusLoaded,
}: {
 onSynced?: () => void;
 toast: (msg: string) => void;
 onStatusLoaded?: (status: GcalStatus) => void;
}) {
 const calListId = useId();
 const [state, setState] = useState<GcalStatus | null>(null);
 const [loading, setLoading] = useState(true);
 const [statusError, setStatusError] = useState(false);
 const [statusRetry, setStatusRetry] = useState(0);
 const [busyAction, setBusyAction] = useState<string>('');
 const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

 const [syncMode, setSyncMode] = useState<'import_only' | 'export_only' | 'two_way'>('import_only');
 const [selectedImports, setSelectedImports] = useState<string[]>([]);
 const [exportCalId, setExportCalId] = useState<string>('');
 const [autoSync, setAutoSync] = useState<boolean>(false);
 const [exportGoalSessions, setExportGoalSessions] = useState<boolean>(false);

 const [disconnectOpen, setDisconnectOpen] = useState(false);
 const [disconnectChoice, setDisconnectChoice] = useState<'keep' | 'delete'>('keep');

 const applyServerStatus = useCallback(
  (next: GcalStatus) => {
   setState(next);
   setSyncMode(next.syncMode);
   setSelectedImports(next.calendars.filter(c => c.selectedImport).map(c => c.id));
   setExportCalId(next.exportCalendarId || '');
   setAutoSync(next.autoSync);
   setExportGoalSessions(next.exportGoalSessions);
   onStatusLoaded?.(next);
  },
  [onStatusLoaded]
 );

 useEffect(() => {
  const controller = new AbortController();
  fetch('/api/google-calendar/status', {
   credentials: 'include', cache: 'no-store', signal: controller.signal,
  })
   .then(res => {
    if (!res.ok) throw new Error('Google Calendar status request failed');
    return res.json();
   })
   .then(raw => {
    if (!controller.signal.aborted) {
     applyServerStatus(normalizeGcalStatus(raw));
     setStatusError(false);
    }
   })
   .catch(() => {
    if (!controller.signal.aborted) setStatusError(true);
   })
   .finally(() => {
    if (!controller.signal.aborted) setLoading(false);
   });
  return () => controller.abort();
 }, [applyServerStatus, statusRetry]);

 async function startConnect(reconnect = false) {
  if (busyAction) return;
  setBusyAction(reconnect ? 'reconnect' : 'connect');
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/connect', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reconnect }),
   });
   const data = (await res.json()) as { url?: string; error?: string };
   if (!res.ok || !data.url) {
    throw new Error(data.error || 'آغاز اتصال به گوگل کلندر انجام نشد.');
   }
   window.location.assign(data.url);
  } catch (err) {
   setFeedback({
    kind: 'error',
    text: err instanceof Error ? err.message : 'ارتباط با سرور برقرار نشد.',
   });
   setBusyAction('');
  }
 }

 async function refreshCalendars() {
  if (busyAction) return;
  setBusyAction('calendars');
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/calendars', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
   });
   const data = (await res.json()) as Record<string, unknown> & { error?: string; warning?: string };
   if (!res.ok) throw new Error(data.error || 'به‌روزرسانی فهرست تقویم‌ها انجام نشد.');
   applyServerStatus(normalizeGcalStatus(data));
   setFeedback({
    kind: 'ok',
    text: data.warning ? String(data.warning) : 'فهرست تقویم‌های گوگل به‌روز شد.',
   });
  } catch (err) {
   setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'به‌روزرسانی انجام نشد.' });
  } finally {
   setBusyAction('');
  }
 }

 async function saveSettings() {
  if (busyAction) return;
  setBusyAction('save');
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/settings', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
     syncMode,
     selectedImportCalendarIds: selectedImports,
     exportCalendarId: syncMode === 'import_only' ? null : exportCalId || null,
     autoSync,
     exportGoalSessions: syncMode === 'import_only' ? false : exportGoalSessions,
    }),
   });
   const data = (await res.json()) as Record<string, unknown> & { error?: string };
   if (!res.ok) throw new Error(data.error || 'ذخیره تنظیمات همگام‌سازی انجام نشد.');
   applyServerStatus(normalizeGcalStatus(data));
   setFeedback({ kind: 'ok', text: 'تنظیمات همگام‌سازی تقویم گوگل ذخیره شد.' });
   toast('تنظیمات تقویم گوگل ذخیره شد.');
  } catch (err) {
   setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'ذخیره تنظیمات انجام نشد.' });
  } finally {
   setBusyAction('');
  }
 }

 async function syncNow() {
  if (busyAction) return;
  setBusyAction('sync');
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
   });
   const data = (await res.json()) as Record<string, unknown> & {
    error?: string;
    syncSummary?: { imported: number; updated: number; deleted: number; exported: number; conflicts: number };
   };
   if (typeof data.connected === 'boolean') {
    applyServerStatus(normalizeGcalStatus(data));
   }
   if (!res.ok) throw new Error(data.error || 'همگام‌سازی انجام نشد.');
   const s = data.syncSummary;
   const detail = s
    ? `همگام‌سازی انجام شد (${fa(s.imported + s.updated)} دریافت، ${fa(s.exported)} ارسال${s.conflicts ? `، ${fa(s.conflicts)} تداخل` : ''}).`
    : 'همگام‌سازی اکنون با موفقیت انجام شد.';
   setFeedback({ kind: 'ok', text: detail });
   onSynced?.();
   toast('همگام‌سازی با تقویم گوگل انجام شد.');
  } catch (err) {
   setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'همگام‌سازی انجام نشد.' });
  } finally {
   setBusyAction('');
  }
 }

 async function resolveConflict(mappingId: string, resolution: 'keep_local' | 'keep_google') {
  if (busyAction) return;
  setBusyAction('conflict:' + mappingId);
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'resolve_conflict', mappingId, resolution }),
   });
   const data = (await res.json()) as Record<string, unknown> & { error?: string };
   if (!res.ok) throw new Error(data.error || 'حل تداخل انجام نشد.');
   applyServerStatus(normalizeGcalStatus(data));
   setFeedback({ kind: 'ok', text: 'تداخل همگام‌سازی برطرف شد.' });
   onSynced?.();
  } catch (err) {
   setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'حل تداخل ناموفق بود.' });
  } finally {
   setBusyAction('');
  }
 }

 async function confirmDisconnect() {
  if (busyAction) return;
  setBusyAction('disconnect');
  setFeedback(null);
  try {
   const res = await fetch('/api/google-calendar/disconnect', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: true, importedEventsAction: disconnectChoice }),
   });
   const data = (await res.json()) as Record<string, unknown> & {
    error?: string;
    revocationWarning?: string;
   };
   if (!res.ok) throw new Error(data.error || 'قطع اتصال انجام نشد.');
   applyServerStatus(normalizeGcalStatus(data));
   setDisconnectOpen(false);
   setFeedback({
    kind: data.revocationWarning ? 'error' : 'ok',
    text: data.revocationWarning
     ? String(data.revocationWarning)
     : 'اتصال به تقویم گوگل قطع شد.',
   });
   onSynced?.();
   toast('اتصال تقویم گوگل قطع شد.');
  } catch (err) {
   setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'قطع اتصال انجام نشد.' });
  } finally {
   setBusyAction('');
  }
 }

 function toggleCalendarImport(calId: string, checked: boolean) {
  setSelectedImports(prev => (checked ? Array.from(new Set([...prev, calId])) : prev.filter(id => id !== calId)));
 }

 const writableCalendars = (state?.calendars || []).filter(c => c.writable);
 const limitedDeferred=state?.statusReason==='STAGING_LIMITED_GOOGLE_DEFERRED';
 const statusBadgeLabel = limitedDeferred?'موقتاً غیرفعال':loading
  ? 'در حال بررسی…'
  : statusError
   ? 'وضعیت نامشخص'
   : !state?.connected
    ? state?.configured
      ? 'متصل نیست'
      : 'در انتظار تنظیم سرور'
    : state.status === 'reauth_required'
      ? 'نیازمند اتصال مجدد'
      : state.status === 'error'
        ? 'خطا در همگام‌سازی'
        : 'متصل';

 return (
  <section className="settings-card gcal-settings" aria-labelledby="gcal-settings-title">
   <div className="section-heading">
    <h2 id="gcal-settings-title">
     <GoogleCalendarIcon />
     اتصال به تقویم گوگل
    </h2>
    <span className={`subtle-badge gcal-badge ${state?.connected ? `is-${state.status}` : ''}`}>
     {statusBadgeLabel}
    </span>
   </div>

   <p className="helper">
    تقویم شخصی گوگل خودت را به روزاما متصل کن. رویدادهای واردشده به‌طور پیش‌فرض خصوصی‌اند و فقط بازهٔ مشغول‌بودن در محاسبهٔ زمان‌های آزاد لحاظ می‌شود.
   </p>

   {!loading && statusError && (
    <>
     <p className="gcal-notice" role="alert">وضعیت اتصال تقویم گوگل دریافت نشد.</p>
     <button type="button" className="outline-button" onClick={() => {
      setLoading(true);
      setStatusRetry(attempt => attempt + 1);
     }}>بررسی دوباره</button>
    </>
   )}

   {!loading && !statusError && limitedDeferred && <p className="gcal-notice" role="status">{state?.configError}</p>}
   {!loading && !statusError && !state?.connected && !limitedDeferred && (
    <>
     {state?.configError && (
      <p className="gcal-notice" role="status">
       {state.configError}
      </p>
     )}
     <button
      type="button"
      className="primary"
      disabled={!state?.configured || Boolean(busyAction)}
      onClick={() => void startConnect(false)}
     >
      {busyAction === 'connect' ? <LoaderCircle size={16} className="spin" /> : <GoogleCalendarIcon />}
      اتصال به گوگل کلندر
     </button>
    </>
   )}

   {!loading && !statusError && state?.connected && !limitedDeferred && (
    <div className="gcal-connected-body">
     <div className="setting-row">
      <span>حساب گوگل متصل‌شده</span>
      <bdi dir="ltr" className="gcal-account-value">
       {state.accountEmail || state.accountLabel || 'حساب گوگل متصل'}
      </bdi>
     </div>

     <div className="setting-row">
      <span>آخرین همگام‌سازی</span>
      <span>{formatTehranSyncTime(state.lastSyncAt)}</span>
     </div>

     {(state.status === 'reauth_required' || state.lastErrorMessage) && (
      <div className="gcal-error-box" role="alert">
       <AlertCircle size={16} />
       <div>
        <strong>
         {state.status === 'reauth_required' ? 'نیاز به تمدید دسترسی گوگل' : 'وضعیت همگام‌سازی'}
        </strong>
        <p>
         {state.lastErrorMessage ||
          'مجوز دسترسی گوگل منقضی یا لغو شده است. برای ادامهٔ همگام‌سازی، «اتصال مجدد» را بزن.'}
        </p>
       </div>
      </div>
     )}

     {state.conflicts.length > 0 && (
      <div className="gcal-conflicts" role="region" aria-label="تداخل‌های همگام‌سازی">
       <strong>تداخل همگام‌سازی ({fa(state.conflicts.length)})</strong>
       <p className="helper">
        این رویداد پیش از تکمیل همگام‌سازی در هر دو تقویم تغییر کرده است. هر دو نسخه حفظ شده‌اند؛ نسخهٔ نهایی را انتخاب کن:
       </p>
       {state.conflicts.map(c => (
        <div key={c.mappingId} className="gcal-conflict-item">
         <div className="gcal-conflict-versions">
          <span>
           <b>روزاما:</b>{' '}
           {c.local?.deleted
            ? 'حذف‌شده در روزاما'
            : <>{c.local?.title || 'رویداد'} (<bdi dir="ltr">{c.local?.date}</bdi>{c.local?.allDay ? ' · تمام‌روز' : <> · <bdi dir="ltr">{c.local?.start}–{c.local?.end}</bdi></>})</>}
          </span>
          <span>
           <b>گوگل:</b>{' '}
           {c.remote?.deleted
            ? 'حذف‌شده در گوگل'
            : <>{c.remote?.title || 'رویداد'} (<bdi dir="ltr">{c.remote?.date}</bdi>{c.remote?.allDay ? ' · تمام‌روز' : <> · <bdi dir="ltr">{c.remote?.start}–{c.remote?.end}</bdi></>})</>}
          </span>
         </div>
         <div className="gcal-conflict-actions">
          <button
           type="button"
           className="outline-button compact-btn"
           disabled={Boolean(busyAction)}
           onClick={() => void resolveConflict(c.mappingId, 'keep_local')}
          >
           نگه‌داشتن نسخهٔ روزاما
          </button>
          <button
           type="button"
           className="outline-button compact-btn"
           disabled={Boolean(busyAction)}
           onClick={() => void resolveConflict(c.mappingId, 'keep_google')}
          >
           نگه‌داشتن نسخهٔ گوگل
          </button>
         </div>
        </div>
       ))}
      </div>
     )}

     <label>
      نوع همگام‌سازی
      <select
       aria-label="نوع همگام‌سازی"
       value={syncMode}
       disabled={Boolean(busyAction)}
       onChange={e => setSyncMode(e.target.value as 'import_only' | 'export_only' | 'two_way')}
      >
       <option value="import_only">فقط ورود از تقویم گوگل (پیش‌فرض امن)</option>
       <option value="export_only">فقط ارسال رویدادهای انتخابی به گوگل</option>
       <option value="two_way">همگام‌سازی دوطرفه</option>
      </select>
     </label>

     {syncMode !== 'export_only' && (
      <div className="gcal-calendars-section">
       <div className="gcal-subhead">
        <span>انتخاب تقویم‌ها</span>
        <button
         type="button"
         className="text-button"
         disabled={Boolean(busyAction)}
         onClick={() => void refreshCalendars()}
         aria-label="به‌روزرسانی فهرست تقویم‌ها"
        >
         <RefreshCw size={13} className={busyAction === 'calendars' ? 'spin' : ''} />
         به‌روزرسانی فهرست
        </button>
       </div>
       {state.calendars.length === 0 ? (
        <p className="helper">تقویمی یافت نشد؛ دکمهٔ به‌روزرسانی فهرست را بزن.</p>
       ) : (
        <div className="gcal-calendar-list" role="group" aria-label="انتخاب تقویم‌ها">
         {state.calendars.map((cal, idx) => (
          <label key={cal.id} htmlFor={`${calListId}-${idx}`} className="gcal-calendar-option">
           <input
            id={`${calListId}-${idx}`}
            type="checkbox"
            checked={selectedImports.includes(cal.id)}
            disabled={Boolean(busyAction)}
            onChange={e => toggleCalendarImport(cal.id, e.target.checked)}
           />
           <span className="gcal-cal-dot" aria-hidden="true" style={{ backgroundColor: cal.color || '#AFCBE6' }} />
           <span className="gcal-cal-info">
            {cal.summary}
            {cal.primary ? ' (اصلی)' : ''}
            <small>
             <bdi dir="ltr">{cal.timeZone}</bdi> · {cal.writable ? 'قابل‌ویرایش' : 'فقط خواندنی'}
            </small>
           </span>
          </label>
         ))}
        </div>
       )}
      </div>
     )}

     {syncMode !== 'import_only' && (
      <>
       <label>
        تقویم مقصد ارسال
        <select
         aria-label="تقویم مقصد ارسال"
         value={exportCalId}
         disabled={Boolean(busyAction)}
         onChange={e => setExportCalId(e.target.value)}
        >
         <option value="">یک تقویم قابل‌ویرایش انتخاب کن…</option>
         {writableCalendars.map(cal => (
          <option key={cal.id} value={cal.id}>
           {cal.summary}
           {cal.primary ? ' (اصلی)' : ''}
          </option>
         ))}
        </select>
       </label>
       {writableCalendars.length === 0 && (
        <p className="helper">هیچ تقویم قابل‌ویرایشی در حساب متصل یافت نشد.</p>
       )}
       <label className="cycle-check gcal-switch">
        <input
         type="checkbox"
         role="switch"
         aria-label="ارسال جلسه‌های زمان‌بندی‌شدهٔ اهداف هوشمند"
         checked={exportGoalSessions}
         disabled={Boolean(busyAction)}
         onChange={e => setExportGoalSessions(e.target.checked)}
        />
        ارسال جلسه‌های زمان‌بندی‌شدهٔ اهداف هوشمند
       </label>
      </>
     )}

     <label className="cycle-check gcal-switch">
      <input
       type="checkbox"
       role="switch"
       aria-label="همگام‌سازی خودکار"
       checked={autoSync}
       disabled={Boolean(busyAction)}
       onChange={e => setAutoSync(e.target.checked)}
      />
      همگام‌سازی خودکار
     </label>

     <div className="gcal-actions">
      <button
       type="button"
       className="primary compact-btn"
       disabled={Boolean(busyAction)}
       onClick={() => void saveSettings()}
      >
       {busyAction === 'save' ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
       ذخیره تنظیمات همگام‌سازی
      </button>

      <button
       type="button"
       className="outline-button compact-btn"
       disabled={Boolean(busyAction) || !state.syncEnabled || state.status === 'reauth_required'}
       onClick={() => void syncNow()}
      >
       <RefreshCw size={15} className={busyAction === 'sync' ? 'spin' : ''} />
       همگام‌سازی اکنون
      </button>

      <button
       type="button"
       className={state.status === 'reauth_required' ? 'primary compact-btn' : 'outline-button compact-btn'}
       disabled={Boolean(busyAction) || !state.configured}
       onClick={() => void startConnect(true)}
      >
       <RefreshCw size={15} className={busyAction === 'reconnect' ? 'spin' : ''} />
       اتصال مجدد
      </button>

      <button
       type="button"
       className="danger-button compact-btn"
       disabled={Boolean(busyAction)}
       onClick={() => setDisconnectOpen(true)}
      >
       <Unplug size={15} />
       قطع اتصال
      </button>
     </div>
    </div>
   )}

   {feedback && (
    <p
     className={`gcal-feedback ${feedback.kind === 'error' ? 'is-error' : ''}`}
     role={feedback.kind === 'error' ? 'alert' : 'status'}
    >
     {feedback.text}
    </p>
   )}

   {disconnectOpen && (
    <ModalDialog
     role="alertdialog"
     label="قطع اتصال تقویم گوگل"
     className="compact-dialog gcal-disconnect-dialog"
     onClose={() => setDisconnectOpen(false)}
    >
      <div className="section-heading">
       <h2>قطع اتصال تقویم گوگل</h2>
       <button type="button" onClick={() => setDisconnectOpen(false)} aria-label="بستن">
        ×
       </button>
      </div>
      <p className="helper">
       همگام‌سازی متوقف می‌شود، مجوز OAuth لغو و توکن‌های ذخیره‌شده حذف می‌شوند. رویدادهای اصلی داخل تقویم گوگل و رویدادهای محلی روزاما هرگز حذف نمی‌شوند.
      </p>
      <fieldset className="gcal-disconnect-choices">
       <legend>تکلیف رویدادهای واردشده از گوگل در روزاما:</legend>
       <label className="goal-conflict-option">
        <input
         type="radio"
         name="gcalDisconnectAction"
         checked={disconnectChoice === 'keep'}
         onChange={() => setDisconnectChoice('keep')}
        />
        نگه‌داشتن به‌عنوان کپی مستقل محلی در روزاما
       </label>
       <label className="goal-conflict-option">
        <input
         type="radio"
         name="gcalDisconnectAction"
         checked={disconnectChoice === 'delete'}
         onChange={() => setDisconnectChoice('delete')}
        />
        حذف رویدادهای واردشدهٔ گوگل از روزاما
       </label>
      </fieldset>
      <div className="modal-actions">
       <button
        type="button"
        className="danger-button"
        disabled={busyAction === 'disconnect'}
        onClick={() => void confirmDisconnect()}
       >
        {busyAction === 'disconnect' ? 'در حال قطع اتصال…' : 'تأیید قطع اتصال'}
       </button>
       <button
        type="button"
        className="outline-button compact-btn"
        disabled={busyAction === 'disconnect'}
        onClick={() => setDisconnectOpen(false)}
       >
        انصراف
       </button>
      </div>
    </ModalDialog>
   )}
  </section>
 );
}
