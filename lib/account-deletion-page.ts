const headers={
 'Cache-Control':'private, no-store',
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff',
};

export function deletionStatusPage(){
 return new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>پیگیری حذف حساب | روزاما</title>
 <style>body{font:1rem/1.9 system-ui,sans-serif;margin:1.5rem;color-scheme:light dark}main{max-width:38rem;margin:auto}input,button{box-sizing:border-box;font:inherit;width:100%;min-height:44px;margin-block:.5rem}a{color:inherit}</style>
 <main><h1>پیگیری حذف حساب</h1><p id="result" role="status">رسید حذف را وارد کن.</p>
 <form><label for="receipt">رسید حذف</label><input id="receipt" dir="ltr" maxlength="64" autocomplete="off" required><button>بررسی وضعیت</button></form>
 <p>اگر مجوز Google هنوز فعال است، آن را در <a href="https://myaccount.google.com/permissions">تنظیمات دسترسی حساب Google</a> لغو کن.</p>
 <p><a href="/data-deletion">راهنمای حذف داده</a> · <a href="/">خانهٔ روزاما</a></p></main>
 <script src="/account/deletion.js" defer></script></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

export function deletionStatusScript(){
 return new Response(`
 const input=document.getElementById('receipt'),out=document.getElementById('result'),button=document.querySelector('button');
 let timer;
 async function check(){
  clearTimeout(timer);
  if(button.disabled)return;
  const receipt=input.value.trim();
  if(!/^[a-f0-9]{64}$/.test(receipt)){out.textContent='رسید حذف معتبر نیست.';return}
  button.disabled=true;
  try{
   const response=await fetch('/api/account/deletion-status',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({receipt})});
   const data=await response.json();
   if(!response.ok){out.textContent=data.error||'رسید یافت نشد.';return}
   if(data.state==='pending'){
    out.textContent=data.lifecycleState==='tombstone_committed'?'حذف ثبت شده؛ تأیید نهایی هنوز در جریانه.':data.lifecycleState==='deletion_pending'?'درخواست حذف ثبت شده است و حذف حساب هنوز در جریان است.':'حساب از روزاما حذف شده است. پاک‌سازی دسترسی گوگل هنوز در جریان است.';
    timer=setTimeout(check,5000);
   }else{
    out.textContent=data.state==='manual_revoke'?'حذف روزاما کامل شد. لغو دسترسی در Google تأیید نشد. از پیوند زیر آن را بررسی کن.':'حذف حساب کامل شد.';
   }
  }catch{out.textContent='بررسی وضعیت انجام نشد. دوباره تلاش کن.'}
  finally{button.disabled=false}
 }
 document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();void check()});
 try{input.value=sessionStorage.getItem('rooz-deletion-receipt')||''}catch{}
 if(input.value)void check();
 `,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
}
