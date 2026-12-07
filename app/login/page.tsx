import {env} from 'cloudflare:workers';
import InternalForm from './internal-form';
import {CalendarDays,ShieldCheck,Users,ArrowLeft,Clock3} from 'lucide-react';
import {getChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
export const dynamic='force-dynamic';
export default async function Login(){
 const user=await getChatGPTUser();if(user)redirect('/');
 return <main className="login-page">
  <div className="login-decoration" aria-hidden="true"/>
  <div className="login-shell">
   <div className="login-column">
    <section className="login-card">
     <a href="/login" className="login-brand">
      <span className="brand-mark"><CalendarDays size={24}/></span>
      <strong>روزاما<small>ROOZAMA</small></strong>
     </a>
     <span className="login-label">فضای خصوصی دو نفره</span>
     <h1>روزهای بهتر،<br/>از کنار هم بودن شروع می‌شوند.</h1>
     <p>برنامه‌های خودت را مرتب کن، وقت‌های آزاد همدیگر را ببین و برای با هم بودن جا باز کن.</p>
     {(env as unknown as {AUTH_MODE?:string}).AUTH_MODE==='internal'
      ?<InternalForm/>
      :<a href="/auth/continue" target="_top" className="primary login-submit">ورود به فضای من<ArrowLeft size={18}/></a>}
     <div className="login-benefits">
      <span><CalendarDays size={16}/>تقویم شخصی</span>
      <span><Users size={16}/>قرارهای دونفره</span>
      <span><Clock3 size={16}/>زمان آزاد مشترک</span>
     </div>
     <div className="login-security">
      <ShieldCheck size={16}/>
      <span>ورود امن برای دو حساب مجاز؛ برنامه‌ها فقط در فضای شما دیده می‌شوند.</span>
     </div>
    </section>
    <p className="login-footer">دو نفر. یک ریتم مشترک.</p>
   </div>
   <aside className="login-showcase" aria-hidden="true">
    <div className="login-showcase-head">
     <span className="login-showcase-pill"><i/>فضای آرامِ برنامه‌ریزی و باهم‌بودن</span>
     <p>تقویم هفتگی، خط زمان روزانه، اهداف هوشمند و زمان آزاد مشترک در یک نگاه.</p>
    </div>
    <div className="login-showcase-stage">
     <article className="login-glass-tile lsc-week">
      <div className="lsc-top"><strong>تقویم هفتگی</strong><span>آذر ۱۴۰۵</span></div>
      <div className="lsc-week-strip">
       <div className="lsc-day"><span>ش</span><b>۱۰</b><i className="dot-g"/></div>
       <div className="lsc-day"><span>ی</span><b>۱۱</b><i className="dot-p"/></div>
       <div className="lsc-day is-selected"><span>د</span><b>۱۲</b><i className="dot-dark"/></div>
       <div className="lsc-day"><span>س</span><b>۱۳</b><i className="dot-g"/></div>
       <div className="lsc-day"><span>چ</span><b>۱۴</b><i className="dot-a"/></div>
       <div className="lsc-day"><span>پ</span><b>۱۵</b><i className="dot-p"/></div>
       <div className="lsc-day"><span>ج</span><b>۱۶</b><i/></div>
      </div>
     </article>
     <article className="login-glass-tile lsc-timeline">
      <div className="lsc-top"><strong>خط زمان روزانه</strong><span className="lsc-free-badge">۲ ساعت وقت آزاد مشترک</span></div>
      <div className="lsc-scale"><span>۰۹:۰۰</span><span>۱۳:۰۰</span><span>۱۷:۳۰</span><span>۲۲:۰۰</span></div>
      <div className="lsc-track">
       <div className="lsc-block lsc-b1"><span>جلسه طراحی</span></div>
       <div className="lsc-block lsc-b2"><span>پارتنر</span></div>
       <div className="lsc-block lsc-free"><span>آزاد مشترک</span></div>
       <div className="lsc-block lsc-b3"><span>شام</span></div>
      </div>
     </article>
     <div className="lsc-row">
      <article className="login-glass-tile lsc-events">
       <div className="lsc-top"><strong>برنامه‌های امروز</strong><span>۲ رویداد</span></div>
       <div className="lsc-event"><i className="lsc-line-g"/><div><b>مرور هفتگی شخصی</b><small>۱۰:۳۰ تا ۱۱:۴۵ · شخصی</small></div><span className="lsc-tag-g">من</span></div>
       <div className="lsc-event"><i className="lsc-line-p"/><div><b>شام دونفره در کافه</b><small>۲۰:۰۰ تا ۲۱:۳۰ · مشترک</small></div><span className="lsc-tag-p">دونفره</span></div>
      </article>
      <article className="login-glass-tile lsc-goal">
       <div className="lsc-top"><strong>هدف هوشمند</strong><span className="lsc-pct">۶۸٪</span></div>
       <div className="lsc-goal-title">مطالعهٔ شبانه</div>
       <small className="lsc-goal-meta">۳ از ۵ جلسه · پیشنهاد ۲۱:۱۵</small>
       <div className="lsc-bar"><span style={{width:'68%'}}/></div>
      </article>
     </div>
    </div>
   </aside>
  </div>
 </main>;
}
