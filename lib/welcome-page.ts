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
</style></head><body><div class="shell">
<header><a href="/" class="brand" aria-label="صفحهٔ نخست روز"><img src="/favicon.svg" alt="">روز</a><a class="login" href="/account?mode=login">ورود</a></header>
<main><section><h1>برای روزهای خودت.<br><span>برای وقت‌های دونفره.</span></h1>
<p class="intro">برنامه‌ها و کارهایت را یک‌جا نگه دار. هر وقت خواستی، با یک لینک دعوت پارتنرت را به روز وصل کن.</p>
<div class="actions"><a class="button primary" href="/account?mode=register">ساخت حساب</a><a class="button" href="/account?mode=login">ورود به حساب</a></div>
<p class="note">برای شروع، داشتن پارتنر لازم نیست.</p></section>
<section class="preview" aria-label="پیش‌نمایش نمونهٔ تقویم روز">
<div class="preview-head"><strong>برنامهٔ امروز</strong><span>یک روز با ریتم خودت</span></div>
<div class="week" aria-label="روزهای هفته"><span>ش</span><span>ی</span><span>د</span><span>س</span><span>چ</span><span>پ</span><span>ج</span></div>
<div class="event"><div><strong>وقتی برای یادگیری</strong><small>۱۰:۰۰ تا ۱۱:۳۰ · شخصی</small></div></div>
<div class="event"><div><strong>قدم‌زدن با هم</strong><small>۱۸:۰۰ تا ۱۹:۰۰ · دونفره</small></div></div>
<small class="preview-note">برنامه‌های نمایشی برای آشنایی با روز</small></section></main>
<section class="features" aria-label="امکانات روز">
<div><h2>تقویم شمسی و میلادی</h2><p>روزها، کارها و مناسبت‌های مهمت را کنار هم ببین.</p></div>
<div><h2>شخصی و دونفره</h2><p>فضای شخصی خودت را داشته باش و با دعوت به هم وصل شوید.</p></div>
<div><h2>یادآوری در تلگرام</h2><p>با اتصال ربات، برنامه‌ها و کارهایت را به‌موقع یادآوری کن.</p></div>
</section><footer>روز، به وقت زندگی تو.</footer>
</div></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
}

