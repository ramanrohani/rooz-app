'use client';

import {useRef,useState,type FormEvent} from 'react';

export default function AccountDataSettings({deletionEnabled=true}:{deletionEnabled?:boolean}={}){
 const [action,setAction]=useState<'export'|'delete'|null>(null);
 const [password,setPassword]=useState('');
 const [confirmation,setConfirmation]=useState('');
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [receipt,setReceipt]=useState('');
 const pending=useRef(false);
 const operationReceipt=useRef('');
 const select=(next:typeof action)=>{
  if(pending.current||receipt)return;
  setAction(next);
  setPassword('');
  setConfirmation('');
  setMessage('');
 };
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!action||pending.current||receipt)return;
  pending.current=true;
  setBusy(true);
  setMessage('');
  try{
   if(action==='delete'&&!operationReceipt.current)operationReceipt.current=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
   const operation=action==='delete'?operationReceipt.current:'';
   if(operation)try{sessionStorage.setItem('rooz-deletion-receipt',operation)}catch{ /* The response still carries a receipt. */ }
   const response=await fetch('/api/account/'+action,{
    method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({password,...(action==='delete'&&{confirmation,receipt:operation})}),
   });
   if(!response.ok){
    const result=await response.json() as {error?:string;code?:string;receipt?:string};
    if(action==='delete'&&result.code==='DELETION_INTENT_UNCONFIRMED'&&operation&&result.receipt===operation){
     // Check the issued receipt instead of blindly resubmitting deletion.
     setReceipt(operation);
     setMessage(result.error||'ثبت حذف قطعی نیست. قبل از تلاش دوباره، وضعیت همین رسید را بررسی کن.');
     return;
    }
    setMessage(result.error||'درخواست انجام نشد. دوباره تلاش کن.');
    return;
   }
   if(action==='export'){
    const url=URL.createObjectURL(await response.blob());
    const link=document.createElement('a');
    link.href=url;
    link.download='roozama-data.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    setMessage('فایل JSON برای دریافت آماده شد.');
   }else{
    const result=await response.json() as {receipt:string};
    setReceipt(result.receipt);
    try{
     for(const key of Object.keys(localStorage))if(key.startsWith('rooz-')||key.startsWith('reminder:'))localStorage.removeItem(key);
    }catch{ /* Storage can be unavailable in private browsing. */ }
    try{
     sessionStorage.setItem('rooz-deletion-receipt',result.receipt);
     window.location.assign('/account/deletion');
    }catch{setMessage('حذف ثبت شد. رسید زیر را برای پیگیری نگه دار.')}
   }
  }catch{setMessage('ارتباط قطع شد. اگر حذف را تأیید کرده‌ای و دیگر وارد نمی‌شوی، صفحهٔ پیگیری حذف را باز کن.')}
  finally{
   setPassword('');
   setBusy(false);
   pending.current=false;
  }
 }
 return <section className="settings-card account-data-settings" aria-labelledby="account-data-title">
  <h2 id="account-data-title">مدیریت حساب و اطلاعات</h2>
  <details>
   <summary>مدیریت اطلاعات ذخیره‌شده</summary>
   <p className="helper">رویدادها، کارها و اهداف را از بخش مربوط مدیریت کن. در تنظیمات می‌توانی اتصال تقویم گوگل و تلگرام را قطع کنی و داده‌های چرخه را جداگانه پاک کنی.</p>
   <a href="/data-deletion">راهنمای نگهداری و حذف اطلاعات</a> · <a href="/account/deletion">پیگیری حذف قبلی</a>
  </details>
  <button type="button" className="outline-button" disabled={busy||!!receipt} onClick={()=>select('export')}>دریافت نسخه اطلاعات من</button>
  <section className="account-danger" aria-labelledby="account-danger-title">
   <h3 id="account-danger-title">حذف حساب</h3>
   {deletionEnabled?<>
    <p className="helper">این اقدام دائمی است. ابتدا می‌توانی یک نسخه از اطلاعاتت بگیری.</p>
    <button type="button" className="danger-button" disabled={busy||!!receipt} onClick={()=>select('delete')}>حذف حساب کاربری</button>
   </>:<p className="helper">حذف دائمی حساب در این محیط هنوز فعال نشده است. دریافت نسخهٔ JSON اطلاعات در دسترس است.</p>}
  </section>
  {action&&!receipt&&<form onSubmit={submit} aria-label={action==='delete'?'تأیید حذف حساب':'تأیید دریافت اطلاعات'}>
   {action==='delete'&&<ul className="helper">
    <li>حساب، نشست‌ها، داده‌های شخصی و محتوایی که ساخته‌ای حذف می‌شوند. بازگردانی حساب ممکن نیست.</li>
    <li>رابطهٔ دونفره قطع می‌شود. حساب و داده‌های مستقل پارتنر باقی می‌مانند. رویدادهای مشترکِ ساختهٔ تو پاک می‌شوند و محتوای باقی‌ماندهٔ فضای مشترک بایگانی می‌شود.</li>
    <li>همگام‌سازی Google Calendar قطع می‌شود. پاک‌سازی مجوز و کانال‌های اعلان پیگیری می‌شود. فایل‌ها و رویدادهای اصلی در Google Calendar حذف نمی‌شوند.</li>
    <li>اتصال تلگرام و یادآوری‌های آینده قطع می‌شوند. پیام‌های تحویل‌شده در تلگرام باقی می‌مانند.</li>
   </ul>}
   <label>رمز عبور فعلی<input type="password" dir="ltr" autoComplete="current-password" value={password} maxLength={128} required disabled={busy} onChange={e=>setPassword(e.target.value)}/></label>
   {action==='delete'&&<label>عبارت «حذف حساب» را وارد کن<input value={confirmation} autoComplete="off" maxLength={32} required disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label>}
   <div className="choice-row">
    <button type="submit" className={action==='delete'?'danger-button':'primary'} disabled={busy||!password||action==='delete'&&confirmation!=='حذف حساب'}>{busy?'در حال بررسی…':action==='delete'?'تأیید حذف دائمی حساب':'دریافت فایل JSON'}</button>
    <button type="button" className="outline-button" disabled={busy} onClick={()=>select(null)}>انصراف</button>
   </div>
  </form>}
  {message&&<p role="status">{message}</p>}
  {receipt&&<p><a href="/account/deletion">پیگیری حذف حساب</a><br/><bdi className="account-receipt">{receipt}</bdi></p>}
 </section>;
}
