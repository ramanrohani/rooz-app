export function welcomePage(){
 return new Response(`<!doctype html>
<html lang="fa" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#111513">
<title>روز — تقویمی برای خودت و همدیگر</title>
<link rel="icon" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest">
<style>
:root{color-scheme:dark;--bg:#111513;--panel:#1a211c;--line:#354132;--ink:#edf2e9;--muted:#afbdad;--accent:#c4e6a1}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.9 Tahoma,system-ui,sans-serif}
a{color:inherit;text-decoration:none}a:focus-visible{outline:3px solid var(--accent);outline-offset:5px}
.shell{width:min(1100px,100%);padding:30px 26px 50px;margin:auto}
header{display:flex;justify-content:space-between;align-items:center;gap:20px}.brand{display:flex;align-items:center;gap:10px;font-size:28px;font-weight:700}
.brand img{width:38px;height:38px}.login{border:1px solid var(--line);border-radius:14px;padding:7px 24px;font-size:15px}
main{display:grid;grid-template-columns:1.15fr 1fr;gap:64px;align-items:center;padding:85px 0 65px}
h1{font-size:clamp(35px,4.5vw,57px);line-height:1.7;letter-spacing:-1px;margin:0 0 22px}h1 span{color:var(--accent)}
.intro{max-width:460px;color:var(--muted);font-size:17px;margin:0}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:30px}
.button{display:inline-flex;align-items:center;justify-content:center;border-radius:16px;padding:13px 26px;min-height:52px;font-weight:700;border:1px solid var(--line)}
.primary{background:var(--accent);border-color:var(--accent);color:#192414}.button:hover,.login:hover{filter:brightness(1.1);border-color:var(--accent)}
.note{font-size:13px;color:var(--muted);margin-top:16px}
.preview{background:linear-gradient(150deg,#293322,var(--panel) 65%);border:1px solid #46523c;border-radius:28px;padding:27px;box-shadow:0 25px 80px #0003}
.preview-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:22px}
.preview-head strong{font-size:19px}.preview-head span{color:var(--muted);font-size:12px}
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin-bottom:26px}.week span{text-align:center;font-size:12px;color:var(--muted);border:1px solid var(--line);padding:10px 0;border-radius:11px}
.week span:nth-child(3){background:var(--accent);color:#192414;border-color:var(--accent)}
.event{display:flex;align-items:center;gap:12px;border:1px solid var(--line);border-radius:14px;background:#151c17;padding:13px;margin-top:10px}
.event:before{content:"";width:4px;height:35px;border-radius:4px;background:#c9b8ea}.event:nth-of-type(3):before{background:#a7d8c4}
.event strong{font-size:14px;font-weight:500}.event small{display:block;font-size:12px;color:var(--muted)}
.preview-note{display:block;color:var(--muted);font-size:11px;margin-top:18px}
.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:25px;border-top:1px solid var(--line);padding-top:28px}
.features h2{font-size:16px;font-weight:500;color:var(--accent);margin:0 0 6px}.features p{font-size:14px;margin:0;color:var(--muted)}
footer{text-align:center;font-size:13px;color:var(--muted);padding-top:40px}
@media(max-width:760px){.shell{padding:22px 20px 36px}main{grid-template-columns:1fr;gap:34px;padding:48px 0 36px}h1{font-size:36px}.intro{font-size:16px}.preview{max-width:460px;width:100%;margin:auto;padding:21px}.features{grid-template-columns:1fr;gap:20px}.actions .button{flex:1;padding:12px 14px}.preview-head span{font-size:11px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}

[hidden]{display:none!important}.header-links{display:flex;align-items:center;gap:18px;font-size:14px}
.preview{scroll-margin-top:20px;min-width:0}.demo-tabs{display:flex;gap:4px;padding:4px;background:#111813;border-radius:14px}
button,input{font:inherit}button{cursor:pointer}.demo-tabs button{flex:1;min-height:44px;border:0;background:transparent;color:var(--muted);border-radius:11px;font-size:14px}
.demo-tabs button[aria-pressed=true]{background:var(--accent);color:#192414}
button:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.demo-heading{display:flex;justify-content:space-between;gap:12px;align-items:center;margin:22px 0 14px}.demo-heading h2{font-size:16px;margin:0;font-weight:500}.demo-heading small{font-size:11px;white-space:nowrap;color:var(--muted)}
.demo-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.demo-week button{border:1px solid var(--line);background:#151c17;color:var(--muted);border-radius:11px;padding:7px 0;font-size:12px}.demo-week span{display:block;font-size:17px;color:var(--ink)}
.demo-week button[aria-pressed=true]{background:var(--accent);color:#192414}.demo-week button[aria-pressed=true] span{color:#192414}
.demo-timeline{display:flex;justify-content:space-between;flex-wrap:wrap;direction:ltr;font-size:11px;color:var(--muted);margin:16px 0}.demo-track{width:100%;position:relative;height:34px;border-radius:9px;background:#303d30;margin-top:5px;overflow:hidden}.demo-track i{position:absolute;background:#c9b8ea;left:22%;width:22%;height:100%;font-style:normal;color:#182018;display:grid;place-items:center;font-size:10px}.demo-track i+i{left:68%;width:20%;background:#a7d8c4}
#demo-add{display:flex;gap:8px;margin-top:15px}#demo-add input{width:100%;min-width:0;background:#111813;border:1px solid var(--line);border-radius:11px;color:var(--ink);padding:9px;font-size:16px}
#demo-add button{background:var(--accent);color:#192414;border:0;border-radius:11px;white-space:nowrap;padding:8px 12px;font-size:13px;min-height:44px}
.demo-copy{font-size:14px;color:var(--muted);margin:0 0 16px}.demo-hint{font-size:12px;color:var(--muted);margin-top:18px}
.demo-task{display:flex;gap:12px;align-items:center;padding:16px 0;border-bottom:1px solid var(--line);cursor:pointer;font-size:14px}.demo-task input{accent-color:var(--accent);width:21px;height:21px;flex-shrink:0}.demo-task small{display:block;color:var(--muted);font-size:12px}.demo-task input:checked+span{opacity:.55;text-decoration:line-through}
.demo-people{display:flex;align-items:center;justify-content:center;gap:18px;margin:25px 0}.demo-people>div{text-align:center}.demo-people b{display:grid;place-items:center;width:54px;height:54px;border-radius:19px;background:#34452e;color:var(--accent);font-size:23px}.demo-people>div:last-child b{background:#40364e;color:#c9b8ea}.demo-people span{font-size:12px;color:var(--muted)}.demo-connect{width:60px;height:1px;background:var(--line)}
.demo-mood{display:flex;align-items:center;gap:16px;background:#151c17;border:1px solid var(--line);border-radius:16px;padding:16px}.demo-mood>span{font-size:43px}.demo-mood strong{font-size:16px;font-weight:500}.demo-mood small{display:block;font-size:12px;color:var(--muted)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:760px){.preview{max-width:100%}.header-links{gap:12px}.demo-heading{align-items:flex-start}.preview-note{line-height:1.8}.hero-footer .button{width:100%}}
</style></head><body><div class="shell">
<header><a href="/" class="brand" aria-label="صفحهٔ نخست روز"><img src="/favicon.svg" alt="">روز</a><nav class="header-links"><a href="#demo">پیش‌نمایش</a><a class="login" href="/account?mode=login">ورود</a></nav></header>
<main><section><h1>روزت را ببین.<br><span>برای هم وقت بساز.</span></h1>
<p class="intro">روز، تقویم و دفتر کارهای توست؛ با تاریخ شمسی و میلادی، یادآوری تلگرام و یک فضای دونفره که با دعوت خودت شروع می‌شود.</p>
<div class="actions"><a class="button primary" href="/account?mode=register">ساخت حساب</a><a class="button" href="/account?mode=login">ورود به حساب</a></div>
<p class="note">اول با پیش‌نمایش تعاملی روز آشنا شو؛ برای شروع نیازی به پارتنر نداری.</p></section>

<section class="preview" id="demo" aria-label="دموی تعاملی روز">
<div class="preview-head"><strong>روز</strong><span>پیش‌نمایش تعاملی</span></div>
<div class="demo-tabs" role="group" aria-label="بخش‌های پیش‌نمایش">
<button type="button" data-view="day" aria-pressed="true">روز من</button>
<button type="button" data-view="tasks" aria-pressed="false">کارها</button>
<button type="button" data-view="couple" aria-pressed="false">زمان ما</button>
</div>
<section id="demo-day">
<div class="demo-heading"><h2 id="day-title">یک روز با ریتم خودت</h2><small>شمسی + میلادی</small></div>
<div class="demo-week" role="group" aria-label="روزهای نمونه">
<button type="button" data-day="0" aria-pressed="false">ش<span>۲۳</span></button><button type="button" data-day="1" aria-pressed="false">ی<span>۲۴</span></button><button type="button" data-day="2" aria-pressed="true">د<span>۲۵</span></button><button type="button" data-day="3" aria-pressed="false">س<span>۲۶</span></button><button type="button" data-day="4" aria-pressed="false">چ<span>۲۷</span></button><button type="button" data-day="5" aria-pressed="false">پ<span>۲۸</span></button><button type="button" data-day="6" aria-pressed="false">ج<span>۲۹</span></button>
</div>
<div class="demo-timeline" aria-label="نمونه زمان‌های پر و خالی"><span>۶</span><span>۱۲</span><span>۱۸</span><span>۲۴</span><div class="demo-track"><i>یادگیری</i><i>پیاده‌روی</i></div></div>
<div id="demo-events" aria-live="polite"><div class="event"><div><strong>وقتی برای یادگیری</strong><small>۱۰:۰۰ تا ۱۱:۳۰ · شخصی</small></div></div><div class="event"><div><strong>قدم‌زدن با هم</strong><small>۱۸:۰۰ تا ۱۹:۰۰ · دونفره</small></div></div></div>
<form id="demo-add" novalidate><label class="sr-only" for="demo-title">عنوان برنامهٔ نمونه</label><input id="demo-title" maxlength="60" required placeholder="یک برنامهٔ نمونه بنویس…"><button type="submit">اضافه کن</button></form>
</section>
<section id="demo-tasks" hidden>
<div class="demo-heading"><h2>کمتر یادت بماند، بیشتر انجام بده.</h2></div><p class="demo-copy">کارهای شخصی و مشترک، با یادآوری قابل تنظیم.</p>
<label class="demo-task"><input type="checkbox"><span>۲۰ دقیقه مطالعه<small>شخصی · یادآوری تلگرام</small></span></label>
<label class="demo-task"><input type="checkbox"><span>خرید وسایل سفر<small>مشترک · با مسئول مشخص</small></span></label>
<label class="demo-task"><input type="checkbox" checked><span>برنامه‌ریزی آخر هفته<small>انجام‌شده</small></span></label>
<p class="demo-hint">روی کارها بزن و حالت انجام‌شده را امتحان کن.</p>
</section>
<section id="demo-couple" hidden>
<div class="demo-heading"><h2>کنار هم، با فضای شخصی خودتان.</h2></div>
<div class="demo-people"><div><b>م</b><span>من</span></div><span class="demo-connect"></span><div><b>پ</b><span>پارتنر</span></div></div>
<p class="demo-copy">با لینک دعوت وصل شوید، برنامه‌هایتان را ببینید و برای هم وقت بگذارید.</p>
<div class="demo-mood"><span aria-hidden="true">🤗</span><div><strong>دلم بغل می‌خواد</strong><small>نمونهٔ کارت حس‌وحال</small></div></div>
<p class="demo-hint">کارهای شخصی خصوصی می‌مانند؛ نمایش جزئیات رویدادها انتخاب خودت است.</p>
</section>
<small class="preview-note" id="demo-status" role="status">این پیش‌نمایش با دادهٔ نمونه کار می‌کند؛ برنامه‌ای ذخیره و پیامی ارسال نمی‌شود.</small>
</section></main>
<section class="features" aria-label="امکانات روز">
<div><h2>تقویم شمسی و میلادی</h2><p>روزها، کارها و مناسبت‌های مهمت را کنار هم ببین.</p></div>
<div><h2>شخصی و دونفره</h2><p>فضای شخصی خودت را داشته باش و با دعوت به هم وصل شوید.</p></div>
<div><h2>یادآوری در تلگرام</h2><p>با اتصال ربات، برنامه‌ها و کارهایت را به‌موقع یادآوری کن.</p></div>
</section><footer class="hero-footer"><a class="button primary" href="/account?mode=register">تقویم خودت را بساز</a><p>حساب داری؟ <a href="/account?mode=login">وارد روز شو</a></p></footer>
</div><script src="/welcome-preview.js" defer></script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
}



export const welcomePreviewScript="\nconst byId=id=>document.getElementById(id);\nfor(const button of document.querySelectorAll('[data-view]')){\n button.addEventListener('click',()=>{\n  for(const tab of document.querySelectorAll('[data-view]'))tab.setAttribute('aria-pressed',String(tab===button));\n  for(const view of ['day','tasks','couple'])byId('demo-'+view).hidden=view!==button.dataset.view;\n });\n}\nconst weekdays=['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'];\nconst examples=[['ورزش صبحگاهی','خرید هفته'],['مرور یادداشت‌ها','وقت آزاد'],['وقتی برای یادگیری','قدم‌زدن با هم'],['تمرین زبان','تماس با یک دوست'],['انجام پروژه','استراحت'],['کارهای عقب‌افتاده','یک قرار دونفره'],['صبح آرام','گردش آخر هفته']];\nfunction addEvent(title,detail){\n const row=document.createElement('div');row.className='event';\n const content=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');\n name.textContent=title;meta.textContent=detail;content.append(name,meta);row.append(content);byId('demo-events').append(row);\n}\nfor(const button of document.querySelectorAll('[data-day]')){\n button.addEventListener('click',()=>{\n  for(const day of document.querySelectorAll('[data-day]'))day.setAttribute('aria-pressed',String(day===button));\n  const index=Number(button.dataset.day);\n  byId('day-title').textContent='برنامهٔ '+weekdays[index];\n  byId('demo-events').replaceChildren();\n  for(const [position,title] of examples[index].entries())addEvent(title,position?'۱۸:۰۰ تا ۱۹:۰۰ · نمونه':'۱۰:۰۰ تا ۱۱:۳۰ · نمونه');\n });\n}\nbyId('demo-add').addEventListener('submit',event=>{\n event.preventDefault();\n const input=byId('demo-title'),title=input.value.trim();if(!title){byId('demo-status').textContent='ابتدا عنوان یک برنامهٔ نمونه بنویس.';input.focus();return}\n if(byId('demo-events').children.length>=5)byId('demo-events').lastElementChild.remove();\n addEvent(title,'رویداد آزمایشی · فقط در همین پیش‌نمایش');\n input.value='';byId('demo-status').textContent='رویداد به پیش‌نمایش اضافه شد. برای نگه‌داشتن برنامه‌های واقعی، حساب بساز.';\n});\n";
