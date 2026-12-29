import {useState} from 'react';
import type {LocalCalendar,LocalState} from './local-calendar';

export default function SyncStatus({local,status}:{local:LocalCalendar;status:LocalState}){
 const [open,setOpen]=useState(false);
 const {queue,offline,failed,syncing}=status;
 if(!offline&&!queue.length&&!failed)return null;
 const en=typeof document!=='undefined'&&document.documentElement.lang==='en';
 const label=(fa:string,english:string)=>en?english:fa;
 const review=queue.some(item=>item.conflict||item.attempts>=6);
 const title=failed?label('ذخیره روی دستگاه در دسترس نیست','Device storage unavailable'):
  review?label('نیاز به بررسی','Review changes'):
  syncing?label('در حال همگام‌سازی','Syncing'):
  queue.length?label('ذخیره روی دستگاه','Saved on device'):label('آفلاین','Offline');
 return <section aria-live="polite" style={{marginBlock:8,fontSize:12,overflowWrap:'anywhere'}}>
  <button className="pill" aria-expanded={open} onClick={()=>setOpen(!open)}>
   {offline&&queue.length>0&&label('آفلاین · ','Offline · ')}{title} {queue.length||''} {open?'−':'+'}
  </button>
  {offline&&<small>{label('برنامه‌های شخصی‌ات در دسترس‌اند. برای دیدن برنامه‌های مشترک و اطلاعات پارتنر به اینترنت وصل شو.','Your personal plans are available. Connect to view shared plans and partner information.')}</small>}
  {open&&<div className="feature-card">
   <p>{label('تغییرات شخصی پس از اتصال بررسی و همگام می‌شوند.','Personal changes are checked and synced after reconnecting.')}</p>
   {queue.map(({id,body,record,conflict,reviewOnly,attempts})=><div key={id} style={{marginBlock:10}}>
    <bdi>{reviewOnly?label('تغییر قبلی نیاز به بررسی آنلاین دارد.','A previous change needs online review.'):body.event?.title||body.title||status.goals?.goals.find(g=>g.id===record)?.title||
     local.live?.tasks.find(t=>t.id===record)?.title||local.live?.personal_tasks.find(t=>t.id===record)?.title||
     local.live?.events.find(e=>e.id===record)?.title||label('مورد قبلی','Previous item')}</bdi>
    {!reviewOnly&&body.event&&<p><bdi>{body.event.date} {body.event.start} – {body.event.end}</bdi> {body.event.notes}</p>}
    {!reviewOnly&&body.action.endsWith('delete')&&label(' · حذف',' · Delete')}
    {!reviewOnly&&body.done!==undefined&&(body.done?label(' · انجام شد',' · Complete'):label(' · بازگشایی',' · Reopen'))}
    {!reviewOnly&&body.amount&&<bdi> +{body.amount}</bdi>}
    {!conflict&&attempts>=6&&<p>{label('همگام‌سازی این مورد پس از چند خطا متوقف شد. تغییر روی این دستگاه محفوظ است؛ برای ارسال دوباره «تلاش مجدد» را بزن.','Sync paused for this item after repeated failures. The change is saved on this device; use Retry to send it again.')}</p>}
    {conflict&&<><p>{reviewOnly?label('این تغییر دوباره ارسال نمی‌شود. نسخهٔ آنلاین را بررسی کن.','This change will not be replayed. Review the online version.'):label('ذخیره تأیید نشد. تغییر محلی را کپی کن و پس از بررسی نسخهٔ فعلی دوباره ویرایش کن.','Save unconfirmed. Copy your change, review the latest version and edit again.')}</p>
     <button className="outline-button" onClick={()=>{
      if(confirm(label('همهٔ تغییرات محلی این مورد کنار گذاشته شوند؟','Discard all local changes for this item?')))void local.resolve(record);
     }}>{label('استفاده از نسخهٔ سرور','Use server version')}</button></>}
   </div>)}
   <button className="outline-button" onClick={()=>void local.resolve()}>{label('تلاش مجدد','Retry')}</button>
  </div>}
 </section>
}
