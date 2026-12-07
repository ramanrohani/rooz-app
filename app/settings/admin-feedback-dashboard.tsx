'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import {
 FEEDBACK_CATEGORIES,
 FEEDBACK_CATEGORY_LABELS,
 FEEDBACK_PRIORITIES,
 FEEDBACK_PRIORITY_LABELS,
 FEEDBACK_STATUSES,
 FEEDBACK_STATUS_LABELS,
 type AllowedDiagnostics,
 type FeedbackCategory,
 type FeedbackPriority,
 type FeedbackStatus,
} from '../../lib/feedback-validation';

type AdminReport = {
 id: string;
 reference: string;
 category: FeedbackCategory;
 title: string;
 description: string;
 reproductionSteps: string;
 diagnostics: AllowedDiagnostics | null;
 status: FeedbackStatus;
 priority: FeedbackPriority;
 duplicateOf: string | null;
 adminResponse: string;
 internalNotes: string;
 githubIssueNumber: number | null;
 githubIssueUrl: string;
 attachmentId: string | null;
 createdAt: number;
 updatedAt: number;
 duplicateCandidates: { id: string; reference: string; title: string; score: number }[];
 auditHistory: { id: string; action: string; detail: Record<string, unknown>; createdAt: number }[];
};

type AdminStats = {
 total: number;
 byStatus: Record<FeedbackStatus, number>;
 highPriorityOpen: number;
};

type GitHubPreview = {
 draft: { title: string; body: string; labels: string[] };
 alreadyCreated: boolean;
 githubIssueNumber: number | null;
 githubIssueUrl: string;
 githubConfigured: boolean;
};

export default function AdminFeedbackDashboard() {
 const [stats, setStats] = useState<AdminStats | null>(null);
 const [reports, setReports] = useState<AdminReport[]>([]);
 const [githubConfigured, setGithubConfigured] = useState(false);
 const [search, setSearch] = useState('');
 const [statusFilter, setStatusFilter] = useState('');
 const [categoryFilter, setCategoryFilter] = useState('');
 const [priorityFilter, setPriorityFilter] = useState('');
 const [selectedId, setSelectedId] = useState<string | null>(null);
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const [notice, setNotice] = useState('');

 const [editStatus, setEditStatus] = useState<FeedbackStatus>('new');
 const [editPriority, setEditPriority] = useState<FeedbackPriority>('medium');
 const [editDuplicate, setEditDuplicate] = useState('');
 const [editResponse, setEditResponse] = useState('');
 const [editNotes, setEditNotes] = useState('');

 const [ghPreview, setGhPreview] = useState<GitHubPreview | null>(null);
 const [ghApproved, setGhApproved] = useState(false);
 const [ghBusy, setGhBusy] = useState(false);
 const [reloadTick, setReloadTick] = useState(0);

 useEffect(() => {
  let cancelled = false;
  const params = new URLSearchParams();
  if (search.trim()) params.set('q', search.trim());
  if (statusFilter) params.set('status', statusFilter);
  if (categoryFilter) params.set('category', categoryFilter);
  if (priorityFilter) params.set('priority', priorityFilter);
  const qs = params.toString();
  fetch(`/api/admin/feedback${qs ? `?${qs}` : ''}`, { cache: 'no-store' })
   .then(async res => {
    const body = (await res.json()) as {
     stats?: AdminStats;
     reports?: AdminReport[];
     githubConfigured?: boolean;
     error?: string;
    };
    if (!res.ok) throw new Error(body.error || 'دسترسی به داشبورد مدیریت مجاز نیست.');
    return body;
   })
   .then(body => {
    if (cancelled) return;
    setStats(body.stats || null);
    setReports(Array.isArray(body.reports) ? body.reports : []);
    setGithubConfigured(Boolean(body.githubConfigured));
    setError('');
    setLoading(false);
   })
   .catch(err => {
    if (cancelled) return;
    setError(err instanceof Error ? err.message : 'دریافت گزارش‌ها انجام نشد.');
    setLoading(false);
   });
  return () => {
   cancelled = true;
  };
 }, [search, statusFilter, categoryFilter, priorityFilter, reloadTick]);

 function load() {
  setLoading(true);
  setError('');
  setReloadTick(t => t + 1);
 }

 const selected = reports.find(r => r.id === selectedId) || null;

 function openReport(report: AdminReport) {
  setSelectedId(report.id);
  setEditStatus(report.status);
  setEditPriority(report.priority);
  setEditDuplicate(report.duplicateOf || '');
  setEditResponse(report.adminResponse);
  setEditNotes(report.internalNotes);
  setGhPreview(null);
  setGhApproved(false);
  setNotice('');
 }

 async function saveChanges() {
  if (!selected || saving) return;
  setSaving(true);
  setNotice('');
  setError('');
  try {
   const res = await fetch(`/api/admin/feedback/${selected.id}/update`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
     status: editStatus,
     priority: editPriority,
     duplicateOf: editDuplicate || null,
     adminResponse: editResponse,
     internalNotes: editNotes,
    }),
   });
   const body = (await res.json()) as { error?: string };
   if (!res.ok) throw new Error(body.error || 'ذخیره تغییرات انجام نشد.');
   setNotice('تغییرات گزارش ثبت شد.');
   await load();
  } catch (err) {
   setError(err instanceof Error ? err.message : 'خطا در ذخیره تغییرات.');
  } finally {
   setSaving(false);
  }
 }

 async function loadGitHubPreview() {
  if (!selected || ghBusy) return;
  setGhBusy(true);
  setError('');
  try {
   const res = await fetch(`/api/admin/feedback/${selected.id}/github-preview`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
   });
   const body = (await res.json()) as GitHubPreview & { error?: string };
   if (!res.ok) throw new Error(body.error || 'ساخت پیش‌نمایش انجام نشد.');
   setGhPreview(body);
   setGhApproved(false);
  } catch (err) {
   setError(err instanceof Error ? err.message : 'خطا در پیش‌نمایش GitHub.');
  } finally {
   setGhBusy(false);
  }
 }

 async function createGitHubIssueNow() {
  if (!selected || !ghApproved || ghBusy) return;
  setGhBusy(true);
  setError('');
  try {
   const res = await fetch(`/api/admin/feedback/${selected.id}/github-issue`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approved: true }),
   });
   const body = (await res.json()) as { githubIssueNumber?: number; githubIssueUrl?: string; error?: string };
   if (!res.ok) throw new Error(body.error || 'ایجاد Issue انجام نشد.');
   setNotice(`Issue شماره #${body.githubIssueNumber} در GitHub ثبت شد.`);
   setGhPreview(null);
   await load();
  } catch (err) {
   setError(err instanceof Error ? err.message : 'خطا در ایجاد Issue.');
  } finally {
   setGhBusy(false);
  }
 }

 return (
  <div className="admin-feedback-wrap" aria-label="داشبورد مدیریت گزارش‌ها">
   <section className="settings-card">
    <div className="section-heading">
     <h2><ShieldCheck size={18} /> داشبورد مدیریت گزارش‌ها</h2>
     <button type="button" className="outline-button compact-btn" disabled={loading} onClick={() => void load()}>
      <RefreshCw size={15} className={loading ? 'spin' : ''} /> به‌روزرسانی
     </button>
    </div>

    {stats && (
     <div className="admin-stats-grid">
      <div className="admin-stat-box"><span>کل گزارش‌ها</span><strong>{stats.total}</strong></div>
      <div className="admin-stat-box"><span>جدید</span><strong>{stats.byStatus.new}</strong></div>
      <div className="admin-stat-box"><span>در حال رفع</span><strong>{stats.byStatus.in_progress}</strong></div>
      <div className="admin-stat-box"><span>اولویت بالا/بحرانی باز</span><strong>{stats.highPriorityOpen}</strong></div>
     </div>
    )}

    <div className="admin-filters">
     <input
      type="search"
      aria-label="جستجوی گزارش‌ها"
      placeholder="جستجو بر اساس کد پیگیری یا عنوان…"
      value={search}
      onChange={e => setSearch(e.target.value)}
     />
     <select aria-label="فیلتر وضعیت" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
      <option value="">همهٔ وضعیت‌ها</option>
      {FEEDBACK_STATUSES.map(s => <option key={s} value={s}>{FEEDBACK_STATUS_LABELS[s]}</option>)}
     </select>
     <select aria-label="فیلتر دسته" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
      <option value="">همهٔ دسته‌ها</option>
      {FEEDBACK_CATEGORIES.map(c => <option key={c} value={c}>{FEEDBACK_CATEGORY_LABELS[c]}</option>)}
     </select>
     <select aria-label="فیلتر اولویت" value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)}>
      <option value="">همهٔ اولویت‌ها</option>
      {FEEDBACK_PRIORITIES.map(p => <option key={p} value={p}>{FEEDBACK_PRIORITY_LABELS[p]}</option>)}
     </select>
    </div>

    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="helper" role="status">{notice}</p>}
    {loading && <p className="helper"><LoaderCircle size={16} className="spin" /> در حال بارگذاری…</p>}

    {!loading && reports.length === 0 && <p className="helper">گزارشی با این فیلتر پیدا نشد.</p>}

    <div className="my-reports-list">
     {reports.map(item => (
      <button
       key={item.id}
       type="button"
       className={`report-row-card admin-report-btn ${selectedId === item.id ? 'selected' : ''}`}
       onClick={() => openReport(item)}
      >
       <div className="report-row-top">
        <strong className="feedback-ref-pill"><bdi dir="ltr">{item.reference}</bdi></strong>
        <span className={`feedback-status-pill status-${item.status}`}>{FEEDBACK_STATUS_LABELS[item.status]}</span>
        <span className="subtle-badge">{FEEDBACK_PRIORITY_LABELS[item.priority]}</span>
       </div>
       <h3>{item.title}</h3>
       <small className="muted-label">
        {FEEDBACK_CATEGORY_LABELS[item.category]} · {new Date(item.createdAt).toLocaleDateString('fa-IR')}
       </small>
      </button>
     ))}
    </div>
   </section>

   {selected && (
    <section className="settings-card admin-detail-card" aria-label="جزئیات گزارش انتخاب‌شده">
     <div className="section-heading">
      <h2><bdi dir="ltr">{selected.reference}</bdi> — {selected.title}</h2>
     </div>
     <p className="helper">{selected.description}</p>
     {selected.reproductionSteps && (
      <div className="report-admin-reply">
       <strong>مراحل بازتولید:</strong>
       <p>{selected.reproductionSteps}</p>
      </div>
     )}
     {selected.diagnostics && (
      <div className="feedback-diagnostics-preview">
       <strong>اطلاعات فنی مجاز:</strong>
       <pre dir="ltr">{JSON.stringify(selected.diagnostics, null, 2)}</pre>
      </div>
     )}
     {selected.attachmentId && (
      <div className="admin-screenshot-viewer">
       <strong>تصویر پیوست (خصوصی و بدون متادیتا):</strong>
       <img
        src={`/api/feedback/attachments/${selected.attachmentId}`}
        alt={`پیوست گزارش ${selected.reference}`}
       />
      </div>
     )}

     {selected.duplicateCandidates.length > 0 && (
      <div className="report-admin-reply">
       <strong>گزارش‌های مشابه پیشنهادی:</strong>
       <ul>
        {selected.duplicateCandidates.map(cand => (
         <li key={cand.id}>
          <bdi dir="ltr">{cand.reference}</bdi> — {cand.title} ({cand.score}٪)
         </li>
        ))}
       </ul>
      </div>
     )}

     <div className="form-row">
      <label>
       وضعیت
       <select value={editStatus} onChange={e => setEditStatus(e.target.value as FeedbackStatus)}>
        {FEEDBACK_STATUSES.map(s => <option key={s} value={s}>{FEEDBACK_STATUS_LABELS[s]}</option>)}
       </select>
      </label>
      <label>
       اولویت
       <select value={editPriority} onChange={e => setEditPriority(e.target.value as FeedbackPriority)}>
        {FEEDBACK_PRIORITIES.map(p => <option key={p} value={p}>{FEEDBACK_PRIORITY_LABELS[p]}</option>)}
       </select>
      </label>
     </div>

     <label>
      ارجاع به‌عنوان تکراری (اختیاری)
      <select value={editDuplicate} onChange={e => setEditDuplicate(e.target.value)}>
       <option value="">تکراری نیست</option>
       {reports.filter(r => r.id !== selected.id).map(r => (
        <option key={r.id} value={r.id}>{r.reference} — {r.title}</option>
       ))}
      </select>
     </label>

     <label>
      پاسخ قابل‌مشاهده برای کاربر
      <textarea rows={3} maxLength={2000} value={editResponse} onChange={e => setEditResponse(e.target.value)} />
     </label>

     <label>
      یادداشت داخلی مدیر (فقط برای مدیر)
      <textarea rows={2} maxLength={3000} value={editNotes} onChange={e => setEditNotes(e.target.value)} />
     </label>

     <button type="button" className="primary" disabled={saving} onClick={() => void saveChanges()}>
      {saving ? 'در حال ذخیره…' : 'ذخیره تغییرات گزارش'}
     </button>

     <div className="admin-github-box">
      <h3>ارسال امن به GitHub Issues</h3>
      {selected.githubIssueNumber ? (
       <p className="helper">
        Issue ثبت‌شده: <a href={selected.githubIssueUrl} target="_blank" rel="noreferrer">
         <bdi dir="ltr">#{selected.githubIssueNumber}</bdi> <ExternalLink size={14} />
        </a>
       </p>
      ) : (
       <>
        <button type="button" className="outline-button" disabled={ghBusy} onClick={() => void loadGitHubPreview()}>
         پیش‌نمایش Issue پاک‌سازی‌شده
        </button>
        {ghPreview && (
         <div className="feedback-diagnostics-preview">
          <strong>پیش‌نمایش Issue (بدون هویت کاربر و بدون پیوست خصوصی):</strong>
          <p><bdi dir="ltr">{ghPreview.draft.title}</bdi></p>
          <pre dir="ltr">{ghPreview.draft.body}</pre>
          {!githubConfigured ? (
           <p className="helper">توکن GitHub روی سرور تنظیم نشده است.</p>
          ) : (
           <>
            <label className="glass-motion-toggle">
             <input type="checkbox" checked={ghApproved} onChange={e => setGhApproved(e.target.checked)} />
             تأیید می‌کنم متن بالا بازبینی شده و فاقد دادهٔ خصوصی است.
            </label>
            <button
             type="button"
             className="primary"
             disabled={!ghApproved || ghBusy}
             onClick={() => void createGitHubIssueNow()}
            >
             {ghBusy ? 'در حال ارسال…' : 'تأیید نهایی و ساخت GitHub Issue'}
            </button>
           </>
          )}
         </div>
        )}
       </>
      )}
     </div>

     {selected.auditHistory.length > 0 && (
      <div className="admin-audit-list">
       <h3>تاریخچه تغییرات</h3>
       <ul>
        {selected.auditHistory.map(entry => (
         <li key={entry.id}>
          <bdi dir="ltr">{entry.action}</bdi> · {new Date(entry.createdAt).toLocaleString('fa-IR')}
         </li>
        ))}
       </ul>
      </div>
     )}
    </section>
   )}
  </div>
 );
}
