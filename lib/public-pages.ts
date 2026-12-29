import type {MultiEnv} from './multiuser-auth';
import {googleOmitted,telegramOmitted} from './staging-integration-mode';
import policyCopy from './public-policy-copy.json' with {type:'json'};

type Language='fa'|'en';
type Page='/'|'/privacy'|'/terms'|'/support'|'/data-deletion';
const links:Page[]=['/privacy','/terms','/support','/data-deletion'];
const labels={fa:['حریم خصوصی','شرایط استفاده','پشتیبانی','حذف داده'],en:['Privacy','Terms','Support','Data deletion']};
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const item=(title:string,body:string)=>`<section class="policy-item"><h2>${title}</h2><p>${body}</p></section>`;
const deletionGuide={
 fa:item('دریافت یا حذف اطلاعات','وارد روزاما شو و در تنظیمات، «مدیریت حساب و اطلاعات» را باز کن. برای دریافت فایل JSON اطلاعات حساب (پروفایل، رویدادها، کارها، اهداف هوشمند، چرخه، گزارش‌های بازخورد و وضعیت اتصال‌ها)، رمز عبور فعلی لازم است. در محیط‌هایی که حذف خودخدمت حساب فعال است، برای حذف دائمی حساب باید رمز عبور و عبارت دقیق «حذف حساب» را وارد کنی. اگر به حساب دسترسی نداری، ابتدا بازیابی رمز را انجام بده.'),
 en:item('Export or delete your data','Sign in to Roozama and open Account and data management in Settings. Enter your current password to download a JSON export of your account data (profile, events, tasks, Smart Goals, Cycle Tracker, feedback reports and integration status). Where self-service account deletion is enabled for the environment, permanently deleting your account requires your password and the exact confirmation phrase «حذف حساب». If you cannot sign in, use password recovery first.'),
};

function supportEmail(env:MultiEnv):string|null{
 const raw=(env as MultiEnv&{SUPPORT_EMAIL?:string}).SUPPORT_EMAIL?.trim()||'';
 if(raw.length>160||/\s/u.test(raw))return null;
 const at=raw.indexOf('@'),dot=raw.indexOf('.',at+2);
 return at>0&&at===raw.lastIndexOf('@')&&dot!==-1&&dot<raw.length-1?raw:null;
}

function contactSentence(lang:Language,email:string|null):string{
 if(email){
  const safe=escape(email);
  return lang==='fa'
   ?`برای پرسش‌های پشتیبانی، حریم خصوصی یا گزارش مشکل می‌توانید به نشانی <a href="mailto:${safe}" class="support-address">${safe}</a> ایمیل بزنید یا پس از ورود از بخش «بازخورد و گزارش مشکل» در تنظیمات استفاده کنید.`
   :`For support, privacy questions or issue reports, email <a href="mailto:${safe}" class="support-address">${safe}</a> or use the in-app Feedback & bug report section in Settings after signing in.`;
 }
 return lang==='fa'
  ?'دریافت پیام در نشانی انتخاب‌شده هنوز تأیید نشده است. تا پیش از تأیید، اطلاعات خصوصی را به این نشانی نفرستید. کاربران واردشده می‌توانند از بخش «بازخورد و گزارش مشکل» در تنظیمات استفاده کنند.'
  :'Delivery to the selected support address is not verified yet. Do not send private information there until it is confirmed. Signed-in users may use the in-app Feedback & bug report section in Settings.';
}

// Mirror the server's explicit omission and configuration gates, without
// querying a provider or claiming its transport is healthy.
const telegramAvailable=(env:MultiEnv)=>!telegramOmitted(env)&&Boolean(env.TELEGRAM_BOT_TOKEN?.trim());
const googleAvailable=(env:MultiEnv)=>!googleOmitted(env)&&Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.GOOGLE_REDIRECT_URI);
function integrationNotice(lang:Language,env:MultiEnv){
 const unavailable=[...(!telegramAvailable(env)?[lang==='fa'?'تلگرام':'Telegram']:[]),...(!googleAvailable(env)?['Google Calendar']:[])];
 if(!unavailable.length)return '';
 return lang==='fa'
  ?item('وضعیت اتصال‌ها در این محیط',`${unavailable.join(' و ')} در این محیط در دسترس نیست. توضیحات اتصال و یادآوری در این صفحه فقط برای محیط‌هایی است که قابلیت مربوط در آن‌ها فعال است.`)
  :item('Integration availability in this environment',`${unavailable.join(' and ')}: unavailable in this environment. Connection and reminder instructions on this page apply only where the corresponding features are enabled.`);
}
function policy(page:Exclude<Page,'/'>,lang:Language,email:string|null,env:MultiEnv){
 const copy=policyCopy[lang][page];
 const body=copy.sections.map(section=>typeof section==='string'?deletionGuide[lang]:item(section.title,section.body)).join('');
 return {title:copy.title,lead:copy.lead,body:(page==='/support'?integrationNotice(lang,env):'')+body+item(copy.contact,contactSentence(lang,email))};
}

const features=(env:MultiEnv)=>({fa:[['تقویم شخصی','روزها، قرارها و زمان آزاد در یک نگاه.'],['شمسی و میلادی','میان دو تقویم جابه‌جا شو و تاریخ مقابل را ببین.'],['اهداف هوشمند','برای هدف‌ها زمان پیشنهاد بگیر و پیشرفت را دنبال کن.'],['کارهای شخصی و مشترک','کارهای خودت را جدا نگه دار و مسئول کار مشترک را مشخص کن.'],['کشف وقت آزاد','بازه‌های آزاد خودت و زمان مشترک را پیدا کن.'],['یادآوری تلگرام',telegramAvailable(env)?'در صورت فعال بودن سرویس، با اتصال اختیاری ربات، یادآوری برنامه و کار بگیر.':'یادآوری تلگرام در این محیط در دسترس نیست؛ نیازی به اتصال ربات ندارید.'],['ردیاب چرخه','چرخه‌ات را ثبت کن و اشتراک‌گذاری را خودت کنترل کن.'],['تم‌های دلخواه','رنگ و تقویم مورد علاقه‌ات را انتخاب کن.'],['Universal Liquid Glass','ظاهر شیشه‌ای قابل تنظیم برای فضای شخصی تو.']],en:[['Personal calendar','See your days, events and free time at a glance.'],['Jalali and Gregorian','Switch calendars and see the corresponding date.'],['Smart Goals','Find suggested time for goals and track progress.'],['Personal and shared tasks','Keep your own tasks separate and assign shared work.'],['Free-time discovery','Find your open slots and time together.'],['Telegram reminders',telegramAvailable(env)?'Where the service is enabled, opt in to the bot for event and task reminders.':'Telegram reminders are unavailable in this environment; no bot connection is needed.'],['Cycle Tracker','Log your cycle and control partner sharing.'],['Custom themes','Choose the colors and calendar that suit you.'],['Universal Liquid Glass','Adjust the glass appearance of your own space.']]});
const previewCopy={
 fa:{label:'نمونهٔ تقویم روزاما',day:'دوشنبه، ۲۰ مهر',week:['ش','ی','د','س','چ','پ','ج'],dates:['۱۸','۱۹','۲۰','۲۱','۲۲','۲۳','۲۴'],mine:['امروز من','تمرین پیانو','۰۹:۰۰'],ours:['برنامهٔ ما','قدم‌زدن دونفره','۱۸:۳۰']},
 en:{label:'Roozama calendar preview',day:'Monday, October 12',week:['Sat','Sun','Mon','Tue','Wed','Thu','Fri'],dates:['10','11','12','13','14','15','16'],mine:['My day','Piano practice','09:00'],ours:['Our plan','An evening walk','18:30']}
};
function calendarPreview(lang:Language){
 const p=previewCopy[lang];
 const appointment=(item:string[],extra:string)=>`<article class="preview-event ${extra}"><div><h3>${item[0]}</h3><p>${item[1]}</p></div><bdi class="preview-time">${item[2]}</bdi></article>`;
 return `<aside class="calendar-preview" aria-label="${p.label}">
  <div class="preview-bar"><p>${p.label}</p><span>${p.day}</span></div>
  <div class="preview-week" aria-hidden="true">${p.week.map((day,i)=>`<div class="${i===2?'preview-today':''}"><small>${day}</small><span>${p.dates[i]}</span></div>`).join('')}</div>
  ${appointment(p.mine,'preview-mine')}${appointment(p.ours,'preview-ours')}
 </aside>`;
}

function accountLink(mode:'login'|'register',lang:Language){return '/account?mode='+mode+(lang==='en'?'&amp;lang=en':'')}

function landing(lang:Language,env:MultiEnv){const fa=lang==='fa';return `<div class="hero"><div class="hero-copy"><div class="eyebrow">${fa?'تقویم زندگی، با ریتم تو':'YOUR TIME, YOUR RHYTHM'}</div><h1>${fa?'برای روزهای خودت.<br><em>برای وقت‌های با هم.</em>':'Make room for your days.<br><em>And time together.</em>'}</h1><p>${fa?'روزاما تقویم، کارها و هدف‌های تو را در یک فضای آرام کنار هم می‌آورد. تنها شروع کن؛ هر وقت خواستی با دعوت، فضای دونفره بساز.':'Roozama brings your calendar, tasks and goals into one calm space. Begin on your own, then invite a partner when you are ready.'}</p><div class="actions"><a class="button primary" href="${accountLink('register',lang)}">${fa?'ساخت حساب':'Create account'}</a><a class="button secondary" href="${accountLink('login',lang)}">${fa?'ورود':'Sign in'}</a></div></div>${calendarPreview(lang)}</div><section id="features" class="section"><div class="section-head"><span>${fa?'امکانات':'FEATURES'}</span><h2>${fa?'همهٔ چیزهای مهم، در جای خودشان.':'Everything in its place.'}</h2></div><div class="feature-grid">${features(env)[lang].map(([title,body],i)=>`<article class="feature"><span class="feature-no">${String(i+1).padStart(2,'0')}</span><h3>${title}</h3><p>${body}</p></article>`).join('')}</div></section><section id="modes" class="section modes"><div class="section-head"><span>${fa?'دو شیوه، یک ریتم':'TWO WAYS TO BEGIN'}</span><h2>${fa?'از خودت شروع کن. با هم ادامه بده.':'Start solo. Grow together.'}</h2></div><div class="mode-grid"><article><span><bdi lang="en" dir="ltr">01 / SOLO</bdi></span><h3>${fa?'فضای خودت':'Your own space'}</h3><p>${fa?'تقویم، کارها، هدف‌ها و تنظیمات شخصی. بدون نیاز به پارتنر.':'Your calendar, tasks, goals and preferences. No partner required.'}</p></article><article><span><bdi lang="en" dir="ltr">02 / COUPLE</bdi></span><h3>${fa?'فضای دونفره':'A space for two'}</h3><p>${fa?'با دعوت و پذیرش وصل شوید، کار و زمان مشترک پیدا کنید. نمایش جزئیات رویداد شخصی دست خودتان است.':'Connect by invitation, plan shared work and discover time together. You choose how much of each personal event to show.'}</p></article></div></section><section class="closing"><h2>${fa?'یک جای آرام برای روزهای پیش رو.':'A calmer place for the days ahead.'}</h2><a class="button primary" href="${accountLink('register',lang)}">${fa?'شروع با روزاما':'Get started'}</a></section>`}

export function publicPage(request:Request,env:MultiEnv,path:string){
 const url=new URL(request.url),page=path as Page,lang:Language=url.searchParams.get('lang')==='en'?'en':'fa',fa=lang==='fa';
 const email=supportEmail(env);
 const copy=page==='/'?null:policy(page,lang,email,env);
 if(copy&&(page==='/support'||page==='/terms'))copy.body+=deletionGuide[lang];
 const siteOrigin=(()=>{try{const configured=(env as MultiEnv&{PUBLIC_ORIGIN?:string}).PUBLIC_ORIGIN;const origin=configured||env.APP_ORIGIN||url.origin;const parsed=new URL(origin);return parsed.protocol==='https:'&&parsed.origin===origin?origin:url.origin}catch{return url.origin}})();
 const canonicalBase=siteOrigin+page,canonicalUrl=canonicalBase+(fa?'':'?lang=en'),alternate=page+(fa?'?lang=en':'?lang=fa'),title=copy?`${copy.title} | Roozama`:'Roozama | Your time, your rhythm',description=copy?.lead||(fa?'روزاما؛ تقویم شخصی و دونفره، هدف‌ها و کارها در یک فضای آرام.':'Roozama brings your calendar, goals and tasks into one calm personal and shared space.');
 const isStaging=env.APP_ENV==='staging';
 const html=`<!doctype html><html lang="${lang}" dir="${fa?'rtl':'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10211d"><meta name="description" content="${escape(description)}"><meta name="robots" content="${isStaging?'noindex,nofollow':'index,follow'}"><link rel="canonical" href="${escape(canonicalUrl)}"><link rel="alternate" hreflang="fa" href="${escape(canonicalBase)}"><link rel="alternate" hreflang="en" href="${escape(canonicalBase+'?lang=en')}"><meta property="og:type" content="website"><meta property="og:site_name" content="Roozama"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${escape(canonicalUrl)}"><meta property="og:locale" content="${fa?'fa_IR':'en_US'}"><link rel="icon" href="/favicon.svg"><title>${escape(title)}</title><style>${style}</style></head><body><div class="shell"><header><a class="brand" href="/${fa?'':'?lang=en'}" aria-label="Roozama home"><span class="mark">✦</span><span>${fa?'روزاما':'Roozama'}<small lang="en" dir="ltr">ROOZAMA</small></span></a><nav aria-label="${fa?'ناوبری اصلی':'Main navigation'}"><a href="/${fa?'':'?lang=en'}">${fa?'خانه':'Home'}</a><a href="/${fa?'':'?lang=en'}#features">${fa?'امکانات':'Features'}</a><a href="/${fa?'':'?lang=en'}#modes">${fa?'فضای دونفره':'Couple Mode'}</a><a class="nav-login" href="${accountLink('login',lang)}">${fa?'ورود':'Sign in'}</a><a class="nav-register" href="${accountLink('register',lang)}">${fa?'ثبت‌نام':'Register'}</a><a class="lang" href="${alternate}" lang="${fa?'en':'fa'}" hreflang="${fa?'en':'fa'}">${fa?'EN':'فا'}</a></nav></header><main>${copy?`<div class="policy"><span class="eyebrow" lang="en" dir="ltr">ROOZAMA / ${escape(page.slice(1).toUpperCase())}</span><h1>${copy.title}</h1><p class="policy-lead">${copy.lead}</p>${copy.body}</div>`:landing(lang,env)}</main><footer><div><strong>${fa?'روزاما':'Roozama'}</strong><p>${fa?'برای روزهای خودت، برای وقت‌های با هم.':'For your days and your time together.'}</p></div><div class="footer-links">${links.map((p,i)=>`<a href="${p}${fa?'':'?lang=en'}">${labels[lang][i]}</a>`).join('')}</div><small><bdi lang="en" dir="ltr">© Roozama</bdi></small></footer></div></body></html>`;
 const sessionAware=page==='/'&&isStaging;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':sessionAware?'private, no-store, max-age=0':'public, max-age=300',...(sessionAware&&{Vary:'Cookie','Set-Cookie':'__Host-rooz_local=; Path=/; Secure; SameSite=Strict; Max-Age=0'}),...(isStaging&&{'X-Robots-Tag':'noindex, nofollow'}),'Referrer-Policy':'strict-origin-when-cross-origin','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
}

const style=`@font-face {
 font-family:Vazirmatn;src:url('/fonts/vazirmatn-v33.003.woff2') format('woff2');
 font-style:normal;font-weight:100 900;font-display:swap
}
:root{color-scheme:dark;--bg:#0d1a17;--ink:#f1f5ef;--muted:#b8c8bd;--line:#456055;--accent:#c8efb2}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:var(--ink);background:radial-gradient(circle at 80% 0%,#254e3b 0,transparent 35%),var(--bg);font:16px/1.8 system-ui,Tahoma,sans-serif}a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:5px}a:focus-visible{outline:3px solid var(--accent);outline-offset:4px}.shell{max-width:1300px;margin:auto;padding:0 clamp(20px,5vw,72px)}header{display:flex;justify-content:space-between;align-items:center;gap:25px;min-height:92px;border-bottom:1px solid #ffffff22}.brand{display:flex;gap:10px;align-items:center;font-size:24px;font-weight:750;line-height:1.1;white-space:nowrap}.brand small{display:block;font:10px/1.4 Arial,sans-serif;letter-spacing:.24em;color:var(--muted)}.mark{display:grid;place-items:center;width:43px;height:43px;border-radius:14px;background:#c8efb2;color:#183527}nav{display:flex;align-items:center;gap:clamp(10px,2vw,27px);flex-wrap:wrap;font-size:13px}nav .nav-register{background:var(--accent);color:#10251a;padding:9px 18px;border-radius:100px;font-weight:700}nav .lang{border:1px solid var(--line);border-radius:100px;padding:7px 12px}.hero{
 display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);align-items:center;
 gap:clamp(28px,5vw,76px);min-height:560px;padding:clamp(65px,8vw,108px) 0 88px
}
.hero-copy{min-width:0}
.calendar-preview{
 min-width:0;max-inline-size:440px;inline-size:100%;justify-self:end;padding:clamp(16px,2.25vw,27px);
 border:1px solid var(--line);border-radius:26px;background:linear-gradient(155deg,#2e514055,#101e1a77),var(--bg);
 box-shadow:0 22px 44px #0a15132b
}
.preview-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 12px;margin-bottom:12px}
.preview-bar p{margin:0;color:var(--accent);font-size:.75rem;font-weight:700;line-height:1.5}
.preview-bar span{color:var(--muted);font-size:.75rem}
.preview-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin-block:12px 17px}
.preview-week div{display:grid;justify-items:center;padding-block:5px;border-radius:10px;color:var(--muted);line-height:1.45}
.preview-week small{font-size:.69rem}
.preview-week span{font-size:.86rem}
.preview-week .preview-today{background:#c8efb220;color:var(--ink);font-weight:750}
.preview-event{
 display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:9px;margin-block:8px 0;
 border:1px solid var(--line);border-inline-start:3px solid var(--accent);border-radius:13px;
 padding:9px 12px;background:#ffffff0a;animation:preview-reveal .32s ease-out both
}
.preview-event h3{margin:0;color:var(--accent);font-size:.75rem;font-weight:760;line-height:1.5}
.preview-event p{margin:1px 0 0;color:var(--ink);font-size:.92rem;line-height:1.5;overflow-wrap:anywhere}
.preview-event time,.preview-time{color:var(--muted);font-size:.8rem;font-variant-numeric:tabular-nums;white-space:nowrap;direction:ltr}
.preview-ours{border-inline-start-color:#c5b3f6;animation-delay:.08s}
@keyframes preview-reveal{from{opacity:.4;transform:translateY(7px)}to{opacity:1;transform:none}}
@media(max-width:900px){
 .hero{grid-template-columns:minmax(0,1fr);min-height:0;gap:32px;padding:56px 0 60px}
 .calendar-preview{justify-self:start}
}
@media(prefers-reduced-motion:reduce){.preview-event{animation:none}}.eyebrow,.section-head>span{font:700 12px/1.5 Arial,sans-serif;letter-spacing:.2em;color:var(--accent)}h1,h2,h3,p{margin-top:0}.hero h1{font-size:clamp(39px,5.5vw,78px);line-height:1.2;letter-spacing:-.055em;max-width:780px;margin:25px 0}.hero h1 em{font-style:normal;color:var(--accent)}.hero-copy > p{max-width:570px;color:var(--muted);font-size:clamp(16px,1.5vw,19px)}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:32px}.button{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:12px 24px;border-radius:100px;border:1px solid var(--line);font-weight:700}.button.primary{background:var(--accent);border-color:var(--accent);color:#10251a}.button.secondary{background:#ffffff0c}.section{padding:100px 0;border-top:1px solid #ffffff22}.section-head{max-width:660px;margin-bottom:38px}.section-head h2,.closing h2{font-size:clamp(30px,4vw,52px);line-height:1.3;letter-spacing:-.04em;margin:12px 0}.feature-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.feature,.mode-grid article{padding:30px;border:1px solid #ffffff24;border-radius:24px;background:linear-gradient(145deg,#ffffff0e,#ffffff05)}.feature-no,.mode-grid article>span{color:var(--accent);font:700 12px Arial,sans-serif;letter-spacing:.15em}.feature h3{font-size:20px;margin:30px 0 8px}.feature p,.mode-grid p{color:var(--muted);font-size:15px;margin:0}.mode-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.mode-grid article{min-height:250px;background:linear-gradient(145deg,#31514055,#ffffff05)}.mode-grid h3{font-size:30px;margin:45px 0 10px}.closing{text-align:center;padding:100px 0}.closing .button{margin-top:22px}footer{border-top:1px solid #ffffff22;padding:38px 0 60px;display:grid;grid-template-columns:1fr 2fr auto;gap:25px;color:var(--muted);font-size:13px}footer strong{color:var(--ink);font-size:20px}footer p{margin:4px 0}.footer-links{display:flex;gap:12px 25px;justify-content:center;flex-wrap:wrap}footer small{white-space:nowrap}.policy{max-width:830px;margin:0 auto;padding:85px 0 100px}.policy h1{font-size:clamp(38px,5vw,64px);margin:14px 0}.policy-lead{font-size:18px;color:var(--muted);padding-bottom:28px;border-bottom:1px solid var(--line)}.policy-item{padding:23px 0;border-bottom:1px solid #ffffff1d}.policy-item h2{font-size:21px;margin-bottom:9px}.policy-item p{color:var(--muted);margin:0;line-height:2}.policy-item a{color:var(--accent);text-decoration:underline;text-underline-offset:4px}.policy-item code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;overflow-wrap:anywhere;direction:ltr;unicode-bidi:isolate}
.policy-item .support-address{display:inline-block;max-inline-size:100%;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}
html[lang="fa"] body{font-family:Vazirmatn,system-ui,Tahoma,sans-serif}
html[lang="fa"] .hero h1{font-size:clamp(38px,5.3vw,74px);line-height:1.35;letter-spacing:normal}
html[lang="fa"] :is(.section-head h2,.closing h2){line-height:1.5;letter-spacing:normal}
html[lang="fa"] .policy h1{line-height:1.4}
html[lang="fa"] :is(.hero .eyebrow,.section-head>span){
 font:700 13px/1.65 Vazirmatn,system-ui,Tahoma,sans-serif;letter-spacing:normal
}
html[lang="fa"] nav{font-size:14px}
html[lang="fa"] nav .lang{font-family:system-ui,sans-serif}@media(max-width:680px){header{align-items:flex-start;padding:18px 0;min-height:0;flex-direction:column}nav{width:100%;gap:8px 10px}nav a{min-height:44px;display:inline-flex;align-items:center}nav .nav-register{padding:5px 13px}.hero{gap:27px;padding:42px 0 47px}.feature-grid,.mode-grid{grid-template-columns:1fr}.section{padding:75px 0}.feature{padding:24px}.feature h3{margin-top:18px}footer{grid-template-columns:1fr}.footer-links{justify-content:flex-start}.policy{padding:55px 0 80px}}@media(max-width:680px){
 html[lang="fa"] .hero h1{font-size:clamp(33px,9.6vw,45px);margin-block:17px 20px}
 html[lang="fa"] .hero-copy > p{line-height:1.85}
 html[lang="fa"] .policy{padding-block-start:42px}
 html[lang="fa"] .policy h1{font-size:clamp(30px,8vw,38px)}
 html[lang="fa"] .policy-lead{font-size:16px}
}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f5f8f2;--ink:#163027;--muted:#415c4d;--line:#a7bca9;--accent:#356940}body{background:radial-gradient(circle at 80% 0%,#d8ebd7 0,transparent 38%),var(--bg)}header,.section,footer{border-color:#1c422522}.feature,.mode-grid article{background:#ffffffbb;border-color:#28543c30}.button.primary,nav .nav-register{background:#275d38;color:white;border-color:#275d38}.button.secondary{background:#ffffffaa}.calendar-preview{background:#ecf5e9;box-shadow:0 16px 40px #28543c15}.preview-week .preview-today{background:#3569401a}.preview-event{background:#ffffffa6}.preview-ours{border-inline-start-color:#7257ac}.policy-item{border-color:#1c42251d}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
