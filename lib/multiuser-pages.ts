export function accountPage(mode='login'){
 const wizard=mode==='register';
 const eyeOpen='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
 return new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>روز — حساب کاربری</title><style>*{box-sizing:border-box}html{color-scheme:dark}[hidden]{display:none!important}body{margin:0;background:#111513;color:#edf2e9;font:16px/1.8 Tahoma,system-ui}@media(max-width:600px){input,button,select{font-size:16px}main{margin:0 auto}}main{max-width:510px;margin:clamp(16px,5vh,52px) auto;padding:16px}section{background:#191e1b;border:1px solid #405343;border-radius:24px;padding:clamp(18px,5vw,32px);box-shadow:0 24px 70px #0005}input,button,select{font:inherit;width:100%;padding:12px;border-radius:12px;margin:7px 0;border:1px solid #394432;background:#202722;color:inherit}button{cursor:pointer;background:#c4e6a1;color:#22341b;font-weight:600}button:disabled{opacity:.5;cursor:default}a{color:#c4e6a1;text-decoration:none}a:hover{text-decoration:underline}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #c4e6a1;outline-offset:2px}.pw-field{position:relative;display:flex;align-items:center;margin:7px 0}.pw-field input{margin:0;padding-inline:12px 48px}.pw-toggle{position:absolute;left:4px;top:50%;transform:translateY(-50%);width:40px;height:40px;min-width:40px;min-height:40px;padding:0;margin:0;border:0;border-radius:10px;background:transparent;color:#a6b59f;display:grid;place-items:center}.pw-toggle:hover:not(:disabled){background:#ffffff14;color:#edf2e9}.steps{display:flex;gap:6px;margin:12px 0 22px}.steps i{height:5px;flex:1;border-radius:9px;background:#405343}.steps i.on{background:#c4e6a1}.muted{color:#a6b59f}.actions{display:flex;gap:8px}.actions button{min-width:0}#code{letter-spacing:.4em;text-align:center;font-size:24px}nav{display:flex;gap:16px;flex-wrap:wrap;margin-top:16px}nav a[aria-current=page]{color:#edf2e9;font-weight:700;text-decoration:underline;text-underline-offset:6px}h1{font-size:28px}label{display:block}#status{white-space:pre-wrap;overflow-wrap:anywhere;min-height:1.5em}#status.error{color:#f3b5a4}small{color:#a6b59f}</style><main><h1>روز</h1><section><h2 id="heading">حساب کاربری</h2>${wizard?`<div class="steps" aria-label="مراحل ثبت‌نام"><i class="on"></i><i></i><i></i></div><p id="wizard-hint" class="muted">ابتدا ایمیلت را وارد کن.</p><form id="wizard" novalidate><label id="email-step">ایمیل<input id="signup-email" name="email" type="email" required maxlength="254" autocomplete="email" dir="ltr"></label><label id="code-step" hidden>کد شش‌رقمی<input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><div id="profile-step" hidden><label>نام نمایشی<input id="signup-name" name="name" maxlength="40" autocomplete="name"></label><label for="signup-password">رمز عبور</label><input id="signup-password" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" dir="ltr"><label for="signup-confirm">تکرار رمز</label><input id="signup-confirm" name="confirmPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" dir="ltr"></div><div class="actions"><button id="back" type="button" hidden>بازگشت</button><button id="wizard-submit" type="submit">ارسال کد</button></div><button id="resend-code" type="button" hidden>ارسال مجدد کد</button></form>`:`<form id="form" novalidate><div id="email-label"><label for="email">ایمیل</label><input id="email" name="email" type="email" maxlength="254" autocomplete="email" dir="ltr"></div><div id="password-label"><label for="password">رمز عبور</label><div class="pw-field"><input id="password" name="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" dir="ltr"><button id="toggle-password" class="pw-toggle" type="button" aria-label="نمایش رمز" aria-pressed="false">${eyeOpen}</button></div></div><p id="explain"></p><button id="submit" type="submit">ادامه</button></form>`}<p id="status" role="status"></p><a id="invitation" hidden></a><nav aria-label="گزینه‌های حساب"><a data-mode="login" href="/account?mode=login">ورود</a><a data-mode="register" href="/account?mode=register">ثبت‌نام</a><a data-mode="forgot" href="/account?mode=forgot">بازیابی رمز</a><a data-mode="resend" href="/account?mode=resend">ایمیل تأیید</a><a href="/">بازگشت به معرفی روز</a></nav></section></main><script src="/multiuser-account.js"></script></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
}
export const accountScript=`
const get=id=>document.getElementById(id);
const mode=new URLSearchParams(location.search).get('mode')||'login';
const token=location.hash.slice(1);
history.replaceState(null,'',location.pathname+location.search);
const headings={login:'ورود',register:'ساخت حساب',forgot:'بازیابی رمز',reset:'رمز جدید',verify:'تأیید ایمیل',resend:'ارسال دوباره تأیید',invite:'پذیرش دعوت',partner:'اتصال به پارتنر',disconnect:'قطع اتصال'};
get('heading').textContent=headings[mode]||'ورود';
for(const link of document.querySelectorAll('nav a[data-mode]')){if(link.dataset.mode===mode)link.setAttribute('aria-current','page');}
const validEmail=v=>/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(v||'').trim());
const setStatus=(text,isError=false)=>{const el=get('status');el.textContent=text;el.classList.toggle('error',isError);el.setAttribute('role',isError?'alert':'status')};
const eyeOpen='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const eyeOff='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="M6.6 6.6A18.5 18.5 0 0 0 2 12s3.5 7 10 7a10.9 10.9 0 0 0 5.4-1.4"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
if(mode==='register'){
 let step=0,ticket='',busy=false;const fields=['email-step','code-step','profile-step'];
 const update=()=>{fields.forEach((id,i)=>get(id).hidden=i!==step);document.querySelectorAll('.steps i').forEach((el,i)=>el.classList.toggle('on',i<=step));get('back').hidden=step===0;get('resend-code').hidden=step!==1;get('wizard-submit').textContent=['ارسال کد','تأیید کد','ساخت حساب'][step];get('wizard-hint').textContent=['ایمیلت را وارد کن.','کد ارسال‌شده به ایمیل را وارد کن.','نام و رمز عبور حساب را بساز.'][step];setStatus('')};
 const send=async action=>{const payload=Object.fromEntries(new FormData(get('wizard')));payload.email=String(payload.email||'').trim();payload.ticket=ticket;const response=await fetch('/api/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'درخواست انجام نشد.');return result};
 get('back').onclick=()=>{if(step>0){step=step===2?0:step-1;if(step===0)ticket='';update()}};get('resend-code').onclick=async()=>{if(busy)return;busy=true;get('resend-code').disabled=true;try{setStatus((await send('signup-resend')).message)}catch(error){setStatus(error.message,true)}finally{busy=false;get('resend-code').disabled=false}};
 get('wizard').onsubmit=async event=>{event.preventDefault();if(busy)return;setStatus('');if(step===0&&!validEmail(get('signup-email').value)){setStatus('لطفاً یک نشانی ایمیل معتبر وارد کن.',true);get('signup-email').focus();return}if(step===1&&!/^[0-9]{6}$/.test(get('code').value.trim())){setStatus('کد تأیید باید ۶ رقم باشد.',true);get('code').focus();return}if(step===2){if(!get('signup-name').value.trim()){setStatus('نام نمایشی را وارد کن.',true);get('signup-name').focus();return}if(get('signup-password').value.length<12){setStatus('رمز عبور باید دست‌کم ۱۲ نویسه باشد.',true);get('signup-password').focus();return}if(get('signup-password').value!==get('signup-confirm').value){setStatus('تکرار رمز عبور یکسان نیست.',true);get('signup-confirm').focus();return}}busy=true;get('wizard-submit').disabled=true;try{if(step===0){await send('signup-start');step=1;update()}else if(step===1){ticket=(await send('signup-verify')).ticket;step=2;update()}else{const result=await send('signup-complete');location.replace(result.next||'/onboarding')} }catch(error){setStatus(error.message,true)}finally{busy=false;get('wizard-submit').disabled=false}};
}else{
const modeFields={login:['email','password'],register:['email','password'],forgot:['email'],resend:['email'],reset:['password']};
const visible=new Set(modeFields[mode]||[]);
get('email-label').hidden=!visible.has('email');
get('password-label').hidden=!visible.has('password');
get('email').required=visible.has('email');
get('password').required=visible.has('password');
const toggle=get('toggle-password');
if(!visible.has('password')){toggle.disabled=true;toggle.hidden=true;}
toggle.onclick=()=>{const input=get('password');const shown=input.type==='password';input.type=shown?'text':'password';toggle.setAttribute('aria-pressed',String(shown));toggle.setAttribute('aria-label',shown?'پنهان‌کردن رمز':'نمایش رمز');toggle.innerHTML=shown?eyeOff:eyeOpen};

get('explain').textContent=mode==='invite'?'با پذیرش، فضای مشترک با فرستنده ساخته می‌شود. کارهای شخصی خصوصی می‌مانند.':mode==='disconnect'?'با تأیید، فضای مشترک بایگانی و دسترسی هر دو نفر قطع می‌شود. کارهای شخصی باقی می‌مانند.':mode==='register'?'برای شروع به پارتنر نیاز نداری. ایمیلت را پیش از ورود تأیید کن.':'';
get('submit').textContent=mode==='partner'?'ساخت لینک دعوت':mode==='disconnect'?'تأیید قطع ارتباط':'ادامه';
const inviteToken=mode==='invite'?token:token.startsWith('invite:')?token.slice(7):'';
if(inviteToken)for(const link of document.querySelectorAll('nav a'))if(link.href.includes('mode=login')||link.href.includes('mode=register'))link.href+='#invite:'+inviteToken;
if(mode==='invite')fetch('/api/auth/status').then(r=>r.json()).then(result=>{if(!result.authenticated)setStatus('ابتدا از لینک ورود یا ثبت‌نام پایین وارد حساب شو، سپس دعوت را تأیید کن.')}).catch(()=>{});
if(mode==='partner'){
 const link=document.createElement('a');link.href='/account?mode=disconnect';link.textContent='قطع ارتباط فعلی';get('explain').append(link);
}
get('form').onsubmit=async event=>{
 event.preventDefault();setStatus('');
 if(visible.has('email')&&!validEmail(get('email').value)){setStatus('لطفاً یک نشانی ایمیل معتبر وارد کن.',true);get('email').focus();return}
 if(visible.has('password')&&!get('password').value){setStatus('لطفاً رمز عبور را وارد کن.',true);get('password').focus();return}
 if(mode==='reset'&&get('password').value.length<12){setStatus('رمز عبور جدید باید دست‌کم ۱۲ نویسه باشد.',true);get('password').focus();return}
 get('submit').disabled=true;
 try{
 const dataMode=['invite','partner','disconnect'].includes(mode);
 const payload=Object.fromEntries(new FormData(get('form')));
 payload.email=String(payload.email||'').trim();
 payload.token=token;
 payload.action=mode==='invite'?'accept':mode==='partner'?'invite':mode;
 payload.confirm=mode==='disconnect';
 const response=await fetch(dataMode?'/api/calendar':'/api/auth/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'دوباره تلاش کن.');
 if(result.url){get('invitation').hidden=false;get('invitation').href=result.url;get('invitation').textContent=result.url;setStatus('لینک یک‌بارمصرف تا ۲۴ ساعت معتبر است. لینک را برای پارتنرت بفرست.')}
 else if(mode==='login'&&inviteToken)location.href='/account?mode=invite#'+inviteToken;
 else if(['login','invite','disconnect'].includes(mode))location.href='/';
 else setStatus(result.message||'انجام شد.');
 }catch(error){setStatus(error.message,true)}
 finally{get('submit').disabled=false}
};
}
`;
