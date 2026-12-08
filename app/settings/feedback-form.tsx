'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, ImagePlus, LoaderCircle, ShieldCheck, X } from 'lucide-react';
import {
 FEEDBACK_CATEGORIES,
 FEEDBACK_CATEGORY_LABELS,
 MAX_ATTACHMENT_BYTES,
 type AllowedDiagnostics,
 type FeedbackCategory,
} from '../../lib/feedback-validation';

export type ContextualFeedbackSeed = {
 category?: FeedbackCategory;
 pageId?: string;
 errorCode?: string;
 titleHint?: string;
};

function generateClientIdempotencyKey(): string {
 const bytes = crypto.getRandomValues(new Uint8Array(16));
 return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function detectBrowserSummary(): { browser: string; os: string } {
 if (typeof navigator === 'undefined') return { browser: 'Unknown', os: 'Unknown' };
 const ua = navigator.userAgent || '';
 let browser = 'Other';
 if (ua.includes('Edg/')) browser = 'Edge';
 else if (ua.includes('Chrome/')) browser = 'Chrome';
 else if (ua.includes('Firefox/')) browser = 'Firefox';
 else if (ua.includes('Safari/')) browser = 'Safari';

 let os = 'Other';
 if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
 else if (/Android/i.test(ua)) os = 'Android';
 else if (/Windows/i.test(ua)) os = 'Windows';
 else if (/Mac OS X/i.test(ua)) os = 'macOS';
 else if (/Linux/i.test(ua)) os = 'Linux';
 return { browser, os };
}

function buildDiagnosticsPreview(theme: string, seed: ContextualFeedbackSeed | null): AllowedDiagnostics {
 const { browser, os } = detectBrowserSummary();
 const viewport =
  typeof window !== 'undefined' ? `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}` : '0x0';
 const preview: AllowedDiagnostics = {
  appVersion: 'multiuser-beta',
  browser,
  os,
  viewport,
  theme,
  pageId: seed?.pageId || 'settings',
 };
 if (seed?.errorCode) preview.errorCode = seed.errorCode;
 return preview;
}

export default function FeedbackForm({
 initialCategory,
 contextualSeed,
 currentTheme,
 onOpenMyReports,
}: {
 initialCategory: FeedbackCategory;
 contextualSeed: ContextualFeedbackSeed | null;
 currentTheme: string;
 onOpenMyReports: () => void;
}) {
 const [category, setCategory] = useState<FeedbackCategory|'support'>(contextualSeed?.category || initialCategory);
 const [title, setTitle] = useState(contextualSeed?.titleHint || '');
 const [description, setDescription] = useState('');
 const [reproductionSteps, setReproductionSteps] = useState('');
 const [file, setFile] = useState<File | null>(null);
 const [diagnosticsConsent, setDiagnosticsConsent] = useState(Boolean(contextualSeed?.errorCode));
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [submittedRef, setSubmittedRef] = useState('');
 const idempotencyRef = useRef<string>(generateClientIdempotencyKey());

 const diagnosticsPreview = useMemo(
  () => buildDiagnosticsPreview(currentTheme, contextualSeed),
  [currentTheme, contextualSeed]
 );

 function onFileChange(nextFile: File | null) {
  setError('');
  if (!nextFile) {
   setFile(null);
   return;
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(nextFile.type)) {
   setError('فقط تصاویر PNG، JPEG و WebP مجاز هستند.');
   return;
  }
  if (nextFile.size > MAX_ATTACHMENT_BYTES) {
   setError('حجم تصویر نباید بیشتر از ۵۱۲ کیبی‌بایت باشد.');
   return;
  }
  setFile(nextFile);
 }

 async function submit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (busy) return;
  setBusy(true);
  setError('');
  try {
   let response: Response;
   if (file) {
    const form = new FormData();
    form.set('category', category);
    form.set('title', title);
    form.set('description', description);
    form.set('reproductionSteps', reproductionSteps);
    form.set('idempotencyKey', idempotencyRef.current);
    form.set('diagnosticsConsent', diagnosticsConsent ? 'true' : 'false');
    if (diagnosticsConsent) form.set('diagnostics', JSON.stringify(diagnosticsPreview));
    form.set('screenshot', file);
    response = await fetch('/api/feedback', {
     method: 'POST',
     credentials: 'same-origin',
     cache: 'no-store',
     body: form,
    });
   } else {
    response = await fetch('/api/feedback', {
     method: 'POST',
     credentials: 'same-origin',
     cache: 'no-store',
     headers: { 'Content-Type': 'application/json' },
     body: JSON.stringify({
      category,
      title,
      description,
      reproductionSteps,
      idempotencyKey: idempotencyRef.current,
      diagnosticsConsent,
      diagnostics: diagnosticsConsent ? diagnosticsPreview : null,
     }),
    });
   }
   const result = (await response.json()) as { reference?: string; error?: string };
   if (!response.ok || !result.reference) {
    setError(result.error || 'ارسال گزارش انجام نشد. دوباره تلاش کن.');
    return;
   }
   setSubmittedRef(result.reference);
   idempotencyRef.current = generateClientIdempotencyKey();
  } catch {
   setError('ارتباط برقرار نشد. دوباره تلاش کن.');
  } finally {
   setBusy(false);
  }
 }

 if (submittedRef) {
  return (
   <section className="settings-card feedback-success" role="status">
    <div className="section-heading">
     <h2><CheckCircle2 size={20} /> گزارش با موفقیت ثبت شد</h2>
    </div>
    <p className="helper">
     کد پیگیری اختصاصی گزارش تو: <strong className="feedback-ref-pill"><bdi dir="ltr">{submittedRef}</bdi></strong>
    </p>
    <p className="helper">از بخش «گزارش‌های من» می‌توانی وضعیت بررسی و پاسخ مدیر را ببینی.</p>
    <div className="choice-row">
     <button type="button" className="primary" onClick={onOpenMyReports}>
      مشاهده گزارش‌های من
     </button>
     <button
      type="button"
      className="outline-button"
      onClick={() => {
       setSubmittedRef('');
       setTitle('');
       setDescription('');
       setReproductionSteps('');
       setFile(null);
      }}
     >
      ثبت گزارش جدید
     </button>
    </div>
   </section>
  );
 }

 return (
  <form className="settings-card feedback-form" onSubmit={submit} aria-label="فرم ارسال بازخورد و گزارش مشکل">
   <h2>{category === 'feature' ? 'پیشنهاد قابلیت جدید' : category === 'support' ? 'درخواست پشتیبانی' : 'گزارش مشکل'}</h2>
   <p className="helper">
    اطلاعات حساس مانند رمز عبور، کوکی، رویدادهای خصوصی یا اطلاعات پارتنر هرگز جمع‌آوری نمی‌شوند.
   </p>

   <label>
    دسته‌بندی
    <select value={category} disabled={busy} onChange={e => setCategory(e.target.value as FeedbackCategory|'support')}>
     {FEEDBACK_CATEGORIES.map(item => (
      <option key={item} value={item}>{FEEDBACK_CATEGORY_LABELS[item]}</option>
     ))}
     <option value="support">درخواست پشتیبانی</option>
    </select>
   </label>

   <label>
    عنوان
    <input
     required
     minLength={3}
     maxLength={140}
     disabled={busy}
     value={title}
     onChange={e => setTitle(e.target.value)}
     placeholder={category === 'feature' ? 'خلاصهٔ قابلیت پیشنهادی…' : 'خلاصهٔ مشکل مشاهده‌شده…'}
    />
   </label>

   <label>
    توضیحات
    <textarea
     required
     minLength={10}
     maxLength={4000}
     rows={4}
     disabled={busy}
     value={description}
     onChange={e => setDescription(e.target.value)}
     placeholder="چه اتفاقی افتاد و چه انتظاری داشتی؟"
    />
   </label>

   <label>
    مراحل بازتولید (اختیاری)
    <textarea
     maxLength={2000}
     rows={3}
     disabled={busy}
     value={reproductionSteps}
     onChange={e => setReproductionSteps(e.target.value)}
     placeholder="۱. وارد صفحه… شدم ۲. روی دکمه… زدم"
    />
   </label>

   <div className="feedback-upload-box">
    <label className="feedback-upload-label">
     <ImagePlus size={17} />
     <span>تصویر صفحه (اختیاری — PNG / JPEG / WebP تا ۵۱۲ کیبی‌بایت)</span>
     <input
      type="file"
      accept="image/png,image/jpeg,image/webp"
      disabled={busy}
      onChange={e => onFileChange(e.target.files?.[0] || null)}
     />
    </label>
    {file && (
     <div className="setting-row">
      <bdi dir="ltr">{file.name}</bdi>
      <button type="button" className="icon-button" aria-label="حذف تصویر" onClick={() => setFile(null)}>
       <X size={16} />
      </button>
     </div>
    )}
    <small className="helper">متادیتای تصویر (EXIF) پیش از ذخیره روی سرور حذف می‌شود.</small>
   </div>

   <div className="feedback-diagnostics-box">
    <label className="glass-motion-toggle">
     <input
      type="checkbox"
      checked={diagnosticsConsent}
      disabled={busy}
      onChange={e => setDiagnosticsConsent(e.target.checked)}
     />
     <span>ارسال اطلاعات فنی غیرشخصی برای بررسی سریع‌تر (اختیاری)</span>
    </label>
    {diagnosticsConsent && (
     <div className="feedback-diagnostics-preview" aria-label="پیش‌نمایش اطلاعات فنی">
      <div className="setting-row">
       <strong><ShieldCheck size={14} /> پیش‌نمایش دقیق داده‌های فنی ارسالی</strong>
      </div>
      <pre dir="ltr">{JSON.stringify(diagnosticsPreview, null, 2)}</pre>
     </div>
    )}
   </div>

   {error && <p className="form-error" role="alert">{error}</p>}

   <button type="submit" className="primary" disabled={busy || title.trim().length < 3 || description.trim().length < 10}>
    {busy ? <LoaderCircle size={17} className="spin" /> : null}
    {busy ? 'در حال ارسال…' : 'تأیید و ارسال گزارش'}
   </button>
  </form>
 );
}
