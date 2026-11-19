export function accountPage(mode='login'){
 return new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>روز — حساب کاربری</title><style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:#111513;color:#edf2e9;font:16px/1.8 Tahoma,system-ui}main{max-width:460px;margin:40px auto;padding:24px}section{background:#191e1b;border:1px solid #2b332d;border-radius:22px;padding:24px}input,button,select{font:inherit;width:100%;padding:12px;border-radius:12px;margin:7px 0;border:1px solid #394432;background:#202722;color:inherit}button{cursor:pointer;background:#c4e6a1;color:#22341b}button:disabled{opacity:.5}a{color:#c4e6a1}nav{display:flex;gap:18px;flex-wrap:wrap}h1{font-size:28px}label{display:block}#status{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#a6b59f}</style><main><h1>روز</h1><section><h2 id="heading">حساب کاربری</h2><form id="form">${mode==='register'?'<label id="name-label">نام نمایشی<input id="name" maxlength="40" autocomplete="name"></label>':''}<label id="email-label">ایمیل<input id="email" type="email" maxlength="254" autocomplete="email" dir="ltr"></label><label id="password-label">رمز عبور<input id="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" dir="ltr"></label><p id="explain"></p><button id="submit">ادامه</button></form><p id="status" role="status"></p><a id="invitation" hidden></a><nav><a href="/account?mode=login">ورود</a><a href="/account?mode=register">ثبت‌نام</a><a href="/account?mode=forgot">بازیابی رمز</a><a href="/account?mode=resend">ایمیل تأیید</a><a href="/">تقویم</a></nav></section></main><script src="/multiuser-account.js"></script></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
}
export const accountScript=`
const get=id=>document.getElementById(id);
const mode=new URLSearchParams(location.search).get('mode')||'login';
const token=location.hash.slice(1);
history.replaceState(null,'',location.pathname+location.search);
const headings={login:'ورود',register:'ساخت حساب',forgot:'بازیابی رمز',reset:'رمز جدید',verify:'تأیید ایمیل',resend:'ارسال دوباره تأیید',invite:'پذیرش دعوت',partner:'اتصال به پارتنر',disconnect:'قطع اتصال'};
get('heading').textContent=headings[mode]||'ورود';
if(get('name-label'))get('name-label').hidden=mode!=='register';
get('email-label').hidden=!['login','register','forgot','resend'].includes(mode);
get('password-label').hidden=!['login','register','reset'].includes(mode);
get('email').required=!get('email-label').hidden;
get('password').required=!get('password-label').hidden;
if(get('name'))get('name').required=mode==='register';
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
`;
