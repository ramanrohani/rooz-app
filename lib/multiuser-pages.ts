export function accountPage(mode='login'){
 const wizard=mode==='register';
 return new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>روز — حساب کاربری</title><style>*{box-sizing:border-box}html{color-scheme:dark}[hidden]{display:none!important}body{margin:0;background:#111513;color:#edf2e9;font:16px/1.8 Tahoma,system-ui}@media(max-width:600px){input,button,select{font-size:16px}main{margin:0 auto}}main{max-width:510px;margin:clamp(16px,5vh,52px) auto;padding:16px}section{background:#191e1b;border:1px solid #405343;border-radius:24px;padding:clamp(18px,5vw,32px);box-shadow:0 24px 70px #0005}input,button,select{font:inherit;width:100%;padding:12px;border-radius:12px;margin:7px 0;border:1px solid #394432;background:#202722;color:inherit}button{cursor:pointer;background:#c4e6a1;color:#22341b}button:disabled{opacity:.5}a{color:#c4e6a1}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #c4e6a1;outline-offset:2px}.steps{display:flex;gap:6px;margin:12px 0 22px}.steps i{height:5px;flex:1;border-radius:9px;background:#405343}.steps i.on{background:#c4e6a1}.muted{color:#a6b59f}.actions{display:flex;gap:8px}.actions button{min-width:0}#code{letter-spacing:.4em;text-align:center;font-size:24px}nav{display:flex;gap:18px;flex-wrap:wrap}h1{font-size:28px}label{display:block}#status{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#a6b59f}</style><main><h1>روز</h1><section><h2 id="heading">حساب کاربری</h2>${wizard?`<div class="steps" aria-label="مراحل ثبت‌نام"><i class="on"></i><i></i><i></i><i></i></div><p id="wizard-hint" class="muted">ابتدا ایمیلت را وارد کن.</p><form id="wizard"><label id="email-step">ایمیل<input id="signup-email" type="email" required maxlength="254" autocomplete="email" dir="ltr"></label><label id="code-step" hidden>کد شش‌رقمی<input id="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><div id="profile-step" hidden><label>نام نمایشی<input id="signup-name" maxlength="40" autocomplete="name"></label><label>رمز عبور<input id="signup-password" type="password" minlength="12" maxlength="128" autocomplete="new-password" dir="ltr"></label><label>تکرار رمز<input id="signup-confirm" type="password" minlength="12" maxlength="128" autocomplete="new-password" dir="ltr"></label></div><div id="preferences-step" hidden><label>جنسیت (اختیاری)<select id="gender"><option value="">انتخاب نمی‌کنم</option><option value="female">زن</option><option value="male">مرد</option><option value="other">سایر</option><option value="undisclosed">ترجیح می‌دهم نگویم</option></select></label><label>تاریخ تولد (اختیاری)<input id="birth" type="date" autocomplete="bday"></label><label><input id="period" type="checkbox" style="width:auto"> مایلم بعداً پریود ترکر را فعال کنم</label><small>این انتخاب خصوصی است و به پارتنر نشان داده نمی‌شود. ترکر هنوز فعال نیست.</small></div><div class="actions"><button id="back" type="button" hidden>بازگشت</button><button id="wizard-submit" type="submit">ارسال کد</button></div><button id="resend-code" type="button" hidden>ارسال مجدد کد</button></form>`:`<form id="form"><label id="email-label">ایمیل<input id="email" type="email" maxlength="254" autocomplete="email" dir="ltr"></label><label id="password-label">رمز عبور<input id="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" dir="ltr"><button id="toggle-password" type="button" aria-label="نمایش رمز عبور">نمایش رمز</button></label><p id="explain"></p><button id="submit">ادامه</button></form>`}<p id="status" role="status"></p><a id="invitation" hidden></a><nav><a href="/account?mode=login">ورود</a><a href="/account?mode=register">ثبت‌نام</a><a href="/account?mode=forgot">بازیابی رمز</a><a href="/account?mode=resend">ایمیل تأیید</a><a href="/">بازگشت به معرفی روز</a></nav></section></main><script src="/multiuser-account.js"></script></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
}
export const accountScript=`
const get=id=>document.getElementById(id);
const mode=new URLSearchParams(location.search).get('mode')||'login';
const token=location.hash.slice(1);
history.replaceState(null,'',location.pathname+location.search);
const headings={login:'ورود',register:'ساخت حساب',forgot:'بازیابی رمز',reset:'رمز جدید',verify:'تأیید ایمیل',resend:'ارسال دوباره تأیید',invite:'پذیرش دعوت',partner:'اتصال به پارتنر',disconnect:'قطع اتصال'};
get('heading').textContent=headings[mode]||'ورود';
if(mode==='register'){
 let step=0,ticket='',busy=false;const fields=['email-step','code-step','profile-step','preferences-step'];
 const update=()=>{fields.forEach((id,i)=>get(id).hidden=i!==step);document.querySelectorAll('.steps i').forEach((el,i)=>el.classList.toggle('on',i<=step));get('back').hidden=step===0;get('resend-code').hidden=step!==1;get('wizard-submit').textContent=['ارسال کد','تأیید کد','ادامه','ساخت حساب'][step];get('wizard-hint').textContent=['ایمیلت را وارد کن.','کد ارسال‌شده به ایمیل را وارد کن.','نام و رمز عبور حساب را بساز.','این اطلاعات اختیاری و خصوصی هستند.'][step];get('status').textContent=''};
 const send=async action=>{const response=await fetch('/api/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:get('signup-email').value.trim(),code:get('code').value,name:get('signup-name').value,password:get('signup-password').value,confirmPassword:get('signup-confirm').value,ticket,gender:get('gender').value,birthDate:get('birth').value,periodTracker:get('period').checked})});const result=await response.json();if(!response.ok)throw Error(result.error||'درخواست انجام نشد.');return result};
 get('back').onclick=()=>{if(step>0){step=step===2?0:step-1;if(step===0)ticket='';update()}};get('resend-code').onclick=async()=>{if(busy)return;busy=true;get('resend-code').disabled=true;try{get('status').textContent=(await send('signup-resend')).message}catch(error){get('status').textContent=error.message}finally{busy=false;get('resend-code').disabled=false}};
 get('wizard').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;get('wizard-submit').disabled=true;try{if(step===0){await send('signup-start');step=1;update()}else if(step===1){ticket=(await send('signup-verify')).ticket;step=2;update()}else if(step===2){if(get('signup-password').value!==get('signup-confirm').value)throw Error('تکرار رمز عبور یکسان نیست.');step=3;update()}else{await send('signup-complete');location.href='/account?mode=login'} }catch(error){get('status').textContent=error.message}finally{busy=false;get('wizard-submit').disabled=false}};
}else{
get('toggle-password').onclick=()=>{const input=get('password');input.type=input.type==='password'?'text':'password';get('toggle-password').textContent=input.type==='password'?'نمایش رمز':'مخفی‌کردن رمز'};

get('email-label').hidden=!['login','register','forgot','resend'].includes(mode);
get('password-label').hidden=!['login','register','reset'].includes(mode);
get('email').required=!get('email-label').hidden;
get('password').required=!get('password-label').hidden;

get('explain').textContent=mode==='invite'?'با پذیرش، فضای مشترک با فرستنده ساخته می‌شود. کارهای شخصی خصوصی می‌مانند.':mode==='disconnect'?'با تأیید، فضای مشترک بایگانی و دسترسی هر دو نفر قطع می‌شود. کارهای شخصی باقی می‌مانند.':mode==='register'?'برای شروع به پارتنر نیاز نداری. ایمیلت را پیش از ورود تأیید کن.':'';
get('submit').textContent=mode==='partner'?'ساخت لینک دعوت':mode==='disconnect'?'تأیید قطع ارتباط':'ادامه';
const inviteToken=mode==='invite'?token:token.startsWith('invite:')?token.slice(7):'';
if(inviteToken)for(const link of document.querySelectorAll('nav a'))if(link.href.includes('mode=login')||link.href.includes('mode=register'))link.href+='#invite:'+inviteToken;
if(mode==='invite')fetch('/api/auth/status').then(r=>r.json()).then(result=>{if(!result.authenticated)get('status').textContent='ابتدا از لینک ورود یا ثبت‌نام پایین وارد حساب شو، سپس دعوت را تأیید کن.'}).catch(()=>{});
if(mode==='partner'){
 const link=document.createElement('a');link.href='/account?mode=disconnect';link.textContent='قطع ارتباط فعلی';get('explain').append(link);
}
get('form').onsubmit=async event=>{
 event.preventDefault();get('submit').disabled=true;get('status').textContent='';
 try{
 const dataMode=['invite','partner','disconnect'].includes(mode);
 const response=await fetch(dataMode?'/api/calendar':'/api/auth/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:get('email').value,name:get('name')?.value,password:get('password').value,token,action:mode==='invite'?'accept':mode==='partner'?'invite':mode,confirm:mode==='disconnect'})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'دوباره تلاش کن.');
 if(result.url){get('invitation').hidden=false;get('invitation').href=result.url;get('invitation').textContent=result.url;get('status').textContent='لینک یک‌بارمصرف تا ۲۴ ساعت معتبر است. لینک را برای پارتنرت بفرست.'}
 else if(mode==='login'&&inviteToken)location.href='/account?mode=invite#'+inviteToken;
 else if(['login','invite','disconnect'].includes(mode))location.href='/';
 else get('status').textContent=result.message||'انجام شد.';
 }catch(error){get('status').textContent=error.message}
 finally{get('submit').disabled=false}
};
}
`;
