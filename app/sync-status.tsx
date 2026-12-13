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
  {offline&&<small>{label('زمان‌های آزاد و دسترسی‌های مشترک ممکن است تغییر کرده باشند.','Availability and sharing permissions may have changed.')}</small>}
  {open&&<div className="feature-card">
   <p>{label('یادآوری و تغییرات مشترک پس از اتصال بررسی می‌شوند.','Reminders and shared changes are checked after reconnecting.')}</p>
   {queue.map(({id,body,record,conflict})=><div key={id} style={{marginBlock:10}}>
    <bdi>{body.event?.title||body.title||status.goals?.goals.find(g=>g.id===record)?.title||
     local.live?.tasks.find(t=>t.id===record)?.title||local.live?.personal_tasks.find(t=>t.id===record)?.title||
     local.live?.events.find(e=>e.id===record)?.title||label('مورد قبلی','Previous item')}</bdi>
    {body.event&&<p><bdi>{body.event.date} {body.event.start} – {body.event.end}</bdi> {body.event.notes}</p>}
    {body.action.endsWith('delete')&&label(' · حذف',' · Delete')}
    {body.done!==undefined&&(body.done?label(' · انجام شد',' · Complete'):label(' · بازگشایی',' · Reopen'))}
    {body.amount&&<bdi> +{body.amount}</bdi>}
    {conflict&&<><p>{label('ذخیره تأیید نشد. تغییر محلی را کپی کن و پس از بررسی نسخهٔ فعلی دوباره ویرایش کن.','Save unconfirmed. Copy your change, review the latest version and edit again.')}</p>
     <button className="outline-button" onClick={()=>{
      if(confirm(label('همهٔ تغییرات محلی این مورد کنار گذاشته شوند؟','Discard all local changes for this item?')))void local.resolve(record);
     }}>{label('استفاده از نسخهٔ سرور','Use server version')}</button></>}
   </div>)}
   <button className="outline-button" onClick={()=>void local.resolve()}>{label('تلاش مجدد','Retry')}</button>
  </div>}
 </section>
}
