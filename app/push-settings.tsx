import {useCallback,useEffect,useState} from 'react';
type Device={id:string;created:number;current:number};
export function PushSettings({account,en,enabled,changeEnabled,onRegistered}:{account:string;en:boolean;enabled:boolean;changeEnabled:(on:boolean)=>void;onRegistered:()=>Promise<void>}){
 const [devices,setDevices]=useState<Device[]>([]),[key,setKey]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 const t=(fa:string,eng:string)=>en?eng:fa;
 const request=useCallback(async(body:Record<string,unknown>)=>{
  const res=await fetch('/api/notifications/devices',{method:'POST',headers:{'Content-Type':'application/json','X-Rooz-Account':account},body:JSON.stringify(body)});
  if(!res.ok)throw Error();return res.json() as Promise<{key:string;devices:Device[]}>;
 },[account]);
 useEffect(()=>{let active=true;request({action:'devices'}).then(data=>{if(active){setKey(data.key);setDevices(data.devices)}}).catch(()=>{});return ()=>{active=false}},[request]);
 const supported=typeof navigator!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 async function register(){
  setBusy(true);setStatus('');
  try{
   if(await Notification.requestPermission()!=='granted'){setStatus(t('مجوز اعلان داده نشد.','Notification permission was declined.'));return}
   const registration=await navigator.serviceWorker.getRegistration();
   if(!registration?.active)throw Error();
   const bytes=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
   let sub=await registration.pushManager.getSubscription();
   if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
   await request({action:'register',endpoint:sub.endpoint});await onRegistered();
   setDevices((await request({action:'devices'})).devices);
   setStatus(t('دستگاه ثبت شد.','Device registered.'));
  }catch{setStatus(t('ثبت دستگاه انجام نشد.','Could not register this device.'))}finally{setBusy(false)}
 }
 async function remove(d:Device){
  setBusy(true);
  try{await request({action:'remove',id:d.id});setDevices(prev=>prev.filter(item=>item.id!==d.id));
   if(d.current&&supported){const registration=await navigator.serviceWorker.getRegistration();await (await registration?.pushManager.getSubscription())?.unsubscribe()}
  }catch{setStatus(t('حذف دستگاه انجام نشد.','Could not remove the device.'))}finally{setBusy(false)}
 }
 if(!key)return null;
 return <fieldset><legend>{t('اعلان دستگاه','Device notifications')}</legend>
 <label><input type="checkbox" checked={enabled} onChange={e=>changeEnabled(e.target.checked)}/>{t('اعلان روی دستگاه‌های ثبت‌شده','Push to registered devices')}</label>
 {supported?<button type="button" disabled={busy} onClick={()=>void register()}>{t('فعال‌سازی روی این دستگاه','Enable on this device')}</button>:<p>{t('در آیفون، روزاما را از منوی اشتراک‌گذاری به صفحهٔ اصلی اضافه و از آنجا باز کن. اعلان‌های داخل برنامه هم در دسترس هستند.','On iPhone, use Share → Add to Home Screen and open Roozama there. In-app notifications are also available.')}</p>}
 {devices.map(d=><div key={d.id}>{d.current?t('این دستگاه','This device'):t('دستگاه ثبت‌شده','Registered device')} · {new Date(d.created).toLocaleDateString(en?'en':'fa')} <button type="button" disabled={busy} onClick={()=>void remove(d)}>{t('حذف','Remove')}</button></div>)}
 {status&&<p role="status">{status}</p>}</fieldset>
}
