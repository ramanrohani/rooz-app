// These generic replies do not reveal whether an account exists. User-entered names are never translated.
const accountReplyTranslations:Readonly<Record<string,string>> = {
  "درخواست نامعتبر": "Invalid request.",
  "دوباره وارد حساب شو.": "Please sign in again.",
  "کمی بعد دوباره تلاش کن.": "Please try again later.",
  "احراز هویت موقتاً آماده نیست.": "Sign-in is temporarily unavailable.",
  "ایمیل را درست وارد کن.": "Enter a valid email address.",
  "رمز باید ۱۲ تا ۱۲۸ کاراکتر باشد.": "Use a password between 12 and 128 characters.",
  "تاریخ تولد میلادی معتبر وارد کن. برای ثبت‌نام باید حداقل ۱۸ سال داشته باشی.": "Choose a valid birth date. You must be at least 18 to sign up.",
  "یک گزینه برای جنسیت انتخاب کن؛ در صورت تمایل می‌توانی اعلام نکنی.": "Choose a gender option. You can select Prefer not to say.",
  "ارسال ایمیل تنظیم نشده است.": "Email delivery is not available in this environment.",
  "ارسال ایمیل هنوز در این محیط تنظیم نشده است.": "Email delivery is not available in this environment.",
  "برای دریافت کد تازه کمی بعد تلاش کن.": "Wait a little before requesting another code.",
  "برای ارسال مجدد کد یک دقیقه صبر کن.": "Wait one minute before requesting another code.",
  "اگر ایمیل قابل ثبت‌نام باشد، کد ارسال می‌شود.": "If this email is eligible, a verification code will be sent.",
  "کد شش‌رقمی را بررسی کن.": "Check the six-digit verification code.",
  "ایمیل تأیید شد.": "Your email has been verified.",
  "کد اشتباه، منقضی یا بیش از حد استفاده شده است.": "The code is incorrect, expired or has been used too many times.",
  "اطلاعات حساب را بررسی کن.": "Check your account details.",
  "تکرار رمز عبور یکسان نیست.": "The passwords do not match.",
  "ترجیح ترکر را بررسی کن.": "Check your tracker preference.",
  "تأیید ایمیل منقضی شده است.": "Email verification has expired.",
  "ساخت حساب انجام نشد؛ ایمیل یا کد را دوباره بررسی کن.": "The account could not be created. Check your email and code.",
  "حساب ساخته شد.": "Account created.",
  "اگر حساب واجد شرایط باشد، ایمیل ارسال می‌شود.": "If the account is eligible, an email will be sent.",
  "نام نمایشی را وارد کن.": "Enter your display name.",
  "لینک نامعتبر است.": "This link is invalid.",
  "انجام شد؛ وارد حساب شو.": "Done. Sign in to continue.",
  "لینک منقضی یا استفاده شده است.": "This link has expired or has already been used.",
  "ایمیل یا رمز معتبر نیست یا حساب تأیید نشده است.": "The email or password is incorrect, or the account has not been verified.",
  "مسیر نامعتبر": "Invalid request.",
  "درخواست بزرگ است.": "The request is too large.",
  "بدنهٔ درخواست لازم است.": "The request is incomplete.",
  "JSON نامعتبر است.": "Invalid request."
};
export function accountPage(mode='login',language:'en'|'fa'='fa'){
 const english=language==='en';
 const copy=(fa:string,en:string)=>english?en:fa;
 const localeArg=english?'&amp;lang=en':'';
 const wizard=mode==='register';
 const eyeOpen='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
 const mailIcon='<svg class="field-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';
 const lockIcon='<svg class="field-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
 const userIcon='<svg class="field-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>';
 const brandIcon='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="3"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/></svg>';
 const shieldIcon='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>';

 const showcase=`<aside class="auth-showcase" aria-hidden="true">
  <div class="showcase-head">
   <span class="showcase-pill"><i></i>${copy("فضای آرامِ برنامه‌ریزی و باهم‌بودن","A quiet space for your plans and shared time")}</span>
   <p class="showcase-lead">${copy("تقویم هفتگی، خط زمان روزانه، اهداف هوشمند و زمان آزاد مشترک در یک نگاه.","Your week, daily timeline, goals and shared free time at a glance.")}</p>
  </div>
  <div class="showcase-stage">
   <article class="glass-tile sc-week">
    <div class="sc-card-top">
     <strong>${copy("تقویم هفتگی","Weekly calendar")}</strong>
     <span>${copy("آذر ۱۴۰۵","Azar 1405")}</span>
    </div>
    <div class="sc-week-strip">
     <div class="sc-day"><span>${copy("ش","Sat")}</span><b>${copy("۱۰","10")}</b><i class="dot-g"></i></div>
     <div class="sc-day"><span>${copy("ی","Sun")}</span><b>${copy("۱۱","11")}</b><i class="dot-p"></i></div>
     <div class="sc-day is-selected"><span>${copy("د","Mon")}</span><b>${copy("۱۲","12")}</b><i class="dot-dark"></i></div>
     <div class="sc-day"><span>${copy("س","Tue")}</span><b>${copy("۱۳","13")}</b><i class="dot-g"></i></div>
     <div class="sc-day"><span>${copy("چ","Wed")}</span><b>${copy("۱۴","14")}</b><i class="dot-a"></i></div>
     <div class="sc-day"><span>${copy("پ","Thu")}</span><b>${copy("۱۵","15")}</b><i class="dot-p"></i></div>
     <div class="sc-day"><span>${copy("ج","Fri")}</span><b>${copy("۱۶","16")}</b><i></i></div>
    </div>
   </article>

   <article class="glass-tile sc-timeline">
    <div class="sc-card-top">
     <strong>${copy("خط زمان روزانه","Daily timeline")}</strong>
     <span class="sc-free-badge">${copy("۲ ساعت وقت آزاد مشترک","2 hours free together")}</span>
    </div>
    <div class="sc-scale"><span>${copy("۰۹:۰۰","09:00")}</span><span>${copy("۱۳:۰۰","13:00")}</span><span>${copy("۱۷:۳۰","17:30")}</span><span>${copy("۲۲:۰۰","22:00")}</span></div>
    <div class="sc-track">
     <div class="sc-block sc-b1"><span>${copy("جلسه طراحی","Design meeting")}</span></div>
     <div class="sc-block sc-b2"><span>${copy("پارتنر","Partner")}</span></div>
     <div class="sc-block sc-free"><span>${copy("آزاد مشترک","Both free")}</span></div>
     <div class="sc-block sc-b3"><span>${copy("شام","Dinner")}</span></div>
    </div>
   </article>

   <div class="sc-row">
    <article class="glass-tile sc-events">
     <div class="sc-card-top">
      <strong>${copy("برنامه‌های امروز","Today’s plans")}</strong>
      <span>${copy("۲ رویداد","2 events")}</span>
     </div>
     <div class="sc-event">
      <i class="sc-line-g"></i>
      <div><b>${copy("مرور هفتگی شخصی","Weekly review")}</b><small>${copy("۱۰:۳۰ تا ۱۱:۴۵ · شخصی","10:30 to 11:45 · Personal")}</small></div>
      <span class="sc-tag-g">${copy("من","Me")}</span>
     </div>
     <div class="sc-event">
      <i class="sc-line-p"></i>
      <div><b>${copy("شام دونفره در کافه","Dinner at a café")}</b><small>${copy("۲۰:۰۰ تا ۲۱:۳۰ · مشترک","20:00 to 21:30 · Shared")}</small></div>
      <span class="sc-tag-p">${copy("دونفره","Together")}</span>
     </div>
    </article>

    <article class="glass-tile sc-goal">
     <div class="sc-card-top">
      <strong>${copy("هدف هوشمند","Smart goal")}</strong>
      <span class="sc-goal-pct">${copy("۶۸٪","68%")}</span>
     </div>
     <div class="sc-goal-title">${copy("مطالعهٔ شبانه","Evening reading")}</div>
     <small class="sc-goal-meta">${copy("۳ از ۵ جلسه · پیشنهاد امروز ۲۱:۱۵","3 of 5 sessions · Suggested today at 21:15")}</small>
     <div class="sc-bar"><span style="width:68%"></span></div>
    </article>
   </div>
  </div>
 </aside>`;

 const formMarkup=wizard
  ?`<div class="steps" aria-label="${copy("مراحل ثبت‌نام","Registration steps")}"><i class="on"></i><i></i><i></i></div>
    <p id="wizard-hint" class="auth-sub">${copy("ایمیلت را وارد کن تا کد تأیید ۶ رقمی برایت بفرستیم.","Enter your email to receive a six-digit code.")}</p>
    <form id="wizard" class="auth-form" method="post" novalidate>
     <label id="email-step" class="field-group">
      <span class="field-label">${copy("ایمیل","Email")}</span>
      <div class="field-shell">${mailIcon}<input id="signup-email" name="email" type="email" required maxlength="254" autocomplete="email" inputmode="email" enterkeyhint="next" placeholder="you@example.com" dir="ltr"></div>
     </label>
     <label id="code-step" class="field-group step-anim" hidden>
      <span class="field-label">${copy("کد تأیید شش‌رقمی","Six-digit verification code")}</span>
      <div class="field-shell otp-shell"><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" enterkeyhint="next" placeholder="••••••" dir="ltr"></div>
     </label>
     <div id="profile-step" class="step-anim" hidden>
      <label class="field-group">
       <span class="field-label">${copy("نام نمایشی","Display name")}</span>
       <div class="field-shell">${userIcon}<input id="signup-name" name="name" maxlength="40" autocomplete="name" enterkeyhint="next" placeholder="${copy("نامی که در روزاما دیده می‌شود","The name others see on Roozama")}"></div>
      </label>
      <fieldset id="birth-picker" class="field-group birth-picker" aria-describedby="birth-help">
       <legend class="field-label">${copy("تاریخ تولد","Birth date")} <small class="field-hint">${copy("(حداقل ۱۸ سال)","(age 18 or over)")}</small></legend>
       <div class="birth-calendars" role="group" aria-label="${copy("نوع تقویم تاریخ تولد","Birth date calendar")}">
        <button type="button" data-birth-calendar="persian" aria-pressed="true">${copy("شمسی","Persian")}</button>
        <button type="button" data-birth-calendar="gregory" aria-pressed="false">${copy("میلادی","Gregorian")}</button>
       </div>
       <div class="birth-wheels">
        <div class="birth-column"><span id="birth-day-label">${copy("روز","Day")}</span><div class="birth-wheel-frame"><div id="birth-day" class="birth-wheel" role="listbox" tabindex="0" aria-labelledby="birth-day-label" aria-required="true"></div></div></div>
        <div class="birth-column"><span id="birth-month-label">${copy("ماه","Month")}</span><div class="birth-wheel-frame"><div id="birth-month" class="birth-wheel" role="listbox" tabindex="0" aria-labelledby="birth-month-label" aria-required="true"></div></div></div>
        <div class="birth-column"><span id="birth-year-label">${copy("سال","Year")}</span><div class="birth-wheel-frame"><div id="birth-year" class="birth-wheel" role="listbox" tabindex="0" aria-labelledby="birth-year-label" aria-required="true"></div></div></div>
       </div>
       <input id="signup-birth" name="birthDate" type="hidden" value="">
       <small id="birth-help" class="field-hint">${copy("روز، ماه و سال را با کشیدن چرخ‌ها، لمس گزینه یا کلیدهای جهت‌دار انتخاب کن. فقط برای بررسی سن استفاده می‌شود و در حساب ذخیره نمی‌شود.","Scroll, tap a row or use the arrow keys to choose day, month and year. Your birth date is used only to check your age and is not saved to your account.")}</small>
       <output id="birth-selection" class="birth-selection" aria-live="polite"></output>
      </fieldset>
      <label class="field-group" for="signup-gender">
       <span class="field-label">${copy("جنسیت در پروفایل","Profile gender")} <small class="field-hint">${copy("(انتخاب یک گزینه الزامی است)","(choose one option)")}</small></span>
       <div class="field-shell"><select id="signup-gender" name="gender" required aria-describedby="signup-gender-help">
        <option value="" selected disabled>${copy("انتخاب کن","Choose an option")}</option>
        <option value="female">${copy("زن","Woman")}</option>
        <option value="male">${copy("مرد","Man")}</option>
        <option value="other">${copy("سایر","Other")}</option>
        <option value="undisclosed">${copy("ترجیح می‌دهم نگویم","Prefer not to say")}</option>
       </select></div>
       <small id="signup-gender-help" class="field-hint">${copy("لازم نیست جنسیتت را اعلام کنی. فعال‌کردن ردیاب چرخه و رضایت پردازش اطلاعات آن جداگانه و اختیاری است.","You can choose not to disclose your gender. Cycle tracking and consent to process cycle data are separate and optional.")}</small>
      </label>
      <label class="field-group" for="signup-password">
       <span class="field-label">${copy("رمز عبور","Password")} <small class="field-hint">${copy("(حداقل ۱۲ نویسه)","(at least 12 characters)")}</small></span>
       <div class="pw-field field-shell">${lockIcon}<input id="signup-password" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" enterkeyhint="next" placeholder="••••••••••••" dir="ltr"><button class="pw-toggle" type="button" data-toggle-for="signup-password" aria-label="${copy("نمایش رمز","Show password")}" aria-pressed="false">${eyeOpen}</button></div>
      </label>
      <label class="field-group" for="signup-confirm">
       <span class="field-label">${copy("تکرار رمز عبور","Confirm password")}</span>
       <div class="pw-field field-shell">${lockIcon}<input id="signup-confirm" name="confirmPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" enterkeyhint="done" placeholder="••••••••••••" dir="ltr"><button class="pw-toggle" type="button" data-toggle-for="signup-confirm" aria-label="${copy("نمایش رمز","Show password")}" aria-pressed="false">${eyeOpen}</button></div>
      </label>
     </div>
     <div class="actions">
      <button id="back" class="btn-secondary" type="button" hidden>${copy("بازگشت","Back")}</button>
      <button id="wizard-submit" class="btn-primary" type="submit">${copy("ارسال کد","Send code")}</button>
     </div>
     <button id="resend-code" class="btn-ghost" type="button" hidden>${copy("ارسال مجدد کد تأیید","Resend verification code")}</button>
    </form>`
  :`<p id="subhead" class="auth-sub"></p>
    <form id="form" class="auth-form" method="post" novalidate>
     <div id="email-label" class="field-group">
      <label class="field-label" for="email">${copy("ایمیل","Email")}</label>
      <div class="field-shell">${mailIcon}<input id="email" name="email" type="email" maxlength="254" autocomplete="email" inputmode="email" enterkeyhint="next" placeholder="you@example.com" dir="ltr"></div>
     </div>
     <div id="password-label" class="field-group">
      <div class="label-row">
       <label class="field-label" for="password">${copy("رمز عبور","Password")}</label>
       <a id="inline-forgot" class="inline-link" href="/account?mode=forgot${localeArg}" hidden>${copy("رمزت را فراموش کردی؟","Forgot your password?")}</a>
      </div>
      <div class="pw-field field-shell">${lockIcon}<input id="password" name="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" enterkeyhint="done" placeholder="••••••••••••" dir="ltr"><button id="toggle-password" class="pw-toggle" type="button" aria-label="${copy("نمایش رمز","Show password")}" aria-pressed="false">${eyeOpen}</button></div>
     </div>
     <p id="explain" class="auth-explain"></p>
     ${mode==='invite'?`<div class="actions"><button id="invite-cancel" class="btn-secondary" type="button">${copy("انصراف","Cancel")}</button><button id="submit" class="btn-primary" type="submit" disabled hidden>${copy("پذیرش دعوت","Accept invitation")}</button></div>`:`<button id="submit" class="btn-primary" type="submit">${copy("ادامه","Continue")}</button>`}
    </form>`;

 const css=`
@property --glass-edge-angle{syntax:"<angle>";inherits:false;initial-value:0deg}
:root{
 color-scheme:dark;
 --bg:#0B100D;
 --bg-secondary:#101B14;
 --panel:#17251C;
 --elevated:#1A2B20;
 --forest-shadow:#294D35;
 --ambient-green:#639B70;
 --line:rgba(156,174,160,.14);
 --muted:#9CAEA0;
 --ink:#EDF2E9;
 --accent:#C4E6A1;
 --lavender:#BAA6DA;
 --amber:#D8B578;
 --error:#F3B5A4;
 --glass-surface:rgba(23,37,28,.36);
 --glass-surface-subtle:rgba(23,37,28,.28);
 --glass-well:rgba(11,16,13,.58);
 --glass-edge-outer:rgba(156,174,160,.12);
 --glass-edge-top:rgba(196,230,161,.26);
 --glass-edge-side:rgba(196,230,161,.12);
 --glass-edge-bottom:rgba(6,11,8,.72);
 --glass-rim-top:rgba(237,242,233,.18);
 --glass-rim-side:rgba(196,230,161,.08);
 --glass-rim-bottom:rgba(4,8,6,.56);
 --glass-sheen:linear-gradient(150deg,rgba(196,230,161,.055) 0%,rgba(237,242,233,.024) 26%,rgba(16,27,20,.10) 56%,rgba(11,16,13,.24) 100%);
 --glass-spec-a:rgba(99,155,112,.38);
 --glass-spec-peak:rgba(237,242,233,.66);
 --glass-spec-b:rgba(196,230,161,.34);
 --glass-shadow-card:0 2px 6px rgba(2,6,4,.46),0 28px 70px -18px rgba(2,6,4,.86);
 --glass-shadow-tile:0 2px 5px rgba(2,6,4,.38),0 20px 48px -16px rgba(2,6,4,.78);
 --glass-shadow-tile-deep:0 3px 8px rgba(2,6,4,.44),0 26px 58px -18px rgba(2,6,4,.84);
}
:root[data-theme=light]{
 color-scheme:light;
 --bg:#edf2ef;
 --panel:#ffffff;
 --elevated:#e6ede8;
 --line:#cbd5cf;
 --muted:#50645b;
 --ink:#192820;
 --accent:#24664d;
 --lavender:#684d83;
 --amber:#9a732a;
 --error:#9c3b27;
 --glass-surface:rgba(255,255,255,.62);
 --glass-surface-subtle:rgba(255,255,255,.48);
 --glass-well:rgba(255,255,255,.52);
 --glass-edge-outer:rgba(25,40,32,.09);
 --glass-edge-top:rgba(255,255,255,.94);
 --glass-edge-side:rgba(255,255,255,.68);
 --glass-edge-bottom:rgba(25,40,32,.11);
 --glass-rim-top:rgba(255,255,255,.96);
 --glass-rim-side:rgba(255,255,255,.56);
 --glass-rim-bottom:rgba(25,40,32,.06);
 --glass-sheen:linear-gradient(142deg,rgba(255,255,255,.66) 0%,rgba(255,255,255,.16) 36%,transparent 64%,color-mix(in srgb,var(--accent) 5%,transparent) 100%);
 --glass-spec-a:color-mix(in srgb,var(--accent) 28%,transparent);
 --glass-spec-peak:rgba(255,255,255,.96);
 --glass-spec-b:color-mix(in srgb,var(--lavender) 20%,transparent);
 --glass-shadow-card:0 2px 6px rgba(20,38,30,.05),0 22px 54px -14px rgba(20,38,30,.15);
 --glass-shadow-tile:0 2px 5px rgba(20,38,30,.04),0 12px 30px -10px rgba(20,38,30,.12);
}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;overflow-x:clip}
body{
 margin:0;min-height:100dvh;
 background-color:var(--bg);
 background-image:
  radial-gradient(ellipse 84% 84% at 50% 50%,transparent 48%,rgba(4,7,5,.72) 100%),
  radial-gradient(ellipse 52% 42% at 80% 18%,rgba(99,155,112,.15),transparent 62%),
  radial-gradient(ellipse 56% 48% at 18% 76%,rgba(41,77,53,.34),transparent 66%),
  radial-gradient(ellipse 46% 38% at 48% 42%,rgba(16,27,20,.62),transparent 74%);
 color:var(--ink);
 font:14px/1.75 'Vazirmatn',system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;
 -webkit-font-smoothing:antialiased;
 overflow-x:clip;
 transition:opacity .28s ease;
}
body.auth-exiting{opacity:0;transform:scale(.992);transition:opacity .28s ease,transform .28s ease}
.auth-ambient{
 position:fixed;inset:-8%;z-index:0;pointer-events:none;
 background:
  radial-gradient(ellipse 40% 34% at 74% 24%,rgba(99,155,112,.14),transparent 64%),
  radial-gradient(ellipse 44% 38% at 24% 68%,rgba(41,77,53,.32),transparent 66%),
  radial-gradient(ellipse 30% 26% at 54% 82%,rgba(196,230,161,.05),transparent 68%);
 opacity:.82;will-change:transform;
 animation:auth-ambient-drift 30s ease-in-out infinite alternate;
}
main.auth-shell{
 position:relative;z-index:1;
 width:min(1220px,100%);min-height:100dvh;margin:0 auto;
 padding:max(28px,env(safe-area-inset-top)) clamp(16px,4vw,44px) max(28px,env(safe-area-inset-bottom));
 display:grid;
 grid-template-columns:minmax(400px,468px) minmax(0,1fr);
 align-items:center;
 gap:clamp(28px,4.5vw,68px);
}
.auth-column{min-width:0;width:100%;display:flex;flex-direction:column;align-items:stretch}
.auth-card{
 position:relative;isolation:isolate;width:100%;
 background-color:var(--glass-surface);
 background-image:var(--glass-sheen);
 border:1px solid var(--glass-edge-outer);
 border-top-color:var(--glass-edge-top);
 border-inline-start-color:var(--glass-edge-side);
 border-inline-end-color:var(--glass-edge-side);
 border-bottom-color:var(--glass-edge-bottom);
 border-radius:28px;
 padding:clamp(24px,3.2vw,34px);
 box-shadow:
  inset 0 1px 0 var(--glass-rim-top),
  inset 1px 0 0 var(--glass-rim-side),
  inset 0 -1px 0 var(--glass-rim-bottom),
  var(--glass-shadow-card);
 transition:box-shadow .25s ease;
}
.auth-card::before{
 content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
 background:
  radial-gradient(ellipse 76% 32% at 26% 0%,rgba(196,230,161,.11),transparent 64%),
  linear-gradient(180deg,rgba(237,242,233,.04) 0%,transparent 22%);
 opacity:.9;
}
.auth-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:22px}
.auth-brand{display:inline-flex;align-items:center;gap:11px;color:var(--ink);text-decoration:none}
.auth-brand:hover{text-decoration:none}
.brand-mark{
 width:42px;height:42px;border-radius:13px;flex-shrink:0;
 display:grid;place-items:center;
 background-color:var(--accent);
 background-image:linear-gradient(155deg,rgba(255,255,255,.28) 0%,rgba(255,255,255,.04) 46%,rgba(16,27,20,.14) 100%);
 color:var(--bg);
 border:1px solid rgba(237,242,233,.36);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.48),0 6px 16px -8px rgba(4,10,6,.7);
}
:root[data-theme=light] .brand-mark{color:#fff}
.brand-text{display:flex;flex-direction:column;line-height:1.1}
.brand-text strong{font-size:21px;font-weight:800;letter-spacing:-.02em}
.brand-text small{font:600 9px/1.2 Arial,sans-serif;letter-spacing:.22em;color:var(--muted);margin-top:4px}
.mode-tabs{
 display:grid;grid-template-columns:1fr 1fr;gap:4px;
 padding:4px;margin-bottom:22px;border-radius:14px;
 background:var(--glass-well);
 border:1px solid var(--glass-edge-outer);
 box-shadow:inset 0 1px 2px rgba(0,0,0,.14);
}
.mode-tabs a{
 text-align:center;padding:8px 10px;border-radius:10px;
 font-size:13px;font-weight:600;color:var(--muted);text-decoration:none;
 transition:background-color .2s,color .2s,box-shadow .2s;
}
.mode-tabs a:hover{color:var(--ink);text-decoration:none}
.mode-tabs a[aria-current=page]{
 color:var(--ink);
 background:rgba(41,77,53,.48);
 border:1px solid rgba(196,230,161,.22);
 box-shadow:inset 0 1px 0 rgba(237,242,233,.16),0 4px 12px -6px rgba(2,6,4,.65);
}
:root[data-theme=light] .mode-tabs a[aria-current=page]{color:var(--accent);background:rgba(255,255,255,.86)}
h1#heading{margin:0;font-size:clamp(22px,2.4vw,26px);font-weight:750;line-height:1.4;letter-spacing:-.02em}
.auth-sub{margin:6px 0 18px;font-size:13px;line-height:1.8;color:var(--muted)}
.auth-explain{margin:0 0 14px;font-size:12.5px;line-height:1.85;color:var(--muted)}
.auth-explain:empty{display:none}
.steps{display:flex;gap:7px;margin:14px 0 14px}
.steps i{height:4px;flex:1;border-radius:999px;background:color-mix(in srgb,var(--ink) 12%,transparent);transition:background-color .28s ease}
.steps i.on{background:var(--accent);box-shadow:0 0 10px color-mix(in srgb,var(--accent) 32%,transparent)}
.auth-form,#profile-step{display:flex;flex-direction:column;gap:14px}
.field-group{display:block;margin:0}
.label-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.field-label{display:block;font-size:12.5px;font-weight:600;color:var(--ink);margin-bottom:6px}
.label-row .field-label{margin-bottom:0}
.field-hint{font-weight:400;font-size:11px;color:var(--muted)}
/* Birth-date wheels use native scrolling and snap to the central 44px row. */
.birth-picker{border:0;padding:0;min-width:0;--birth-row:44px}
.birth-picker legend{padding:0}
.birth-calendars{display:flex;gap:6px;margin:0 0 9px}
.birth-calendars button{flex:1;min-height:38px;border:1px solid var(--line);border-radius:10px;background:var(--glass-well);font:inherit;font-size:12px;color:var(--muted);cursor:pointer}
.birth-calendars button[aria-pressed=true]{color:var(--ink);border-color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,var(--glass-well))}
.birth-wheels{display:grid;grid-template-columns:minmax(0,.82fr) minmax(0,1.45fr) minmax(0,1fr);gap:6px;margin-bottom:7px}
.birth-column{min-width:0;text-align:center;color:var(--muted);font-size:11px}
.birth-column>span{display:block;margin-bottom:4px}
.birth-wheel-frame{position:relative;min-width:0;background:var(--glass-well);border-radius:12px;border:1px solid var(--line);overflow:hidden}
.birth-wheel-frame:focus-within{border-color:var(--accent);outline:2px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:1px}
.birth-wheel-frame::before{content:"";position:absolute;inset-inline:2px;top:var(--birth-row);height:var(--birth-row);border-radius:8px;border-block:1px solid color-mix(in srgb,var(--accent) 40%,transparent);background:color-mix(in srgb,var(--accent) 12%,transparent);pointer-events:none}
.birth-wheel{height:calc(3 * var(--birth-row));overflow-y:auto;overflow-x:hidden;scroll-snap-type:y mandatory;overscroll-behavior-y:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch;scrollbar-width:none;outline:none;position:relative}
.birth-wheel::-webkit-scrollbar{display:none}
.birth-wheel [role=option],.birth-wheel .birth-spacer{height:var(--birth-row);box-sizing:border-box}
.birth-wheel [role=option]{scroll-snap-align:center;display:flex;align-items:center;justify-content:center;padding:0 3px;white-space:nowrap;overflow:hidden;line-height:1.2;cursor:pointer;font-size:13px;color:var(--muted)}
.birth-wheel [role=option][aria-selected=true]{color:var(--ink);font-weight:700}
.birth-wheel [role=option][data-value=""]{font-size:11px}
.birth-wheel[aria-invalid=true]{outline:1px solid var(--error);outline-offset:-2px}
.birth-selection{display:block;color:var(--accent);font-size:12px;line-height:1.8;min-height:1.8em;margin-top:4px}
.inline-link{font-size:12px;color:var(--accent);text-decoration:none;white-space:nowrap}
.inline-link:hover{text-decoration:underline;text-underline-offset:4px}
.field-shell{
 position:relative;display:flex;align-items:center;gap:8px;
 background:var(--glass-well);
 border:1px solid rgba(156,174,160,.15);
 border-radius:13px;padding:0 12px;min-height:48px;
 box-shadow:inset 0 2px 4px rgba(3,7,5,.48),inset 0 -1px 0 rgba(196,230,161,.08);
 transition:border-color .2s ease,box-shadow .2s ease,background-color .2s ease;
}
.field-shell:focus-within{
 background:rgba(16,27,20,.76);
 border-color:rgba(196,230,161,.54);
 box-shadow:inset 0 2px 4px rgba(3,7,5,.36),0 0 0 3px rgba(196,230,161,.12);
}
.field-icon{color:var(--muted);flex-shrink:0;transition:color .2s ease}
.field-shell:focus-within .field-icon{color:var(--accent)}
.field-shell input,.field-shell select{
 width:100%;min-width:0;flex:1;
 border:0;outline:0;background:transparent;color:var(--ink);
 font:inherit;font-size:16px;padding:11px 0;margin:0;
}
.field-shell input::placeholder{color:color-mix(in srgb,var(--muted) 68%,transparent);font-size:13px}
.pw-field{padding-inline-end:6px}
.pw-toggle{
 width:38px;height:38px;min-width:38px;min-height:38px;flex-shrink:0;
 border:0;border-radius:10px;padding:0;margin:0;
 background:transparent;color:var(--muted);
 display:grid;place-items:center;cursor:pointer;
 transition:background-color .18s,color .18s;
}
.pw-toggle:hover:not(:disabled){background:color-mix(in srgb,var(--ink) 8%,transparent);color:var(--ink)}
.otp-shell{padding:0 14px}
#code{letter-spacing:.45em;text-align:center;font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}
.btn-primary{
 position:relative;width:100%;min-height:48px;
 display:inline-flex;align-items:center;justify-content:center;gap:9px;
 padding:12px 18px;margin-top:4px;border-radius:14px;
 border:1px solid rgba(237,242,233,.36);
 border-bottom-color:rgba(41,77,53,.55);
 background-color:rgba(196,230,161,.94);
 background-image:linear-gradient(162deg,rgba(255,255,255,.28) 0%,rgba(255,255,255,.03) 44%,rgba(16,27,20,.12) 100%);
 color:#0B100D;font:inherit;font-size:14px;font-weight:750;letter-spacing:-.01em;
 box-shadow:inset 0 1px 0 rgba(255,255,255,.52),inset 0 -1px 0 rgba(16,27,20,.18),0 10px 24px -12px rgba(2,6,4,.78);
 cursor:pointer;touch-action:manipulation;
 transition:transform .22s cubic-bezier(.2,1.25,.35,1),filter .18s,box-shadow .22s,opacity .18s;
}
:root[data-theme=light] .btn-primary{color:#fff}
.btn-primary:hover:not(:disabled){filter:brightness(1.04);transform:translateY(-1px)}
.btn-primary:active:not(:disabled){transform:translateY(1px) scale(.985)}
.btn-primary:disabled{opacity:.62;cursor:default;transform:none}
.btn-secondary{
 min-height:48px;padding:12px 16px;border-radius:14px;
 border:1px solid var(--glass-edge-outer);border-top-color:var(--glass-edge-top);
 background:var(--glass-well);color:var(--ink);
 font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;
 transition:background-color .18s,border-color .18s,transform .2s;
}
.btn-secondary:hover:not(:disabled){background:color-mix(in srgb,var(--ink) 8%,var(--glass-well))}
.btn-secondary:active:not(:disabled){transform:scale(.985)}
.btn-ghost{
 width:100%;min-height:42px;padding:9px 14px;border-radius:12px;
 border:1px dashed var(--glass-edge-side);background:transparent;
 color:var(--accent);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;
 transition:background-color .18s,border-color .18s;
}
.btn-ghost:hover:not(:disabled){background:color-mix(in srgb,var(--accent) 10%,transparent);border-color:color-mix(in srgb,var(--accent) 40%,transparent)}
.btn-ghost:disabled{opacity:.5;cursor:default}
.actions{display:flex;gap:10px;align-items:stretch}
.actions .btn-secondary{flex:0 0 auto;min-width:92px}
.actions .btn-primary{flex:1;margin-top:0}
.btn-spinner{
 width:16px;height:16px;border-radius:50%;
 border:2px solid color-mix(in srgb,currentColor 28%,transparent);
 border-top-color:currentColor;
 animation:auth-spin .75s linear infinite;flex-shrink:0;
}
.status-slot{min-height:44px;margin-top:10px;display:flex;align-items:center}
#status{
 margin:0;width:100%;font-size:12.5px;line-height:1.75;
 white-space:pre-wrap;overflow-wrap:anywhere;
 color:var(--accent);border-radius:12px;
 transition:opacity .2s ease,transform .2s ease;
}
#status:not(:empty){
 padding:9px 12px;
 background:color-mix(in srgb,var(--accent) 11%,transparent);
 border:1px solid color-mix(in srgb,var(--accent) 32%,transparent);
 animation:auth-pop .22s ease both;
}
#status.error{
 color:var(--error);
 background:rgba(138,83,67,.16);
 border-color:rgba(243,181,164,.34);
}
#invitation{
 display:block;margin-top:10px;padding:10px 12px;border-radius:12px;
 background:var(--glass-well);border:1px solid var(--glass-edge-outer);
 color:var(--accent);font-size:12px;word-break:break-all;direction:ltr;text-align:left;
}
.auth-nav{
 display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;
 margin-top:18px;padding-top:16px;
 border-top:1px solid var(--glass-edge-outer);
 font-size:12px;
}
.auth-nav a{color:var(--muted);text-decoration:none;transition:color .18s}
.auth-nav a:hover{color:var(--accent);text-decoration:underline;text-underline-offset:5px}
.auth-nav a[aria-current=page]{color:var(--ink);font-weight:700}
.auth-security{
 display:flex;align-items:center;gap:7px;margin-top:14px;
 font-size:11px;color:var(--muted);line-height:1.6;
}
.auth-security svg{color:var(--accent);flex-shrink:0}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.field-shell input:focus-visible,.field-shell select:focus-visible{outline:none}
.step-anim{animation:auth-step-in .26s cubic-bezier(.2,.9,.3,1) both}

/* Left Desktop Product Showcase */
.auth-showcase{min-width:0;display:flex;flex-direction:column;gap:22px;padding:8px 0}
.showcase-head{max-width:490px}
.showcase-pill{
 display:inline-flex;align-items:center;gap:8px;
 padding:6px 13px;border-radius:999px;font-size:11.5px;font-weight:600;
 color:var(--accent);
 background:color-mix(in srgb,var(--accent) 11%,var(--glass-surface-subtle));
 border:1px solid color-mix(in srgb,var(--accent) 26%,var(--glass-edge-outer));
}
.showcase-pill i{width:6px;height:6px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 20%,transparent)}
.showcase-lead{margin:12px 0 0;font-size:14px;line-height:1.9;color:var(--muted)}
.showcase-stage{position:relative;display:grid;gap:18px;padding-inline:4px}
.showcase-stage::before{
 content:"";position:absolute;inset:8% 6% 4% 6%;z-index:0;pointer-events:none;border-radius:36px;
 background:
  radial-gradient(ellipse 68% 54% at 62% 28%,rgba(99,155,112,.16),transparent 68%),
  radial-gradient(ellipse 64% 52% at 32% 76%,rgba(41,77,53,.34),transparent 70%);
 filter:blur(18px);
}
.glass-tile{
 position:relative;z-index:1;
 background-color:var(--glass-surface-subtle);
 background-image:var(--glass-sheen);
 border:1px solid var(--glass-edge-outer);
 border-top-color:var(--glass-edge-top);
 border-inline-start-color:var(--glass-edge-side);
 border-bottom-color:var(--glass-edge-bottom);
 border-radius:22px;padding:18px 20px;
 box-shadow:inset 0 1px 0 var(--glass-rim-top),inset 0 -1px 0 var(--glass-rim-bottom),var(--glass-shadow-tile);
 will-change:transform;
}
.sc-week{animation:sc-float-a 11s ease-in-out infinite alternate;box-shadow:inset 0 1px 0 var(--glass-rim-top),inset 0 -1px 0 var(--glass-rim-bottom),var(--glass-shadow-tile-deep)}
.sc-timeline{animation:sc-float-b 13s ease-in-out infinite alternate;margin-inline-start:12px}
.sc-events{animation:sc-float-c 12s ease-in-out infinite alternate;box-shadow:inset 0 1px 0 var(--glass-rim-top),inset 0 -1px 0 var(--glass-rim-bottom),var(--glass-shadow-tile-deep)}
.sc-goal{animation:sc-float-d 14s ease-in-out infinite alternate;margin-top:8px}
.sc-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:13px;font-size:12px}
.sc-card-top strong{font-size:13px;font-weight:700;color:var(--ink)}
.sc-card-top span{font-size:11px;color:var(--muted)}
.sc-week-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px}
.sc-day{
 display:flex;flex-direction:column;align-items:center;gap:4px;
 padding:9px 4px 8px;border-radius:13px;
 background:var(--glass-well);border:1px solid var(--glass-edge-outer);
}
.sc-day span{font-size:10px;color:var(--muted)}
.sc-day b{font-size:15px;font-weight:600;line-height:1.2}
.sc-day i{width:4px;height:4px;border-radius:50%;background:transparent}
.sc-day i.dot-g{background:var(--accent)}
.sc-day i.dot-p{background:var(--lavender)}
.sc-day i.dot-a{background:var(--amber)}
.sc-day i.dot-dark{background:var(--bg)}
.sc-day.is-selected{
 background-color:rgba(196,230,161,.94);
 background-image:linear-gradient(155deg,rgba(255,255,255,.28),transparent 62%);
 border-color:rgba(237,242,233,.36);
 color:#0B100D;
 box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 8px 18px -10px rgba(2,6,4,.75);
}
:root[data-theme=light] .sc-day.is-selected{color:#fff}
.sc-day.is-selected span{color:inherit;opacity:.85}
.sc-free-badge{
 padding:3px 9px;border-radius:999px;font-size:10.5px!important;font-weight:600;
 color:var(--accent)!important;
 background:color-mix(in srgb,var(--accent) 14%,transparent);
 border:1px solid color-mix(in srgb,var(--accent) 30%,transparent);
}
.sc-scale{display:flex;justify-content:space-between;font:10px Arial,sans-serif;color:var(--muted);margin-bottom:7px}
.sc-track{
 position:relative;height:40px;border-radius:12px;overflow:hidden;
 background:var(--glass-well);border:1px solid var(--glass-edge-outer);
 display:grid;grid-template-columns:24% 20% 34% 22%;gap:3px;padding:4px;
}
.sc-block{
 border-radius:8px;display:flex;align-items:center;justify-content:center;
 font-size:10px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 5px;
}
.sc-b1{background:color-mix(in srgb,var(--elevated) 85%,var(--accent));color:var(--ink)}
.sc-b2{background:color-mix(in srgb,var(--lavender) 36%,var(--elevated));color:var(--ink)}
.sc-free{
 background:color-mix(in srgb,var(--accent) 22%,transparent);
 border:1px dashed color-mix(in srgb,var(--accent) 56%,transparent);
 color:var(--accent);
}
.sc-b3{background:color-mix(in srgb,var(--lavender) 52%,var(--panel));color:var(--ink)}
.sc-row{display:grid;grid-template-columns:1.22fr .9fr;gap:14px}
.sc-event{
 display:flex;align-items:center;gap:10px;
 padding:9px 10px;border-radius:13px;
 background:var(--glass-well);border:1px solid var(--glass-edge-outer);
}
.sc-event+.sc-event{margin-top:8px}
.sc-event>i{width:3px;height:28px;border-radius:3px;flex-shrink:0}
.sc-line-g{background:var(--accent)}
.sc-line-p{background:var(--lavender)}
.sc-event>div{min-width:0;flex:1}
.sc-event b{display:block;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sc-event small{display:block;font-size:10px;color:var(--muted)}
.sc-tag-g,.sc-tag-p{
 font-size:10px;font-weight:600;padding:3px 8px;border-radius:8px;flex-shrink:0;
}
.sc-tag-g{background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)}
.sc-tag-p{background:color-mix(in srgb,var(--lavender) 18%,transparent);color:var(--lavender)}
.sc-goal{display:flex;flex-direction:column;justify-content:space-between}
.sc-goal-pct{color:var(--accent)!important;font-weight:700}
.sc-goal-title{font-size:15px;font-weight:700;margin-bottom:4px}
.sc-goal-meta{font-size:11px;color:var(--muted);line-height:1.7}
.sc-bar{height:7px;border-radius:999px;background:var(--glass-well);margin-top:14px;overflow:hidden;border:1px solid var(--glass-edge-outer)}
.sc-bar span{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 68%,white))}

/* GPU-friendly backdrop refraction (guarded — clearer, thinner glass) */
@supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
 :root:not([data-glass-lite=true]) .auth-card{
  backdrop-filter:blur(16px) saturate(145%);
  -webkit-backdrop-filter:blur(16px) saturate(145%);
 }
 :root:not([data-glass-lite=true]) .glass-tile{
  backdrop-filter:blur(14px) saturate(140%);
  -webkit-backdrop-filter:blur(14px) saturate(140%);
 }
}
/* Seamless autonomous rotating specular edge highlight (zero pointer dependency) */
@supports ((-webkit-mask-composite:xor) and (background:conic-gradient(from 0deg,transparent,#fff))){
 :root:not([data-glass-lite=true]) .auth-card::after,
 :root:not([data-glass-lite=true]) .glass-tile::after{
  content:"";position:absolute;inset:0;padding:1px;border-radius:inherit;pointer-events:none;
  background:conic-gradient(from var(--glass-edge-angle),transparent 0deg,transparent 225deg,var(--glass-spec-a) 264deg,var(--glass-spec-peak) 286deg,var(--glass-spec-b) 308deg,transparent 344deg,transparent 360deg);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
  -webkit-mask-composite:xor;mask-composite:exclude;
  opacity:.42;
  animation:glass-edge-travel 22s linear infinite;
 }
 :root:not([data-glass-lite=true]) .sc-week::after{animation-duration:25s;animation-delay:-4s;opacity:.30}
 :root:not([data-glass-lite=true]) .sc-timeline::after{animation-duration:28s;animation-delay:-11s;opacity:.30}
 :root:not([data-glass-lite=true]) .sc-events::after{animation-duration:24s;animation-delay:-17s;opacity:.28}
 :root:not([data-glass-lite=true]) .sc-goal::after{animation-duration:26s;animation-delay:-8s;opacity:.28}
}
@keyframes glass-edge-travel{to{--glass-edge-angle:360deg}}
@keyframes auth-ambient-drift{from{transform:translate3d(-1.6%,1.2%,0) scale(1)}to{transform:translate3d(1.6%,-1.2%,0) scale(1.035)}}
@keyframes sc-float-a{from{transform:translate3d(0,0,0)}to{transform:translate3d(0,-6px,0)}}
@keyframes sc-float-b{from{transform:translate3d(0,0,0)}to{transform:translate3d(0,5px,0)}}
@keyframes sc-float-c{from{transform:translate3d(0,0,0)}to{transform:translate3d(0,-5px,0)}}
@keyframes sc-float-d{from{transform:translate3d(0,0,0)}to{transform:translate3d(0,6px,0)}}
@keyframes auth-spin{to{transform:rotate(360deg)}}
@keyframes auth-step-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
@keyframes auth-pop{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}

/* Tablet & Mobile-first dedicated layout */
@media(max-width:1023px){
 main.auth-shell{
  grid-template-columns:minmax(0,440px);
  justify-content:center;align-content:center;
  padding:max(20px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom));
 }
 .auth-showcase{display:none}
}
@media(max-width:600px){
 main.auth-shell{align-content:center;padding:max(16px,env(safe-area-inset-top)) 14px max(20px,env(safe-area-inset-bottom))}
 .auth-card{border-radius:24px;padding:22px 18px}
 .auth-top{justify-content:center;position:relative;margin-bottom:18px}
 .auth-lang{position:absolute;inset-inline-end:0;top:50%;transform:translateY(-50%)}
 h1#heading{text-align:center;font-size:22px}
 .auth-sub{text-align:center;font-size:12.5px;margin-bottom:16px}
 .auth-nav{justify-content:center;gap:8px 14px}
 .auth-security{justify-content:center;text-align:center}
}
@media(max-width:359px){
 main.auth-shell{padding:12px 10px 18px}
 .auth-card{padding:18px 14px;border-radius:20px}
 .brand-mark{width:36px;height:36px;border-radius:11px}
 .brand-text strong{font-size:18px}
 h1#heading{font-size:20px}
 .actions{flex-direction:column}
 .actions .btn-secondary{width:100%}
}
/* Lightweight fallback & accessibility */
:root[data-glass-lite=true] .auth-ambient{animation:none!important;opacity:.34}
:root[data-glass-lite=true] .auth-card,:root[data-glass-lite=true] .glass-tile{background-color:var(--panel);backdrop-filter:none;-webkit-backdrop-filter:none}
:root[data-glass-lite=true] .auth-card::before,:root[data-glass-lite=true] .auth-card::after,:root[data-glass-lite=true] .glass-tile::after{display:none}
@media(prefers-reduced-transparency:reduce){
 .auth-card,.glass-tile{background-color:var(--panel);backdrop-filter:none;-webkit-backdrop-filter:none}
}
@media(prefers-reduced-motion:reduce){
 *,*::before,*::after{animation:none!important;transition:none!important}
}
`;

 return new Response(`<!doctype html><html lang="${english?'en':'fa'}" dir="${english?'ltr':'rtl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0B100D"><title>${copy("روزاما — حساب کاربری","Roozama | Account")}</title><style>${css}</style></head><body><div class="auth-ambient" aria-hidden="true"></div><main class="auth-shell"><div class="auth-column"><section class="auth-card"><div class="auth-top"><a href="${english?'/?lang=en':'/'}" class="auth-brand" aria-label="${copy("روزاما","Roozama")}"><span class="brand-mark">${brandIcon}</span><span class="brand-text"><strong>${copy("روزاما","Roozama")}</strong><small>ROOZAMA</small></span></a></div><div class="mode-tabs" role="navigation" aria-label="${copy("ورود یا ثبت‌نام","Sign in or create an account")}"><a data-tab="login" href="/account?mode=login${localeArg}">${copy("ورود","Sign in")}</a><a data-tab="register" href="/account?mode=register${localeArg}">${copy("ثبت‌نام","Sign up")}</a></div><h1 id="heading">${copy("حساب کاربری","Your account")}</h1>${formMarkup}<div class="status-slot"><p id="status" role="status" aria-live="polite"></p></div><a id="invitation" hidden></a><nav class="auth-nav" aria-label="${copy("گزینه‌های حساب","Account options")}"><a data-mode="login" href="/account?mode=login${localeArg}">${copy("ورود","Sign in")}</a><a data-mode="register" href="/account?mode=register${localeArg}">${copy("ثبت‌نام","Sign up")}</a><a data-mode="forgot" href="/account?mode=forgot${localeArg}">${copy("بازیابی رمز","Reset password")}</a><a data-mode="resend" href="/account?mode=resend${localeArg}">${copy("ایمیل تأیید","Verify email")}</a><a href="${english?'/?lang=en':'/'}">${copy("بازگشت به معرفی روز","Back to Roozama")}</a></nav><div class="auth-security">${shieldIcon}<span>${copy("نشست امن و خصوصی؛ داده‌های شخصی تو فقط در فضای خودت باقی می‌مانند.","Your session is private. Your personal data stays in your own space.")}</span></div></section></div>${showcase}</main><script src="/multiuser-account.js"></script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

const signupBirthPickerScript=String.raw`
 const birthPicker=(()=>{
  const lang=document.documentElement.lang.startsWith('en')?'en':'fa';
  const locale=lang==='en'?'en-US':'fa-IR';
  const labels=lang==='en'?{day:'Day',month:'Month',year:'Year',choose:'Choose',invalid:'Choose a valid birth date.',age:'You must be at least 18 years old to register.'}:{day:'روز',month:'ماه',year:'سال',choose:'انتخاب',invalid:'تاریخ تولد معتبر انتخاب کن.',age:'برای ثبت‌نام باید حداقل ۱۸ سال داشته باشی.'};
  const fields=['day','month','year'],rowHeight=44,oneDay=86400000;
  const order=['year','month','day'];
  const state={day:'',month:'',year:''},wheels={};
  let calendar=lang==='en'?'gregory':'persian';
  const hidden=get('signup-birth'),preview=get('birth-selection');
  if(lang==='en'){
   get('birth-picker').querySelector('legend').textContent='Birth date (minimum age 18)';
   get('birth-picker').querySelector('.birth-calendars').setAttribute('aria-label','Birth date calendar');
   document.querySelector('[data-birth-calendar=persian]').textContent='Persian';
   document.querySelector('[data-birth-calendar=gregory]').textContent='Gregorian';
   get('birth-help').textContent='Scroll, tap a row, or use the arrow keys to choose day, month and year. Used only to check age; not stored in your account.';
  }
  const formatters={},displayFormatters={};
  const number=new Intl.NumberFormat(locale,{useGrouping:false});
  const parts=(date,cal,zone='UTC')=>{
   const key=cal+'|'+zone;
   formatters[key]??=new Intl.DateTimeFormat('en-US',{calendar:cal,numberingSystem:'latn',timeZone:zone,year:'numeric',month:'numeric',day:'numeric'});
   const values=formatters[key].formatToParts(date);
   return Object.fromEntries(values.filter(p=>fields.includes(p.type)).map(p=>[p.type,Number(p.value)]));
  };
  const ordinal=({year,month,day})=>year*10000+month*100+day;
  const iso=date=>date.toISOString().slice(0,10);
  const dateAt=(cal,year,month,day)=>{
   if(!Number.isInteger(year)||month<1||month>12||day<1||day>31)return null;
   if(cal==='gregory'){
    const date=new Date(Date.UTC(year,month-1,day));
    return ordinal(parts(date,cal))===ordinal({year,month,day})?date:null;
   }
   // The Persian year starts in the Gregorian year year+621. Search calendar
   // days in UTC using the same Intl calendar as Roozama; reject non-existent days.
   const target=ordinal({year,month,day});
   let low=Math.floor(Date.UTC(year+620,0,1)/oneDay),high=Math.floor(Date.UTC(year+623,0,1)/oneDay);
   while(low<=high){
    const middle=Math.floor((low+high)/2),date=new Date(middle*oneDay);
    const value=ordinal(parts(date,cal));
    if(value===target)return date;
    if(value<target)low=middle+1;else high=middle-1;
   }
   return null;
  };
  const today=()=>parts(new Date(),'gregory','Asia/Tehran');
  const utcToday=()=>{const now=today();return new Date(Date.UTC(now.year,now.month-1,now.day))};
  const minDate=new Date('1900-01-01T00:00:00Z');
  const range=(start,end)=>Array.from({length:end-start+1},(_,i)=>String(start+i));
  const monthName=month=>calendar==='persian'?
   (lang==='en'?['Farvardin','Ordibehesht','Khordad','Tir','Mordad','Shahrivar','Mehr','Aban','Azar','Dey','Bahman','Esfand']:['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'])[month-1]:
   new Intl.DateTimeFormat(locale,{calendar:'gregory',timeZone:'UTC',month:'long'}).format(new Date(Date.UTC(2000,month-1,1)));
  for(const field of fields)get('birth-'+field+'-label').textContent=labels[field];
  const days=()=>{
   const month=Number(state.month),year=Number(state.year);
   if(!month)return 31;
   if(calendar==='persian'){
    if(month<=6)return 31;
    if(month<=11)return 30;
    return !year||dateAt(calendar,year,12,30)?30:29;
   }
   return month===2&&!year?29:new Date(Date.UTC(year||2000,month,0)).getUTCDate();
  };
  const years=()=>range(parts(minDate,calendar).year,parts(utcToday(),calendar).year).reverse();
  const selectedDate=()=>fields.every(field=>state[field])?dateAt(calendar,Number(state.year),Number(state.month),Number(state.day)):null;
  const update=()=>{
   const date=selectedDate();
   const valid=date&&date>=minDate&&date<=utcToday();
   hidden.value=valid?iso(date):'';
   displayFormatters[calendar]??=new Intl.DateTimeFormat(locale,{calendar,timeZone:'UTC',dateStyle:'long'});
   const shown=valid?displayFormatters[calendar].format(date):'';
   if(preview.textContent!==shown)preview.textContent=shown;
   for(const wheel of Object.values(wheels))wheel.node.removeAttribute('aria-invalid');
  };
  const limitDays=()=>{
   const values=range(1,days());
   if(state.day&&!values.includes(state.day))state.day='';
   wheels.day.options(values,state.day);
  };
  const changed=(field,value)=>{
   if(state[field]===value)return;
   state[field]=value;
   if(field!=='day')limitDays();
   update();
  };
  function makeWheel(field){
   const node=get('birth-'+field);
   let values=[],index=0,items=[];
   const paint=()=>{
    items.forEach((item,i)=>item.setAttribute('aria-selected',String(i===index)));
    node.setAttribute('aria-activedescendant',items[index].id);
   };
   const align=()=>{if(node.offsetHeight)node.scrollTop=index*rowHeight};
   const choose=(next,scroll=true,notify=true)=>{
    const bounded=Math.max(0,Math.min(values.length-1,next));
    if(index!==bounded){index=bounded;paint();if(notify)changed(field,values[index]);}
    if(scroll)align();
   };
   node.addEventListener('scroll',()=>{
    if(node.offsetHeight)choose(Math.round(node.scrollTop/rowHeight),false);
   },{passive:true});
   node.addEventListener('keydown',event=>{
    const keys={ArrowDown:index+1,ArrowUp:index-1,PageDown:index+10,PageUp:index-10,Home:0,End:values.length-1};
    if(!(event.key in keys))return;
    event.preventDefault();choose(keys[event.key]);
   });
   node.addEventListener('click',event=>{
    const option=event.target.closest('[role=option]');
    if(!option||!node.contains(option))return;
    node.focus({preventScroll:true});choose(Number(option.dataset.index));
   });
   const options=(next,selected)=>{
    const all=['',...next];
    if(values.length===all.length&&values.every((value,i)=>value===all[i])){
     choose(Math.max(0,values.indexOf(selected)),true,false);return;
    }
    values=all;index=Math.max(0,values.indexOf(selected));
    const spacer=()=>{const el=document.createElement('div');el.className='birth-spacer';el.setAttribute('aria-hidden','true');return el};
    items=values.map((value,i)=>{
     const item=document.createElement('div');
     item.id=node.id+'-option-'+i;
     item.setAttribute('role','option');
     item.dataset.index=String(i);item.dataset.value=value;
     item.textContent=value?(field==='month'?monthName(Number(value)):number.format(Number(value))):labels.choose;
     return item;
    });
    node.replaceChildren(spacer(),...items,spacer());paint();align();
   };
   return {node,options,align,sync:()=>{if(node.offsetHeight)choose(Math.round(node.scrollTop/rowHeight),true)}};
  }
  for(const field of fields)wheels[field]=makeWheel(field);
  function populate(){
   wheels.year.options(years(),state.year);
   wheels.month.options(range(1,12),state.month);
   limitDays();
   update();
   for(const button of document.querySelectorAll('[data-birth-calendar]'))button.setAttribute('aria-pressed',String(button.dataset.birthCalendar===calendar));
  }
  populate();
  for(const button of document.querySelectorAll('[data-birth-calendar]'))button.addEventListener('click',()=>{
   const target=button.dataset.birthCalendar;
   if(target===calendar)return;
   const date=selectedDate();
   calendar=target;
   const translated=date&&date>=minDate&&date<=utcToday()?parts(date,calendar):null;
   for(const field of fields)state[field]=translated?String(translated[field]):'';
   // Month names change even when their numeric values have not changed.
   wheels.month.options([], '');
   populate();
  });
  return {
   show:()=>{for(const field of order)wheels[field].align()},
   reset:()=>{for(const field of fields)state[field]='';populate()},
   check:()=>{
    for(const field of order)wheels[field].sync();
    update();
    const missing=fields.find(field=>!state[field]);
    if(missing||!hidden.value){
     const wheel=wheels[missing||'day'].node;wheel.setAttribute('aria-invalid','true');
     return {error:labels.invalid,target:wheel};
    }
    const now=today(),cutoff=String(now.year-18)+'-'+String(now.month).padStart(2,'0')+'-'+String(now.day).padStart(2,'0');
    if(hidden.value>cutoff){wheels.year.node.setAttribute('aria-invalid','true');return {error:labels.age,target:wheels.year.node};}
    return null;
   }
  };
 })();
`;

export const accountScript=`
const english=document.documentElement.lang==='en';
const copy=(fa,en)=>english?en:fa;
// Only stable, public-facing messages are translated here; user-provided names are not localized.
const authReplies=${JSON.stringify(accountReplyTranslations)};
const localStatus=(value,error)=>!english||!value?value:Object.prototype.hasOwnProperty.call(authReplies,value)?authReplies[value]:/[\u0600-\u06ff]/.test(value)?(error?'The request could not be completed. Please try again.':'Done.'):value;
const get=id=>document.getElementById(id);
try{
 const savedTheme=localStorage.getItem('rooz-theme');
 if(savedTheme==='light')document.documentElement.dataset.theme='light';
 if(/iP(hone|ad|od).*OS (?:1[0-6])_/.test(navigator.userAgent)||navigator.hardwareConcurrency<=2||matchMedia('(prefers-reduced-motion: reduce)').matches){
  document.documentElement.dataset.glassLite='true';
 }
}catch{}
const params=new URLSearchParams(location.search);
const mode=params.get('mode')||'login';
const token=location.hash.slice(1);
history.replaceState(null,'',location.pathname+location.search);

const headings={login:copy("خوش برگشتی","Welcome back"),register:copy("ساخت حساب جدید","Create an account"),forgot:copy("بازیابی رمز عبور","Recover your password"),reset:copy("تنظیم رمز جدید","Set a new password"),verify:copy("تأیید ایمیل","Verify your email"),resend:copy("ارسال دوبارهٔ ایمیل تأیید","Resend verification email"),invite:copy("پذیرش دعوت دونفره","Accept a partner invitation"),partner:copy("اتصال به پارتنر","Connect with a partner"),disconnect:copy("قطع اتصال","Disconnect")};
const subheads={
 login:copy("برای دیدن تقویم، کارها و زمان‌های آزاد، وارد حسابت شو.","Sign in to view your calendar, tasks and free time."),
 forgot:copy("ایمیلت را وارد کن تا لینک ساخت رمز جدید را برایت بفرستیم.","Enter your email to get a password-reset link."),
 reset:copy("یک رمز عبور تازه با دست‌کم ۱۲ نویسه انتخاب کن.","Choose a new password with at least 12 characters."),
 verify:copy("برای تکمیل فعال‌سازی حسابت، دکمهٔ زیر را بزن.","Use the button below to finish activating your account."),
 resend:copy("اگر ایمیل تأیید به دستت نرسیده، دوباره ارسال می‌کنیم.","If your verification email has not arrived, request another one."),
 invite:copy("دعوت فضای مشترک منتظر تأیید توست.","Your invitation to a shared space is ready to review."),
 partner:copy("لینک دعوت یک‌بارمصرف برای اتصال به پارتنرت بساز.","Create a single-use link to invite your partner."),
 disconnect:copy("قطع ارتباط با فضای مشترک فعلی.","Disconnect from your current shared space.")
};
get('heading').textContent=headings[mode]||copy("خوش برگشتی","Welcome back");
if(get('subhead'))get('subhead').textContent=subheads[mode]||'';
for(const link of document.querySelectorAll('nav a[data-mode]')){if(link.dataset.mode===mode)link.setAttribute('aria-current','page');}
for(const tab of document.querySelectorAll('.mode-tabs a[data-tab]')){if(tab.dataset.tab===mode)tab.setAttribute('aria-current','page');}

const validEmail=v=>/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(v||'').trim());
const setStatus=(text,isError=false)=>{
 const el=get('status');
 el.textContent=localStatus(text,isError)||'';
 el.classList.toggle('error',Boolean(text&&isError));
 el.setAttribute('role',isError?'alert':'status');
};
const setLoading=(button,loading,label)=>{
 if(!button)return;
 button.disabled=loading;
 button.setAttribute('aria-busy',String(loading));
 if(loading){
  button.dataset.prevText=label||button.textContent;
  button.innerHTML='<span class="btn-spinner" aria-hidden="true"></span><span>'+copy('در حال بررسی…','Checking…')+'</span>';
 }else{
  button.textContent=label||button.dataset.prevText||copy("ادامه","Continue");
 }
};
const eyeOpen='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const eyeOff='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="M6.6 6.6A18.5 18.5 0 0 0 2 12s3.5 7 10 7a10.9 10.9 0 0 0 5.4-1.4"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

const bindToggle=(btn,input)=>{
 if(!btn||!input)return;
 btn.onclick=()=>{
  const shown=input.type==='password';
  input.type=shown?'text':'password';
  btn.setAttribute('aria-pressed',String(shown));
  btn.setAttribute('aria-label',shown?copy("پنهان‌کردن رمز","Hide password"):copy("نمایش رمز","Show password"));
  btn.innerHTML=shown?eyeOff:eyeOpen;
 };
};
for(const btn of document.querySelectorAll('button[data-toggle-for]')){
 bindToggle(btn,get(btn.dataset.toggleFor));
}

const navigateSmooth=(url,replace=false)=>{
 const target=new URL(url,location.origin);
 if(target.origin!==location.origin)return;
 if(english&&['/account','/login','/','/onboarding'].includes(target.pathname))target.searchParams.set('lang','en');
 document.body.classList.add('auth-exiting');
 const go=()=>replace?location.replace(target.href):location.href=target.href;
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)go();
 else setTimeout(go,180);
};

if(mode==='register'){
 ${signupBirthPickerScript}
 let step=0,ticket='',busy=false;
 const fields=['email-step','code-step','profile-step'];
 const submitLabels=[copy("ارسال کد تأیید","Send verification code"),copy("تأیید کد","Verify code"),copy("ساخت حساب","Create account")];
 const hints=[
  copy("ایمیلت را وارد کن تا کد تأیید ۶ رقمی برایت بفرستیم.","Enter your email to receive a six-digit code."),
  copy("کد شش‌رقمی ارسال‌شده به ایمیلت را وارد کن.","Enter the six-digit code sent to your email."),
  copy("نام نمایشی و رمز عبور حسابت را تعیین کن.","Choose a display name and password.")
 ];
 const update=()=>{
  fields.forEach((id,i)=>{get(id).hidden=i!==step});
  if(step===2)birthPicker.show();
  document.querySelectorAll('.steps i').forEach((el,i)=>el.classList.toggle('on',i<=step));
  get('back').hidden=step===0;
  get('resend-code').hidden=step!==1;
  get('wizard-submit').textContent=submitLabels[step];
  get('wizard-hint').textContent=hints[step];
  setStatus('');
 };
 const send=async action=>{
  const fields=new FormData(get('wizard'));
  const payload={email:String(fields.get('email')||'').trim()};
  if(action==='signup-verify')payload.code=String(fields.get('code')||'').trim();
  if(action==='signup-complete'){
   payload.name=fields.get('name');
   payload.birthDate=fields.get('birthDate');
   payload.gender=fields.get('gender');
   payload.password=fields.get('password');
   payload.confirmPassword=fields.get('confirmPassword');
   payload.ticket=ticket;
  }
  const response=await fetch('/api/auth/'+action,{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  const result=await response.json();
  if(!response.ok)throw Error(result.error||copy("درخواست انجام نشد.","The request could not be completed."));
  return result;
 };
 get('back').onclick=()=>{if(step>0&&!busy){step=step===2?0:step-1;if(step===0){ticket='';birthPicker.reset();get('signup-gender').value=''}update()}};
 get('resend-code').onclick=async()=>{
  if(busy)return;
  busy=true;get('resend-code').disabled=true;
  try{setStatus((await send('signup-resend')).message||copy("کد جدید ارسال شد.","A new code has been sent."))}
  catch(error){setStatus(error.message,true)}
  finally{busy=false;get('resend-code').disabled=false}
 };
 get('wizard').onsubmit=async event=>{
  event.preventDefault();if(busy)return;setStatus('');
  if(step===0&&!validEmail(get('signup-email').value)){setStatus(copy("لطفاً یک نشانی ایمیل معتبر وارد کن.","Enter a valid email address."),true);get('signup-email').focus();return}
  if(step===1&&!/^[0-9]{6}$/.test(get('code').value.trim())){setStatus(copy("کد تأیید باید ۶ رقم باشد.","Enter a six-digit verification code."),true);get('code').focus();return}
  if(step===2){
   if(!get('signup-name').value.trim()){setStatus(copy("نام نمایشی را وارد کن.","Enter your display name."),true);get('signup-name').focus();return}
   const birthError=birthPicker.check();
   if(birthError){setStatus(birthError.error,true);birthError.target.focus();return}
   if(!['female','male','other','undisclosed'].includes(get('signup-gender').value)){setStatus(copy("یک گزینه برای جنسیت انتخاب کن؛ در صورت تمایل می‌توانی اعلام نکنی.","Choose a gender option. You can select Prefer not to say."),true);get('signup-gender').focus();return}
   if(get('signup-password').value.length<12){setStatus(copy("رمز عبور باید دست‌کم ۱۲ نویسه باشد.","Use at least 12 characters for your password."),true);get('signup-password').focus();return}
   if(get('signup-password').value!==get('signup-confirm').value){setStatus(copy("تکرار رمز عبور یکسان نیست.","The passwords do not match."),true);get('signup-confirm').focus();return}
  }
  busy=true;setLoading(get('wizard-submit'),true,submitLabels[step]);
  try{
   if(step===0){await send('signup-start');step=1;update();get('code').focus()}
   else if(step===1){ticket=(await send('signup-verify')).ticket;step=2;update();get('signup-name').focus()}
   else{const result=await send('signup-complete');const invite=token.match(/^invite:([a-f0-9]{64})$/)?.[1];navigateSmooth(invite?'/account?mode=invite#'+invite:result.next||'/onboarding',true);return}
  }catch(error){setStatus(error.message,true)}
  finally{busy=false;setLoading(get('wizard-submit'),false,submitLabels[step])}
 };
}else{
 const showEmail=['login','register','forgot','resend'].includes(mode);
 const showPassword=['login','register','reset'].includes(mode);
 get('email-label').hidden=!showEmail;
 get('password-label').hidden=!showPassword;
 get('email').required=showEmail;
 get('password').required=showPassword;
 if(mode==='login'&&get('inline-forgot'))get('inline-forgot').hidden=false;
 if(mode==='reset')get('password').setAttribute('autocomplete','new-password');
 const toggle=get('toggle-password');
 if(!showPassword){toggle.disabled=true;toggle.hidden=true;}
 bindToggle(toggle,get('password'));

 get('explain').textContent=mode==='disconnect'?copy("با تأیید، فضای مشترک بایگانی و دسترسی هر دو نفر قطع می‌شود. کارهای شخصی باقی می‌مانند.","If you confirm, your shared space will be archived and neither person will have access. Your personal tasks will remain."):mode==='register'?copy("برای شروع به پارتنر نیاز نداری. ایمیلت را پیش از ورود تأیید کن.","You do not need a partner to start. Verify your email before signing in."):'';
 const defaultSubmit=mode==='login'?copy("ورود به روزاما","Sign in to Roozama"):mode==='forgot'?copy("ارسال لینک بازیابی","Send reset link"):mode==='reset'?copy("ذخیره رمز جدید","Save new password"):mode==='verify'?copy("تأیید ایمیل","Verify your email"):mode==='resend'?copy("ارسال مجدد ایمیل","Resend email"):mode==='partner'?copy("ساخت لینک دعوت","Create invitation link"):mode==='disconnect'?copy("تأیید قطع ارتباط","Confirm disconnect"):mode==='invite'?copy("پذیرش دعوت","Accept invitation"):copy("ادامه","Continue");
 get('submit').textContent=defaultSubmit;
 const inviteToken=mode==='invite'?token:token.startsWith('invite:')?token.slice(7):'';
 if(inviteToken)for(const link of document.querySelectorAll('nav a,.mode-tabs a')){
  const target=new URL(link.href,location.origin);
  if(target.origin===location.origin&&target.pathname==='/account'&&['login','register'].includes(target.searchParams.get('mode'))){
   target.hash='invite:'+inviteToken;
   link.href=target.href;
  }
 }
 let inviteAccount=null,submitting=false,cancelled=false;
 if(mode==='invite'){
  const preview=new AbortController(),submit=get('submit'),cancel=get('invite-cancel');
  cancel.onclick=()=>{
   if(submitting)return;
   cancelled=true;preview.abort();submit.disabled=true;
   navigateSmooth('/',true);
  };
  setStatus(copy("در حال بررسی دعوت…","Checking invitation…"));
  fetch('/api/partner/invite-preview',{
   method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
   signal:preview.signal,body:JSON.stringify({action:'invite_preview',token})
  }).then(async response=>{
   if(cancelled)return;
   if(response.status===401){setStatus(copy("برای دیدن نام دعوت‌کننده و تصمیم‌گیری، از پایین وارد حساب شو یا ثبت‌نام کن.","Sign in or create an account below to see who invited you and decide whether to join."));return}
   const result=await response.json();
   if(!response.ok){setStatus(result.error||copy("دعوت بررسی نشد. لینک اصلی را دوباره باز کن.","We could not check this invitation. Open the original link again."),true);return}
   if(cancelled)return;
   if(typeof result.inviterName!=='string'||!result.inviterName.trim()||typeof result.account!=='string')throw Error(copy("نام دعوت‌کننده دریافت نشد. از فرستنده لینک تازه بگیر.","We could not retrieve the inviter’s name. Ask the sender for a new link."));
   inviteAccount=result.account;
   const name=document.createElement('bdi');
   name.dir='auto';name.textContent=result.inviterName;
   get('subhead').replaceChildren(copy("دعوت برای فضای دونفره از طرف ","Invitation to a shared space from "),name);
   get('explain').textContent=copy("با پذیرش، با همین فرد فضای دونفره می‌سازی. کارهای شخصی خصوصی می‌مانند؛ زمان یا جزئیات رویدادهای شخصی طبق تنظیم نمایش هر رویداد به پارتنر نشان داده می‌شود.","Accepting creates a shared space with this person. Your personal tasks stay private. For personal events, your partner sees times or details according to the visibility you set for each event.");
   submit.hidden=false;submit.disabled=false;
   setStatus('');
  }).catch(()=>{if(!cancelled)setStatus(copy("نتوانستیم دعوت را بررسی کنیم. لینک اصلی دعوت را دوباره باز کن.","We could not check this invitation. Open the original invitation link again."),true)});
 }
 if(mode==='partner'){
  const link=document.createElement('a');link.href=english?'/account?mode=disconnect&lang=en':'/account?mode=disconnect';link.textContent=copy("قطع ارتباط فعلی","Disconnect from current partner");get('explain').append(link);
 }
 get('form').onsubmit=async event=>{
  event.preventDefault();
  if(submitting||mode==='invite'&&(!inviteAccount||cancelled))return;
  setStatus('');
  if(showEmail&&!validEmail(get('email').value)){setStatus(copy("لطفاً یک نشانی ایمیل معتبر وارد کن.","Enter a valid email address."),true);get('email').focus();return}
  if(showPassword&&!get('password').value){setStatus(copy("لطفاً رمز عبور را وارد کن.","Enter your password."),true);get('password').focus();return}
  if(mode==='reset'&&get('password').value.length<12){setStatus(copy("رمز عبور جدید باید دست‌کم ۱۲ نویسه باشد.","Use at least 12 characters for your new password."),true);get('password').focus();return}
  submitting=true;
  if(mode==='invite')get('invite-cancel').disabled=true;
  setLoading(get('submit'),true,defaultSubmit);
  try{
   const dataMode=['invite','partner','disconnect'].includes(mode);
   const payload=Object.fromEntries(new FormData(get('form')));
   payload.email=String(payload.email||'').trim();
   payload.token=token;
   payload.action=mode==='invite'?'accept':mode==='partner'?'invite':mode;
   payload.confirm=mode==='disconnect';
   if(mode==='invite')payload.account=inviteAccount;
   const response=await fetch(dataMode?'/api/calendar':'/api/auth/'+mode,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
   });
   const result=await response.json();
   if(!response.ok)throw Error(result.error||copy("دوباره تلاش کن.","Please try again."));
   if(result.url){get('invitation').hidden=false;get('invitation').href=result.url;get('invitation').textContent=result.url;setStatus(copy("لینک یک‌بارمصرف تا ۲۴ ساعت معتبر است. لینک را برای پارتنرت بفرست.","This single-use link is valid for 24 hours. Send it to your partner."))}
   else if(mode==='login'&&inviteToken){navigateSmooth('/account?mode=invite#'+inviteToken);return}
   else if(['login','invite','disconnect'].includes(mode)){navigateSmooth('/');return}
   else setStatus(result.message||copy("انجام شد.","Done."));
  }catch(error){setStatus(error.message,true)}
  finally{
   submitting=false;
   setLoading(get('submit'),false,defaultSubmit);
   if(mode==='invite')get('invite-cancel').disabled=false;
  }
 };
}
`;
