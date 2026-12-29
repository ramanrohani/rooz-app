'use client';
import {cycleSharingDescription} from '../cycle-sharing-copy';

import {captureDevice,connect,forgetDevice,type DeviceLease} from '../../lib/offline-store';
import {fetchWithTimeout} from '../../lib/browser-fetch';
import { useState, type FormEvent } from 'react';
import {
 AlertCircle,
 CalendarDays,
 Check,
 ChevronLeft,
 ChevronRight,
 Clock3,
 Cloud,
 Download,
 FileText,
 HeartHandshake,
 Info,
 KeyRound,
 Lightbulb,
 LoaderCircle,
 LogOut,
 MessageSquareWarning,
 Palette,
 RefreshCw,
 Search,
 Send,
 ShieldCheck,
 Smartphone,
 Sparkles,
 UserRound,
 X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppearancePreference } from '../../lib/appearance';
import { DEFAULT_APPEARANCE } from '../../lib/appearance';
import type { Member } from '../../lib/calendar';
import type { FeedbackCategory } from '../../lib/feedback-validation';
import CoupleSettings from '../couple-settings';
import AccountDataSettings from '../account-data-settings';
import GoogleCalendarSettings, { type GcalStatus } from '../google-calendar-settings';
import TelegramSettings from '../telegram-settings';
import { InstallApp, NotificationSettings } from '../feature-panels';
import FeedbackForm, { type ContextualFeedbackSeed } from './feedback-form';
import MyReportsView from './my-reports';

import type { OperationsAnalytics } from '../../hooks/use-operations-analytics';

export type SettingsSubpage =
 | null
 | 'appearance'
 | 'calendar'
 | 'notifications'
 | 'partner'
 | 'cycle'
 | 'google-calendar'
 | 'telegram'
 | 'account'
 | 'privacy'
 | 'sessions'
 | 'account-data'
 | 'report-bug'
 | 'feature-request'
 | 'my-reports'
 | 'about'
 | 'admin';

type CategoryItem = {
 id: Exclude<SettingsSubpage, null>;
 title: string;
 subtitle: string;
 keywords: string;
 icon: LucideIcon;
 badge?: string;
 visible: boolean;
};

type CategoryGroup = {
 id: string;
 title: string;
 items: CategoryItem[];
};

export type SettingsHubProps = {
 account: string;
 deviceLease?: DeviceLease;
 activeSubpage: SettingsSubpage;
 onSelectSubpage: (next: SettingsSubpage) => void;
 contextualFeedback: ContextualFeedbackSeed | null;
 onClearContextualFeedback: () => void;
 userEmail: string;
 accountDeletionEnabled: boolean;
 analytics: OperationsAnalytics;
 me?: Member;
 partner?: Member;
 hasPartner: boolean;
 offline?: boolean;
 ready: boolean;
 members: Member[];
 theme: string;
 glassEnabled: boolean;
 glassIntensity: number;
 glassBlur: number;
 reflectionIntensity: number;
 motionEffects: boolean;
 motionIntensity: number;
 cal: string;
 appearanceSaving: boolean;
 applyAppearance: (raw: Partial<AppearancePreference>) => void;
 selectTheme: (next: string) => void;
 chooseCal: (next: string) => void;
 saveAppearance: () => Promise<void>;
 resetAppearance: () => Promise<void>;
 featureOn: (id: string) => boolean;
 featureSaving: boolean;
 setFeature: (id: string, enabled: boolean) => Promise<void>;
 cycleEligible: boolean;
 cycleGender?: string;
 cycle: { gender?: string; sharing?: boolean } | null;
 cycleSharingSaving: boolean;
 setCycleOptIn: (enabled: boolean) => Promise<void>;
 updateCycleSharing: (enabled: boolean) => Promise<void>;
 onOpenCycle: () => void;
 onCycleGenderChange: (gender: string) => Promise<void>;
 onCycleErased: () => Promise<void>;
 profileName: string;
 onProfileNameChange: (name: string) => void;
 profileSaving: boolean;
 onSaveProfile: (event: FormEvent<HTMLFormElement>) => void;
 lastSync: string;
 onRefresh: () => Promise<void>;
 onExportCalendar: () => void;
 legacyCount: number;
 importingLegacy: boolean;
 onImportLegacy: () => void;
 onGcalStatusLoaded: (status: GcalStatus) => void;
 act: (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
 toast: (message: string) => void;
 fa: (value: number | string) => string;
};

const THEME_OPTIONS: readonly [string, string][] = [
 ['green', 'سبز'],
 ['navy', 'سرمه‌ای'],
 ['violet', 'بنفش'],
 ['rose', 'رز'],
 ['ocean', 'اقیانوسی'],
 ['teal', 'فیروزه‌ای'],
 ['amber', 'کهربایی'],
 ['wine', 'زرشکی'],
 ['slate', 'دودی'],
 ['indigo', 'نیلی'],
 ['black', 'مشکی'],
 ['light', 'روشن'],
];

const FEATURE_OPTIONS: readonly [string, string][] = [
 ['tasks', 'کارها'],
 ['goals', 'اهداف هوشمند'],
 ['reminders', 'یادآوری‌ها'],
 ['couple', 'فضای دونفره'],
 ['free-time', 'وقت آزاد مشترک'],
];

function SessionsSubpage({ toast, fa }: { toast: (m: string) => void; fa: (n: number | string) => string }) {
 const [sessions, setSessions] = useState<{ id: number; current: boolean; expiresAt: number }[] | null>(null);
 const [loading, setLoading] = useState(false);
 const [busy, setBusy] = useState(false);
 const [loaded, setLoaded] = useState(false);

 async function loadSessions() {
  setLoading(true);
  try {
   const res = await fetch('/api/auth/sessions', { cache: 'no-store' });
   if (!res.ok) throw new Error();
   const body = (await res.json()) as { sessions?: { id: number; current: boolean; expiresAt: number }[] };
   setSessions(Array.isArray(body.sessions) ? body.sessions : []);
   setLoaded(true);
  } catch {
   toast('دریافت نشست‌های فعال انجام نشد.');
  } finally {
   setLoading(false);
  }
 }

 async function revokeOthers() {
  setBusy(true);
  try {
   const res = await fetch('/api/auth/sessions', { method: 'POST', cache: 'no-store' });
   if (!res.ok) throw new Error();
   const body = (await res.json()) as { revoked?: number };
   toast(body.revoked ? `${fa(body.revoked)} نشست دیگر خارج شد.` : 'نشست فعال دیگری وجود نداشت.');
   await loadSessions();
  } catch {
   toast('بستن سایر نشست‌ها انجام نشد.');
  } finally {
   setBusy(false);
  }
 }

 return (
  <section className="settings-card">
   <div className="section-heading">
    <h2><Smartphone size={18} /> دستگاه‌ها و نشست‌ها</h2>
    <button type="button" className="outline-button compact-btn" disabled={loading} onClick={() => void loadSessions()}>
     <RefreshCw size={15} className={loading ? 'spin' : ''} /> {loaded ? 'به‌روزرسانی' : 'مشاهده نشست‌ها'}
    </button>
   </div>
   <p className="helper">
    کوکی نشست روزاما با امنیت <bdi dir="ltr">HttpOnly / Secure / SameSite=Lax</bdi> نگهداری می‌شود. می‌توانی همهٔ دستگاه‌های دیگر را هم‌زمان خارج کنی.
   </p>
   {sessions && (
    <div className="settings-session-list">
     {sessions.map(item => (
      <div key={item.id} className="setting-row">
       <span>{item.current ? 'همین دستگاه (نشست فعلی)' : `دستگاه فعال ${fa(item.id)}`}</span>
       <small className="muted-label">
        اعتبار تا <bdi dir="ltr">{new Date(item.expiresAt).toLocaleDateString('fa-IR')}</bdi>
       </small>
      </div>
     ))}
    </div>
   )}
   <button type="button" className="outline-button" disabled={busy} onClick={() => void revokeOthers()}>
    {busy ? 'در حال خروج سایر دستگاه‌ها…' : 'خروج از همهٔ دستگاه‌های دیگر'}
   </button>
  </section>
 );
}

function CycleEraseInline({ account, onDeleted }: { account: string; onDeleted: () => Promise<void> }) {
 const [busy, setBusy] = useState(false);
 const [armed, setArmed] = useState(false);
 const [message, setMessage] = useState('');

 async function erase() {
  setBusy(true);
  setMessage('');
  try {
   const res = await fetch('/api/cycle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rooz-Account': account },
    body: JSON.stringify({ action: 'erase', confirm: true }),
   });
   if (!res.ok) throw new Error();
   setArmed(false);
   setMessage('داده‌های چرخه پاک شد.');
   await onDeleted();
  } catch {
   setMessage('پاک‌سازی داده‌های چرخه انجام نشد.');
  } finally {
   setBusy(false);
  }
 }

 return (
  <section className="settings-card cycle-erase-settings">
   <h2>پاک‌سازی داده‌های چرخه</h2>
   <p className="helper">تاریخچهٔ چرخه، علائم و تنظیمات ردیاب چرخه را جداگانه پاک کن.</p>
   <div className="choice-row">
    {!armed ? (
     <button type="button" className="danger-button" onClick={() => setArmed(true)}>
      پاک‌سازی همهٔ داده‌های چرخه
     </button>
    ) : (
     <>
      <button type="button" className="danger-button" disabled={busy} onClick={() => void erase()}>
       {busy ? 'در حال پاک‌سازی…' : 'تأیید پاک‌سازی دائمی'}
      </button>
      <button type="button" className="outline-button" disabled={busy} onClick={() => setArmed(false)}>
       انصراف
      </button>
     </>
    )}
   </div>
   {message && <p className="helper" role="status">{message}</p>}
  </section>
 );
}

function searchText(text: string) {
 return text.normalize('NFKC').toLowerCase()
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[\u064B-\u065F\u200C\s]/g, '');
}

export default function SettingsHub(props: SettingsHubProps) {
 const [query, setQuery] = useState('');
 const [loggingOut, setLoggingOut] = useState(false);
 const remindersEnabled = props.featureOn('reminders');
 const showCycleCategory = props.cycleEligible || props.cycleGender === 'female' || props.cycle?.gender === 'female';

 const groups: CategoryGroup[] = [
  {
   id: 'personalization',
   title: 'شخصی‌سازی',
   items: [
    {
     id: 'appearance',
     title: 'ظاهر و تم',
     subtitle: props.glassEnabled ? 'تم رنگی و حالت شیشه‌ای فعال' : 'رنگ تم و تنظیمات حالت شیشه‌ای',
     keywords: 'ظاهر تم رنگ شیشه ای liquid glass motion theme',
     icon: Palette,
     visible: true,
    },
    {
     id: 'calendar',
     title: 'تنظیمات تقویم',
     subtitle: props.cal === 'persian' ? 'تقویم شمسی، همگام‌سازی و امکانات' : 'تقویم میلادی، همگام‌سازی و امکانات',
     keywords: 'تقویم شمسی میلادی همگام سازی خروجی ics امکانات calendar sync',
     icon: CalendarDays,
     visible: true,
    },
    {
     id: 'notifications',
     title: 'اعلان‌ها و یادآوری‌ها',
     subtitle: 'مرکز اعلان‌ها و تنظیمات یادآوری',
     keywords: 'اعلان یادآوری نوتیفیکیشن notifications reminders',
     icon: Sparkles,
     visible: true,
    },
   ],
  },
  {
   id: 'connections',
   title: 'روابط و امکانات',
   items: [
    {
     id: 'partner',
     title: 'مدیریت پارتنر',
     subtitle: props.offline ? 'در حالت آفلاین در دسترس نیست' : props.hasPartner ? `متصل به ${props.partner?.name || 'پارتنر'}` : 'دعوت یا پذیرش فضای دونفره',
     keywords: 'پارتنر همسر همراه دونفره دعوت قطع ارتباط couple partner invite',
     icon: HeartHandshake,
     badge: props.hasPartner ? 'متصل' : undefined,
     visible: true,
    },
    {
     id: 'cycle',
     title: showCycleCategory ? 'تنظیمات چرخه' : 'فعال‌سازی ردیاب چرخه',
     subtitle: showCycleCategory ? 'رضایت پردازش و اشتراک‌گذاری خصوصی' : 'مسیر تنظیم پروفایل و فعال‌سازی اختیاری',
     keywords: 'فعال‌سازی فعال سازی چرخه قاعدگی پریود اشتراک پارتنر cycle period',
     icon: Clock3,
     visible: true,
    },
    {
     id: 'google-calendar',
     title: 'گوگل کلندر',
     subtitle: 'اتصال، همگام‌سازی و انتخاب تقویم‌های Google',
     keywords: 'گوگل کلندر تقویم گوگل google calendar sync',
     icon: Cloud,
     visible: true,
    },
    {
     id: 'telegram',
     title: 'ربات تلگرام',
     subtitle: 'اتصال ربات و یادآوری‌های تلگرام',
     keywords: 'تلگرام ربات یادآوری telegram bot',
     icon: Send,
     visible: remindersEnabled,
    },
   ],
  },
  {
   id: 'account-security',
   title: 'حساب و امنیت',
   items: [
    {
     id: 'account',
     title: 'اطلاعات حساب کاربری',
     subtitle: props.me?.name || 'نام نمایشی و اطلاعات پایه',
     keywords: 'حساب کاربری پروفایل نام نمایشی ایمیل جنسیت profile account',
     icon: UserRound,
     visible: true,
    },
    {
     id: 'privacy',
     title: 'حریم خصوصی و امنیت',
     subtitle: 'سیاست حریم خصوصی و پاک‌سازی داده‌های چرخه',
     keywords: 'حریم خصوصی امنیت قوانین حذف پاک‌سازی تاریخچه داده‌های چرخه privacy security delete',
     icon: ShieldCheck,
     visible: true,
    },
    {
     id: 'sessions',
     title: 'دستگاه‌ها و نشست‌ها',
     subtitle: 'مدیریت نشست‌های فعال و خروج سایر دستگاه‌ها',
     keywords: 'دستگاه نشست سشن خروج sessions devices',
     icon: Smartphone,
     visible: true,
    },
    {
     id: 'account-data',
     title: 'مدیریت داده‌های حساب',
     subtitle: 'خروجی JSON اطلاعات و مدیریت حذف حساب',
     keywords: 'داده خروجی json حذف حساب export delete',
     icon: KeyRound,
     visible: true,
    },
   ],
  },
  {
   id: 'support-feedback',
   title: 'پشتیبانی و بازخورد',
   items: [
    {
     id: 'report-bug',
     title: 'گزارش مشکل',
     subtitle: 'ثبت خطای عملکردی، ظاهری یا سرعت همراه با کد پیگیری',
     keywords: 'گزارش مشکل باگ خطا bug issue report',
     icon: MessageSquareWarning,
     visible: true,
    },
    {
     id: 'feature-request',
     title: 'پیشنهاد قابلیت جدید',
     subtitle: 'ارسال ایده یا درخواست ویژگی تازه برای روزاما',
     keywords: 'پیشنهاد قابلیت ویژگی ایده feature request',
     icon: Lightbulb,
     visible: true,
    },
    {
     id: 'my-reports',
     title: 'گزارش‌های من',
     subtitle: 'پیگیری وضعیت گزارش‌ها و پاسخ مدیر',
     keywords: 'گزارش های من پیگیری وضعیت پاسخ tracking reports',
     icon: FileText,
     visible: true,
    },
    {
     id: 'about',
     title: 'درباره روزاما',
     subtitle: 'نسخهٔ برنامه، نصب اپ و راهنماها',
     keywords: 'درباره روزاما نسخه نصب about version install',
     icon: Info,
     visible: true,
    },
   ],
  },
 ];

 const terms = query.trim().split(/\s+/).map(searchText).filter(Boolean);
 const visibleGroups = groups
  .map(group => ({
   ...group,
   items: group.items.filter(item => {
    if (!item.visible) return false;
    if (!terms.length) return true;
    const target = searchText(`${group.title} ${item.title} ${item.subtitle} ${item.keywords}`);
    return terms.every(term => target.includes(term));
   }),
  }))
  .filter(group => group.items.length > 0);

 const currentItem = groups.flatMap(g => g.items).find(item => item.id === props.activeSubpage) || null;

 async function handleLogout() {
  if (loggingOut) return;
  setLoggingOut(true);
  try {
   const lease=props.deviceLease??await captureDevice();
   if(!props.account||(lease.readable&&!await lease.current()))throw new Error();
   const connection=lease.readable?await connect().catch(()=>undefined):undefined;
   if(connection&&connection.account!==props.account)throw new Error();
   const state=await connection?.transaction().catch(()=>undefined);
   if(state?.queue.length&&!confirm(document.documentElement.lang==='en'?'Unsent changes will stay locked on this device. Sign back into this account to sync. Sign out?':'تغییرات ارسال‌نشده روی این دستگاه قفل می‌شوند. برای همگام‌سازی دوباره وارد همین حساب شو. خارج می‌شوی؟')){
    setLoggingOut(false);return;
   }
   if(!connection&&!props.deviceLease){
    // An online-only view needs a fresh authenticated account check. It
    // must not log out B when the visible settings still belong to A.
    await fetchWithTimeout('/api/calendar',{credentials:'include',cache:'no-store'},undefined,async scope=>{
     if(!scope.ok||(await scope.json() as {me?:string}).me!==props.account)throw new Error();
    });
   }
   if(lease.readable&&!await lease.current())throw new Error();
   const response = await fetch('/api/auth/logout', { method: 'POST' });
   if (!response.ok) throw new Error();
   await forgetDevice(lease);
   window.location.replace('/login');
  } catch {
   props.toast('ارتباط برقرار نشد.');
   setLoggingOut(false);
  }
 }

 function openFeedback(category: FeedbackCategory) {
  props.onClearContextualFeedback();
  props.onSelectSubpage(category === 'feature' ? 'feature-request' : 'report-bug');
 }

 if (props.activeSubpage) {
  return (
   <div className="settings-subpage" data-subpage={props.activeSubpage}>
    <div className="settings-subpage-header">
     <button
      type="button"
      className="outline-button settings-back-btn"
      onClick={() => {
       props.onClearContextualFeedback();
       props.onSelectSubpage(null);
      }}
     >
      <ChevronRight size={18} />
      <span>بازگشت به تنظیمات</span>
     </button>
     {currentItem && <h2 className="settings-subpage-title">{currentItem.title}</h2>}
    </div>

    <div className="settings-subpage-body">
     {props.activeSubpage === 'appearance' && (
      <section className="settings-card appearance-card">
       <h2>رنگ تم و ظاهر</h2>
       <div className="theme-swatches">
        {THEME_OPTIONS.map(([id, label]) => (
         <button
          type="button"
          className="theme-choice"
          data-theme={id}
          aria-pressed={props.theme === id}
          key={id}
          onClick={() => props.selectTheme(id)}
         >
          {label}
         </button>
        ))}
       </div>
       <label className="glass-motion-toggle">
        <input
         type="checkbox"
         role="switch"
         aria-label="حالت شیشه‌ای"
         checked={props.glassEnabled}
         onChange={e =>
          props.applyAppearance({
           theme: props.theme,
           glassEnabled: e.target.checked,
           glassIntensity: props.glassIntensity,
           glassBlur: props.glassBlur,
           reflectionIntensity: props.reflectionIntensity,
           motionEffects: props.motionEffects,
           motionIntensity: props.motionIntensity,
          })
         }
        />
        حالت شیشه‌ای
       </label>
       {props.glassEnabled && (
        <div className="glass-appearance">
         <div className="glass-preview" aria-hidden="true">
          <span>روزاما</span>
          <span>۱۲ آذر ۱۴۰۵</span>
          <span>زمان من</span>
         </div>
         <label htmlFor="glass-intensity">شدت جلوه شیشه‌ای: {props.fa(props.glassIntensity)}٪</label>
         <input
          id="glass-intensity"
          type="range"
          min="0"
          max="100"
          step="5"
          value={props.glassIntensity}
          aria-label="شدت جلوه شیشه‌ای"
          onChange={e =>
           props.applyAppearance({
            theme: props.theme,
            glassEnabled: props.glassEnabled,
            glassIntensity: Number(e.target.value),
            glassBlur: props.glassBlur,
            reflectionIntensity: props.reflectionIntensity,
            motionEffects: props.motionEffects,
            motionIntensity: props.motionIntensity,
           })
          }
         />
         <label htmlFor="glass-blur">محوشدگی پس‌زمینه: {props.fa(props.glassBlur)}٪</label>
         <input
          id="glass-blur"
          type="range"
          min="0"
          max="100"
          step="5"
          value={props.glassBlur}
          aria-label="محوشدگی پس‌زمینه"
          onChange={e =>
           props.applyAppearance({
            theme: props.theme,
            glassEnabled: props.glassEnabled,
            glassIntensity: props.glassIntensity,
            glassBlur: Number(e.target.value),
            reflectionIntensity: props.reflectionIntensity,
            motionEffects: props.motionEffects,
            motionIntensity: props.motionIntensity,
           })
          }
         />
         <label htmlFor="glass-reflection">شدت انعکاس نور: {props.fa(props.reflectionIntensity)}٪</label>
         <input
          id="glass-reflection"
          type="range"
          min="0"
          max="100"
          step="5"
          value={props.reflectionIntensity}
          aria-label="شدت انعکاس نور"
          onChange={e =>
           props.applyAppearance({
            theme: props.theme,
            glassEnabled: props.glassEnabled,
            glassIntensity: props.glassIntensity,
            glassBlur: props.glassBlur,
            reflectionIntensity: Number(e.target.value),
            motionEffects: props.motionEffects,
            motionIntensity: props.motionIntensity,
           })
          }
         />
         <label className="glass-motion-toggle">
          <input
           type="checkbox"
           role="switch"
           aria-label="حرکت خودکار نور"
           checked={props.motionEffects}
           onChange={e =>
            props.applyAppearance({
             theme: props.theme,
             glassEnabled: props.glassEnabled,
             glassIntensity: props.glassIntensity,
             glassBlur: props.glassBlur,
             reflectionIntensity: props.reflectionIntensity,
             motionEffects: e.target.checked,
             motionIntensity: props.motionIntensity,
            })
           }
          />
          حرکت خودکار نور
         </label>
         <label htmlFor="glass-motion-intensity">سرعت حرکت نور: {props.fa(props.motionIntensity)}٪</label>
         <input
          id="glass-motion-intensity"
          type="range"
          min="0"
          max="100"
          step="5"
          value={props.motionIntensity}
          disabled={!props.motionEffects}
          aria-label="سرعت حرکت نور"
          onChange={e =>
           props.applyAppearance({
            theme: props.theme,
            glassEnabled: props.glassEnabled,
            glassIntensity: props.glassIntensity,
            glassBlur: props.glassBlur,
            reflectionIntensity: props.reflectionIntensity,
            motionEffects: props.motionEffects,
            motionIntensity: Number(e.target.value),
           })
          }
         />
         <p className="helper">در دستگاه‌های قدیمی جلوهٔ سبک‌تر نمایش داده می‌شود.</p>
        </div>
       )}
       <div className="choice-row">
        <button
         type="button"
         className="outline-button"
         disabled={props.appearanceSaving}
         onClick={() => void props.resetAppearance()}
        >
         بازنشانی تنظیمات ظاهر
        </button>
        <button
         type="button"
         className="primary"
         disabled={props.appearanceSaving}
         onClick={() => void props.saveAppearance()}
        >
         ذخیره ظاهر در حساب
        </button>
       </div>
      </section>
     )}

     {props.activeSubpage === 'calendar' && (
      <>
       <section className="settings-card">
        <div className="section-heading">
         <h2><CalendarDays size={18} /> نمایش و همگام‌سازی</h2>
        </div>
        <label>
         تقویم اصلی
         <select value={props.cal} onChange={e => props.chooseCal(e.target.value)}>
          <option value="persian">شمسی + تاریخ میلادی</option>
          <option value="gregory">میلادی + تاریخ شمسی</option>
         </select>
        </label>
        <div className="setting-row">
         <span><Clock3 size={16} /> منطقهٔ زمانی</span>
         <bdi dir="ltr">Asia/Tehran</bdi>
        </div>
        <div className="setting-row">
         <span><Cloud size={16} /> آخرین همگام‌سازی</span>
         <span>{props.lastSync || 'هنوز انجام نشده'}</span>
        </div>
        <p className="helper">برنامه‌ها در سرور ذخیره می‌شوند و هنگام باز بودن اپ، هر ۶۰ ثانیه به‌روزرسانی می‌شوند.</p>
        <div className="choice-row">
         <button type="button" className="outline-button" onClick={() => void props.onRefresh()}>
          <RefreshCw size={16} /> همگام‌سازی الآن
         </button>
         <button type="button" className="outline-button" disabled={!props.ready} onClick={props.onExportCalendar}>
          <Download size={16} /> دریافت فایل تقویم
         </button>
        </div>
       </section>

       <section className="settings-card">
        <h2>راهنمای شخصی‌سازی و بخش‌ها</h2>
        <p className="helper">هر زمان خواستی می‌توانی امکانات فعال روزاما را تغییر دهی.</p>
        <a className="outline-button" href="/onboarding?revisit=1">دیدن راهنمای شخصی‌سازی</a>
        <div className="feature-settings">
         {FEATURE_OPTIONS.map(([id, label]) => (
          <label key={id}>
           <input
            type="checkbox"
            checked={props.featureOn(id)}
            disabled={props.featureSaving}
            onChange={e => void props.setFeature(id, e.target.checked)}
           />
           {label}
          </label>
         ))}
        </div>
       </section>

       {props.legacyCount > 0 && (
        <section className="settings-card">
         <h2>برنامه‌های نسخهٔ قبلی</h2>
         <p className="helper">
          {props.fa(props.legacyCount)} رویداد در این مرورگر پیدا شد. با انتقال، جزئیات آن‌ها همگام می‌شود.
         </p>
         <button
          type="button"
          className="outline-button"
          disabled={props.importingLegacy || !props.ready}
          onClick={props.onImportLegacy}
         >
          {props.importingLegacy ? <LoaderCircle size={17} className="spin" /> : <Cloud size={17} />}
          انتقال به تقویم مشترک
         </button>
        </section>
       )}
      </>
     )}

     {props.activeSubpage === 'notifications' && (
      <>
       <button type="button" className="outline-button" onClick={() => window.dispatchEvent(new Event('rooz-open-notifications'))}>مرکز اعلان‌ها</button>
       {remindersEnabled && <NotificationSettings toast={props.toast} />}
      </>
     )}

     {props.activeSubpage === 'partner' && (
      props.offline ? <p role="status">برای دیدن یا مدیریت اتصال پارتنر به اینترنت وصل شو.</p> : <>
       <CoupleSettings
        partner={props.hasPartner ? props.partner : undefined}
        ready={props.ready}
        act={props.act}
        toast={props.toast}
       />
       {props.hasPartner && (
        <section className="settings-card">
         <div className="section-heading">
          <h2><ShieldCheck size={18} /> حریم خصوصی دونفره</h2>
         </div>
         <p className="helper">
          فقط دو حساب می‌توانند عضو باشند. هر نفر برنامه‌های خودش را ویرایش می‌کند. برای هر رویداد می‌توانی «جزئیات کامل» یا «فقط مشغول بودن» را انتخاب کنی.
         </p>
         <div className="setting-row">
          <span>نفر اول</span>
          <span>{props.members.find(m => m.slot === 1)?.name || 'در انتظار ورود'}</span>
         </div>
         <div className="setting-row">
          <span>نفر دوم</span>
          <span>{props.members.find(m => m.slot === 2)?.name || 'در انتظار پیوستن'}</span>
         </div>
        </section>
       )}
      </>
     )}

     {props.activeSubpage === 'cycle' && (
      <>
       {!showCycleCategory && <section className="settings-card">
        <h2>فعال‌سازی ردیاب چرخه</h2>
        <p className="helper">ردیاب چرخه اختیاری است. برای فعال‌سازی، اول تنظیم «جنسیت در پروفایل» را در اطلاعات حساب ببین. بعد به این صفحه برگرد تا دربارهٔ پردازش داده‌های چرخه تصمیم بگیری.</p>
        <button type="button" className="outline-button" onClick={()=>props.onSelectSubpage('account')}>رفتن به اطلاعات حساب کاربری</button>
       </section>}
       {props.cycleGender === 'female' && (
        <section className="settings-card">
         <h2>رضایت پردازش اطلاعات چرخه</h2>
         <p className="helper" id="cycle-consent-details">روزاما تاریخ‌ها، علائم و یادداشت‌ها را برای نمایش و پیش‌بینی چرخه پردازش می‌کند. با برداشتن تیک، پردازش، اشتراک و یادآوری‌های جدید متوقف می‌شوند و سوابق باقی می‌مانند. برای حذف سوابق از گزینهٔ جداگانه استفاده کن.</p>
         <label className="cycle-opt-in">
          <input
           type="checkbox"
           aria-describedby="cycle-consent-details"
           checked={props.cycleEligible}
           disabled={props.featureSaving}
           onChange={e => void props.setCycleOptIn(e.target.checked)}
          />
          رضایت می‌دهم اطلاعات چرخه‌ام برای ردیاب پردازش شود.
         </label>
        </section>
       )}
       {props.cycleEligible && (
        <section className="settings-card cycle-sharing-settings" aria-labelledby="cycle-sharing-title">
         <h2 id="cycle-sharing-title">اشتراک‌گذاری چرخه با پارتنر</h2>
         <p className="helper">
          {cycleSharingDescription} اشتراک‌گذاری به‌صورت پیش‌فرض خاموش است.
         </p>
         <label className="glass-motion-toggle">
          <input
           type="checkbox"
           role="switch"
           disabled={!props.hasPartner || props.cycleSharingSaving}
           checked={Boolean(props.cycle?.sharing)}
           onChange={e => void props.updateCycleSharing(e.target.checked)}
          />
          {props.hasPartner ? 'نمایش خلاصهٔ چرخه برای پارتنر' : 'برای اشتراک‌گذاری ابتدا پارتنر را متصل کن'}
         </label>
         <button type="button" className="outline-button" onClick={props.onOpenCycle}>
          باز کردن بخش چرخه من
         </button>
        </section>
       )}
       <button type="button" className="outline-button" onClick={()=>props.onSelectSubpage('privacy')}>
        پاک‌سازی داده‌ها در حریم خصوصی
       </button>
      </>
     )}

     {props.activeSubpage === 'google-calendar' && (
      <GoogleCalendarSettings
       onSynced={() => void props.onRefresh()}
       toast={props.toast}
       onStatusLoaded={props.onGcalStatusLoaded}
      />
     )}

     {props.activeSubpage === 'telegram' && remindersEnabled && <TelegramSettings />}

     {props.activeSubpage === 'account' && (
      <>
       <form className="settings-card" onSubmit={props.onSaveProfile}>
        <div className="section-heading">
         <h2><UserRound size={18} /> اطلاعات حساب کاربری</h2>
         {props.hasPartner && <span className="subtle-badge">{props.me ? `${props.fa(props.me.slot)}/۲` : '—'}</span>}
        </div>
        {props.userEmail && (
         <div className="setting-row">
          <span>ایمیل حساب</span>
          <bdi dir="ltr">{props.userEmail}</bdi>
         </div>
        )}
        <label>
         نام نمایشی
         <input
          required
          maxLength={40}
          value={props.profileName}
          onChange={e => props.onProfileNameChange(e.target.value)}
          placeholder="اسمت را وارد کن"
         />
        </label>
        <button type="submit" className="primary" disabled={props.profileSaving || !props.me}>
         {props.profileSaving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
         ذخیره تنظیمات
        </button>
       </form>
       {props.cycle && (
        <section className="settings-card">
         <label>
          جنسیت در پروفایل
          <select
           value={props.cycle.gender || ''}
           onChange={e => void props.onCycleGenderChange(e.target.value)}
          >
           <option value="" disabled>انتخاب کن</option>
           <option value="female">زن</option>
           <option value="male">مرد</option>
           <option value="other">سایر</option>
           <option value="undisclosed">ترجیح می‌دهم نگویم</option>
          </select>
         </label>
         <p className="helper">انتخاب جنسیت، ردیاب چرخه را خودکار روشن نمی‌کند. رضایت پردازش در تنظیمات چرخه جداگانه است.</p>
         <button type="button" className="outline-button" onClick={()=>props.onSelectSubpage('cycle')}>رفتن به تنظیمات چرخه</button>
        </section>
       )}
      </>
     )}

     {props.activeSubpage === 'privacy' && (
      <section className="settings-card">
       <div className="section-heading">
        <h2><ShieldCheck size={18} /> حریم خصوصی و امنیت</h2>
       </div>
       <p className="helper settings-privacy-copy">
        رمز عبور با <bdi dir="ltr">scrypt</bdi> و نمک تصادفی نگهداری می‌شود. توکن‌های گوگل کلندر با <bdi dir="ltr">AES-256-GCM</bdi> رمزنگاری می‌شوند و داده‌های خصوصی هر حساب ایزوله است.
       </p>
       {(props.analytics.preferences?.available || props.analytics.preferences?.enabled) && (
        <div>
         <label className="cycle-check">
          <input type="checkbox" checked={props.analytics.preferences.enabled}
           disabled={props.analytics.busy} onChange={event=>void props.analytics.change(event.target.checked)}/>
          مشارکت در آمار استفاده
         </label>
         <p className="helper">در صورت انتخاب، روزهای استفاده و نام قابلیت‌ها به‌صورت آماری ثبت می‌شوند. اطلاعات خصوصی ثبت نمی‌شود.</p>
         {props.analytics.error && <p role="alert">تنظیم آمار ذخیره نشد. دوباره تلاش کن.</p>}
        </div>
       )}
       <div className="settings-link-list">
        <a className="settings-link-item" href="/privacy">سیاست حریم خصوصی <ChevronLeft size={16} /></a>
        <a className="settings-link-item" href="/terms">شرایط استفاده <ChevronLeft size={16} /></a>
        <a className="settings-link-item" href="/data-deletion">راهنمای نگهداری و حذف داده <ChevronLeft size={16} /></a>
       </div>
      </section>
     )}
     {props.activeSubpage === 'privacy' && props.account && (
      <CycleEraseInline key={props.account} account={props.account} onDeleted={props.onCycleErased} />
     )}

     {props.activeSubpage === 'sessions' && <SessionsSubpage toast={props.toast} fa={props.fa} />}

     {props.activeSubpage === 'account-data' && (
      <AccountDataSettings deletionEnabled={props.accountDeletionEnabled} />
     )}

     {(props.activeSubpage === 'report-bug' || props.activeSubpage === 'feature-request') && (
      <FeedbackForm
       initialCategory={props.activeSubpage === 'feature-request' ? 'feature' : 'bug'}
       contextualSeed={props.contextualFeedback}
       currentTheme={props.theme}
       onOpenMyReports={() => props.onSelectSubpage('my-reports')}
      />
     )}

     {props.activeSubpage === 'my-reports' && (
      <MyReportsView onNewReport={() => openFeedback('bug')} />
     )}

     {props.activeSubpage === 'about' && (
      <>
       <section className="settings-card">
        <div className="section-heading">
         <h2><Info size={18} /> درباره روزاما</h2>
         <span className="subtle-badge"><bdi dir="ltr">multiuser-beta</bdi></span>
        </div>
        <p className="helper">روزاما؛ تقویم شخصی و دونفره، اهداف هوشمند و کارها با تمرکز بر حریم خصوصی.</p>
        <div className="settings-link-list">
         <a className="settings-link-item" href="/privacy">حریم خصوصی <ChevronLeft size={16} /></a>
         <a className="settings-link-item" href="/terms">شرایط استفاده <ChevronLeft size={16} /></a>
         <a className="settings-link-item" href="/support">پشتیبانی <ChevronLeft size={16} /></a>
         <a className="settings-link-item" href="/data-deletion">حذف داده و حساب <ChevronLeft size={16} /></a>
        </div>
       </section>
       <InstallApp />
      </>
     )}

    </div>
   </div>
  );
 }

 return (
  <div className="settings-hub" aria-label="تنظیمات روزاما">
   <section className="settings-card settings-profile-header">
    <div className="settings-profile-main">
     <span className="avatar me settings-profile-avatar" aria-hidden="true">
      <UserRound size={22} />
     </span>
     <div className="settings-profile-meta">
      <h2>{props.me?.name || 'حساب من'}</h2>
      {props.userEmail && <p className="settings-profile-email"><bdi dir="ltr">{props.userEmail}</bdi></p>}
      <span className="subtle-badge">
       <ShieldCheck size={12} /> {props.hasPartner ? 'فضای دونفره' : 'فضای شخصی'}
      </span>
     </div>
    </div>
    <button
     type="button"
     className="outline-button compact-btn"
     onClick={() => props.onSelectSubpage('account')}
    >
     ویرایش
    </button>
   </section>

   <div className="settings-search" role="search">
    <Search size={17} aria-hidden="true" />
    <input
     type="search"
     aria-label="جستجو در تنظیمات"
     placeholder="جستجو در تنظیمات"
     value={query}
     onChange={e => setQuery(e.target.value)}
    />
    {query && (
     <button type="button" className="icon-button" aria-label="پاک‌کردن جستجو" onClick={() => setQuery('')}>
      <X size={16} />
     </button>
    )}
   </div>

   {visibleGroups.length === 0 ? (
    <section className="settings-card settings-empty">
     <p className="helper">تنظیمی با عبارت «{query}» پیدا نشد.</p>
     <button type="button" className="outline-button compact-btn" onClick={() => setQuery('')}>
      نمایش همهٔ تنظیمات
     </button>
    </section>
   ) : (
    visibleGroups.map(group => (
     <section key={group.id} className="settings-category" aria-labelledby={`cat-${group.id}`}>
      <h3 id={`cat-${group.id}`} className="settings-category-title">{group.title}</h3>
      <div className="settings-category-list">
       {group.items.map(item => (
        <button
         key={item.id}
         type="button"
         className="settings-nav-item"
         onClick={() => {
          setQuery('');
          props.onSelectSubpage(item.id);
         }}
        >
         <span className="settings-nav-icon" aria-hidden="true">
          <item.icon size={19} />
         </span>
         <span className="settings-nav-copy">
          <strong>{item.title}</strong>
          <small>{item.subtitle}</small>
         </span>
         {item.badge && <span className="subtle-badge">{item.badge}</span>}
         <ChevronLeft size={17} className="settings-nav-chevron" aria-hidden="true" />
        </button>
       ))}
      </div>
     </section>
    ))
   )}

   <section className="settings-logout-wrap">
    <button
     type="button"
     className="outline-button settings-logout-btn"
     disabled={loggingOut}
     onClick={() => void handleLogout()}
    >
     <LogOut size={17} />
     <span>{loggingOut ? 'در حال خروج…' : 'خروج از حساب کاربری'}</span>
    </button>
   </section>
  </div>
 );
}

export { DEFAULT_APPEARANCE };
