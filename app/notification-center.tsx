'use client';
import {PushSettings} from './push-settings';
import {Bell,Check,Trash2,X} from 'lucide-react';
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {TimePicker} from './pickers';
import type {NoticePreferences,NoticeCategory} from '../lib/notifications';

type Notice={id:string;category:NoticeCategory|'test';created:number;seen:number|null;source?:string|null};
type Inbox={history:Notice[];unread:number;preferences:NoticePreferences;telegramAvailable?:boolean};
const names:Record<Notice['category'],[string,string]>={
 events:['رویداد تقویم','Calendar event'],tasks:['یادآوری کار','Task reminder'],goals:['جلسهٔ هدف','Goal session'],
 couple:['فعالیت مشترک','Couple activity'],anniversaries:['مناسبت','Special date'],cycle:['یادآوری خصوصی','Private reminder'],
 summaries:['خلاصه','Summary'],announcements:['اطلاعیه','Announcement'],suggestions:['پیشنهادهای روزاما','Roozama suggestions'],test:['اعلان آزمایشی','Test notification']
};
function validTimeZone(zone:string){
 if(!zone||zone.length>64)return false;
 try{new Intl.DateTimeFormat('en',{timeZone:zone});return true}catch{return false}
}
function timeZones(){
 return ['UTC',...(Intl.supportedValuesOf?.('timeZone')||['Europe/London','Europe/Berlin','America/Toronto','America/Vancouver','Asia/Dubai','Asia/Istanbul'])];
}

export default function NotificationCenter({account,navigate,children}:{account:string;navigate:(page:string,source?:string|null)=>void;children?:ReactNode}){
 const en=typeof document!=='undefined'&&document.documentElement.lang.startsWith('en');
 const t=(fa:string,eng:string)=>en?eng:fa,locale=en?'en':'fa';
 const [inbox,setInbox]=useState<Inbox|null>(null),[open,setOpen]=useState(false),[settings,setSettings]=useState(false);
 const [pending,setPending]=useState(false),[error,setError]=useState(false),[clear,setClear]=useState(false);
 const [editing,setEditing]=useState<NoticePreferences|null>(null);
 const [timezoneError,setTimezoneError]=useState(false);
 const timezoneInput=useRef<HTMLInputElement>(null);
 const channel=useRef<BroadcastChannel|null>(null),sequence=useRef(0),dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const reload=useCallback(async()=>{
  const version=++sequence.current;
  try{
   const res=await fetch('/api/notifications',{headers:{'X-Rooz-Account':account},cache:'no-store'});
   if(!res.ok)throw Error();
   const data:Inbox=await res.json();if(sequence.current===version){setInbox(data);setError(false)}
  }catch{if(sequence.current===version){setInbox(null);setError(true)}}
 },[account]);
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{if(active)void reload()});
  if(typeof BroadcastChannel!=='undefined'){
   const bus=new BroadcastChannel('rooz-inbox-'+account);channel.current=bus;bus.onmessage=()=>void reload();
  }
  window.addEventListener('rooz-campaign-state',reload);
  window.addEventListener('focus',reload);window.addEventListener('online',reload);window.addEventListener('offline',reload);
  return ()=>{window.removeEventListener('rooz-campaign-state',reload);active=false;sequence.current++;channel.current?.close();channel.current=null;window.removeEventListener('focus',reload);window.removeEventListener('online',reload);window.removeEventListener('offline',reload)};
 },[account,reload]);
 useEffect(()=>{
  if(!('setAppBadge' in navigator))return;
  const count=inbox?.unread||0;
  if(count)void navigator.setAppBadge(count).catch(()=>{});
  return ()=>{void navigator.clearAppBadge?.().catch(()=>{})};
 },[inbox?.unread]);
 useEffect(()=>{
  const show=()=>{setOpen(true);setSettings(false);void reload()};
  const onMessage=(e:MessageEvent)=>{if(e.data?.type==='open-notifications')show()};
  const url=new URL(location.href);
  if(url.searchParams.get('notifications')==='1'){url.searchParams.delete('notifications');history.replaceState(history.state,'',url);queueMicrotask(show)}
  window.addEventListener('rooz-open-notifications',show);
  navigator.serviceWorker?.addEventListener('message',onMessage);
  return ()=>{window.removeEventListener('rooz-open-notifications',show);navigator.serviceWorker?.removeEventListener('message',onMessage)};
 },[reload]);
 useEffect(()=>{
  if(!open)return;
  const interval=window.setInterval(()=>{if(document.visibilityState==='visible')void reload()},60000);
  return ()=>window.clearInterval(interval);
 },[open,reload]);
 useEffect(()=>{if(!open)return;dialog.current?.showModal();const opener=trigger.current;const old=document.body.style.overflow;document.body.style.overflow='hidden';return ()=>{document.body.style.overflow=old;opener?.focus({preventScroll:true})}},[open]);
 async function act(action:string,extra:Record<string,unknown>={}){
  if(pending)return false;setPending(true);
  try{
   const res=await fetch('/api/notifications',{method:'POST',headers:{'Content-Type':'application/json','X-Rooz-Account':account},body:JSON.stringify({action,...extra})});
   if(!res.ok)throw Error();
   if(action==='clear'||action==='delete')window.dispatchEvent(new Event('rooz-campaign-state'));
   channel.current?.postMessage('refresh');await reload();return true;
  }catch{setError(true);return false}finally{setPending(false)}
 }
 const groups=new Map<string,Notice[]>();
 for(const item of inbox?.history||[]){
  const day=new Intl.DateTimeFormat(locale,{timeZone:inbox!.preferences.timezone,dateStyle:'long'}).format(item.created);
  const title=day+' · '+names[item.category][en?1:0];
  const items=groups.get(title)||[];items.push(item);groups.set(title,items);
 }
 const heading=t('مرکز اعلان‌ها','Notifications');
 return <><button type="button" ref={trigger} className="icon-button" aria-label={heading+' '+(inbox?.unread||0)} onClick={()=>{setOpen(true);setSettings(false);setClear(false);void reload()}}><Bell size={19}/>{!!inbox?.unread&&<sup>{inbox.unread.toLocaleString(locale)}</sup>}</button>
 {open&&<dialog ref={dialog} data-motion="open" className="notice-center" aria-label={heading} onCancel={()=>setOpen(false)}><header><h2>{heading}</h2><button type="button" aria-label={t('بستن','Close')} onClick={()=>setOpen(false)}><X/></button></header>
 {error&&<p role="alert">{navigator.onLine?t('دریافت یا ذخیره انجام نشد.','Could not load or save changes.'):t('آفلاین هستی.','You are offline.')} <button onClick={()=>void reload()}>{t('تلاش دوباره','Retry')}</button></p>}
 {!inbox&&!error&&<p role="status">{t('در حال دریافت…','Loading…')}</p>}
 {inbox&&<><button className="outline-button" type="button" onClick={()=>{setEditing({...inbox.preferences});setTimezoneError(false);setSettings(!settings)}}>{settings?t('بازگشت به اعلان‌ها','Back to notifications'):t('تنظیمات اعلان‌ها','Notification settings')}</button>
 {settings&&editing?<form onSubmit={async e=>{e.preventDefault();const timezone=editing.timezone.trim();
  if(!validTimeZone(timezone)){setTimezoneError(true);timezoneInput.current?.focus();return}
  setTimezoneError(false);
  if(await act('preferences',{preferences:{...editing,timezone,inApp:true,language:en?'en':'fa'}}))setSettings(false)}}>
 <label><input type="checkbox" disabled={inbox?.telegramAvailable===false} checked={inbox?.telegramAvailable===false?false:editing.telegram} onChange={e=>setEditing({...editing,telegram:e.target.checked})}/>{t('یادآوری‌های تلگرام','Telegram reminders')}{inbox?.telegramAvailable===false&&t(' (موقتاً غیرفعال)',' (temporarily disabled)')}</label>
 <label><input type="checkbox" checked={editing.sensitivePreview} onChange={e=>setEditing({...editing,sensitivePreview:e.target.checked})}/>{t('نمایش جزئیات یادآوری خصوصی در تلگرام','Include private reminder details in Telegram')}</label>
 <fieldset><legend>{t('دسته‌ها','Categories')}</legend>{(Object.keys(names) as Notice['category'][]).filter((c):c is NoticeCategory=>c!=='test').map(c=><label key={c}><input type="checkbox" checked={editing.categories.includes(c)} onChange={e=>setEditing({...editing,categories:e.target.checked?[...editing.categories,c]:editing.categories.filter(v=>v!==c)})}/>{names[c][en?1:0]}</label>)}</fieldset>
 <div className="notice-zone">
  <label htmlFor="notice-timezone">{t('منطقهٔ زمانی','Time zone')}</label>
  <input id="notice-timezone" ref={timezoneInput} dir="ltr" list="notice-timezone-options" spellCheck={false} autoCapitalize="off" autoComplete="off" maxLength={64} value={editing.timezone} onChange={e=>{setEditing({...editing,timezone:e.target.value});setTimezoneError(false)}} aria-invalid={timezoneError||undefined} aria-describedby={timezoneError?'notice-timezone-error':'notice-timezone-hint'}/>
  <datalist id="notice-timezone-options"><option value="Asia/Tehran" label={t('تهران','Tehran')}/>{timeZones().filter(zone=>zone!=='Asia/Tehran').map(zone=><option key={zone} value={zone}/>)}</datalist>
  {timezoneError?<p className="notice-field-error" id="notice-timezone-error" role="alert">{t('این نام معتبر نیست. برای تهران از فهرست «Asia/Tehran» را انتخاب کن یا همان را بنویس.','Choose a valid time zone, such as Asia/Tehran or UTC.')}</p>:<p className="helper" id="notice-timezone-hint">{t('نام شهر را جست‌وجو کن؛ برای تهران Asia/Tehran را انتخاب کن.','Search for a city or enter a time zone such as Asia/Tehran.')}</p>}
 </div>
 <label>{t('زمان پیش‌فرض یادآوری رویداد','Default event reminder')}<select value={editing.defaultMinutes} onChange={e=>setEditing({...editing,defaultMinutes:Number(e.target.value)})}>
 {[0,5,10,15,30,60,1440].map(n=><option key={n} value={n}>{n?n.toLocaleString(locale)+' '+t('دقیقه قبل','minutes before'):t('زمان رویداد','At event time')}</option>)}</select></label>
 <fieldset><legend>{t('ساعت سکوت','Quiet hours')}</legend><TimePicker label={t('شروع','Start')} value={editing.quietStart} onChange={quietStart=>setEditing({...editing,quietStart})}/><TimePicker label={t('پایان','End')} value={editing.quietEnd} onChange={quietEnd=>setEditing({...editing,quietEnd})}/></fieldset>
 <PushSettings account={account} en={en} enabled={editing.push} changeEnabled={push=>setEditing({...editing,push})} onRegistered={async()=>{const preferences={...editing,push:true};if(!await act('preferences',{preferences}))throw Error();setEditing(preferences)}}/><button type="submit" className="primary" disabled={pending}>{t('ذخیره','Save')}</button><button type="button" disabled={pending||(!inbox.preferences.inApp&&!inbox.preferences.push)} onClick={()=>void act('test')}>{t('اعلان آزمایشی','Test notification')}</button></form>:<>
 {!!inbox.history.length&&<div className="choice-row"><button disabled={pending||!inbox.unread} onClick={()=>void act('readAll')}>{t('خواندن همه','Mark all read')}</button><button disabled={pending} onClick={()=>setClear(true)}>{t('پاک کردن تاریخچه','Clear history')}</button></div>}
 {clear&&<div><p>{t('همهٔ اعلان‌ها پاک شوند؟','Clear all notifications?')}</p><button disabled={pending} onClick={async()=>{if(await act('clear'))setClear(false)}}>{t('تأیید','Confirm')}</button><button onClick={()=>setClear(false)}>{t('انصراف','Cancel')}</button></div>}
 {children}{!groups.size&&<p>{t('هنوز اعلانی نداری.','No notifications yet.')}</p>}
 {Array.from(groups,([title,items])=><section key={title}><h3>{title}</h3>{items.map(item=><div className="notice-row" key={item.id}><span>{new Intl.DateTimeFormat(locale,{timeZone:inbox.preferences.timezone,timeStyle:'short'}).format(item.created)} · {item.seen?t('خوانده‌شده','Read'):t('جدید','Unread')}</span>
 {(['tasks','events','goals','couple','anniversaries','cycle'].includes(item.category))&&<button onClick={async()=>{if(await act('read',{id:item.id})){setOpen(false);navigate(({tasks:'board',events:'calendar',goals:'goals',couple:'partner',anniversaries:'board',cycle:'cycle'} as Partial<Record<Notice['category'],string>>)[item.category]||'today',item.source)}}}>{t('مشاهده','Open')}</button>}
 {!item.seen&&<button aria-label={t('خواندم','Mark read')} disabled={pending} onClick={()=>void act('read',{id:item.id})}><Check/></button>}
 <button aria-label={t('حذف','Delete')} disabled={pending} onClick={()=>void act('delete',{id:item.id})}><Trash2/></button></div>)}</section>)}</>}</>}</dialog>}</>
}
