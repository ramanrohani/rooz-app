'use client';

import { useEffect, useState } from 'react';
import { FileText, LoaderCircle, RefreshCw } from 'lucide-react';
import {
 FEEDBACK_CATEGORY_LABELS,
 FEEDBACK_STATUS_LABELS,
 type FeedbackCategory,
 type FeedbackStatus,
} from '../../lib/feedback-validation';

type MyReportItem = {
 id: string;
 reference: string;
 category: FeedbackCategory;
 title: string;
 status: FeedbackStatus;
 adminResponse: string;
 createdAt: number;
 updatedAt: number;
 hasAttachment: boolean;
};

export default function MyReportsView({ onNewReport }: { onNewReport: () => void }) {
 const [reports, setReports] = useState<MyReportItem[] | null>(null);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [reloadTick, setReloadTick] = useState(0);

 useEffect(() => {
  let cancelled = false;
  fetch('/api/feedback/mine', { cache: 'no-store' })
   .then(async res => {
    const body = (await res.json()) as { reports?: MyReportItem[]; error?: string };
    if (!res.ok) throw new Error(body.error || 'دریافت گزارش‌ها انجام نشد.');
    return Array.isArray(body.reports) ? body.reports : [];
   })
   .then(items => {
    if (cancelled) return;
    setReports(items);
    setError('');
    setLoading(false);
   })
   .catch(err => {
    if (cancelled) return;
    setError(err instanceof Error ? err.message : 'ارتباط برقرار نشد.');
    setLoading(false);
   });
  return () => {
   cancelled = true;
  };
 }, [reloadTick]);

 function load() {
  setLoading(true);
  setError('');
  setReloadTick(t => t + 1);
 }

 return (
  <section className="settings-card my-reports-card" aria-label="گزارش‌های من">
   <div className="section-heading">
    <h2><FileText size={18} /> گزارش‌های من</h2>
    <button type="button" className="outline-button compact-btn" disabled={loading} onClick={() => void load()}>
     <RefreshCw size={15} className={loading ? 'spin' : ''} /> به‌روزرسانی
    </button>
   </div>

   {loading && (
    <p className="helper">
     <LoaderCircle size={16} className="spin" /> در حال دریافت گزارش‌ها…
    </p>
   )}

   {error && <p className="form-error" role="alert">{error}</p>}

   {!loading && !error && reports && reports.length === 0 && (
    <div className="settings-empty">
     <p className="helper">هنوز گزارشی ثبت نکرده‌ای.</p>
     <button type="button" className="primary" onClick={onNewReport}>
      ثبت اولین گزارش
     </button>
    </div>
   )}

   {!loading && !error && reports && reports.length > 0 && (
    <div className="my-reports-list">
     {reports.map(item => (
      <article key={item.id} className="report-row-card">
       <div className="report-row-top">
        <strong className="feedback-ref-pill"><bdi dir="ltr">{item.reference}</bdi></strong>
        <span className={`feedback-status-pill status-${item.status}`}>
         {FEEDBACK_STATUS_LABELS[item.status]}
        </span>
       </div>
       <h3>{item.title}</h3>
       <div className="report-row-meta">
        <span>{FEEDBACK_CATEGORY_LABELS[item.category]}</span>
        <small>{new Date(item.createdAt).toLocaleDateString('fa-IR')}</small>
       </div>
       {item.adminResponse && (
        <div className="report-admin-reply">
         <strong>پاسخ تیم روزاما:</strong>
         <p>{item.adminResponse}</p>
        </div>
       )}
      </article>
     ))}
    </div>
   )}
  </section>
 );
}
