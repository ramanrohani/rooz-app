'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Send,RefreshCw} from 'lucide-react';
export default function TelegramSettings(){
 const [status,setStatus]=useState<{configured:boolean;connected:boolean;serviceError?:string;deferred?:boolean}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[link,setLink]=useState('');
 const acting=useRef(false);
 const refresh=useCallback(async()=>{
  const response=await fetch('/api/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'check'}),cache:'no-store'});
  const result=await response.json() as {configured:boolean;connected:boolean;serviceError?:string;error?:string;code?:string};
  if(result.code==='STAGING_LIMITED_TELEGRAM_DEFERRED'){setStatus({configured:false,connected:false,deferred:true});setLink('');setMessage('');return}
  if(!response.ok)throw Error(result.error);
  setStatus(result);
 },[]);
 const checkStatus=useCallback(()=>{
  refresh().catch(error=>setMessage(error instanceof Error?error.message:'ارتباط برقرار نشد.'));
 },[refresh]);
 useEffect(()=>{
  checkStatus();
  window.addEventListener('focus',checkStatus);
  return()=>window.removeEventListener('focus',checkStatus);
 },[checkStatus]);
 useEffect(()=>{
  if(!link||status?.connected)return;
  const timer=setInterval(checkStatus,5000);
  const stop=setTimeout(()=>clearInterval(timer),600000);
  return()=>{clearInterval(timer);clearTimeout(stop)};
 },[link,status?.connected,checkStatus]);
 async function act(action:string){if(acting.current)return;acting.current=true;setBusy(true);setMessage('');try{const r=await fetch('/api/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})}),b:any=await r.json();if(!r.ok)throw Error(b.error);if(b.url)setLink(b.url);else{setLink('');setMessage(action==='test'?'پیام آزمایشی ارسال شد.':'اتصال قطع شد.')}await refresh()}catch(e){setMessage(e instanceof Error?e.message:'ارتباط برقرار نشد.')}finally{acting.current=false;setBusy(false)}}
 return <section className="settings-card"><h2><Send size={18}/> یادآوری در تلگرام</h2><p className="helper">یادآوری‌های خودت و قرارهای مشترک تأییدشده، حتی وقتی روز بسته است. ساعت یادآوری را داخل فرم رویداد انتخاب کن.</p><p className="telegram-status">{status?.deferred?'تلگرام موقتاً غیرفعال است':status?status.connected?'تلگرام متصل است':status.configured?'آمادهٔ اتصال':'ابتدا راه‌اندازی ربات را در فایل آپدیت انجام بده.':'در حال بررسی اتصال…'}</p><div className="telegram-actions">{status?.configured&&!status.connected&&<button className="primary" disabled={busy} onClick={()=>act('connect')}>اتصال تلگرام من</button>}{status?.connected&&<><button className="outline-button" disabled={busy} onClick={()=>act('test')}>ارسال پیام آزمایشی</button><button disabled={busy} onClick={()=>act('disconnect')}>قطع اتصال</button></>}<button aria-label="بررسی اتصال تلگرام" onClick={checkStatus}><RefreshCw size={18}/></button></div>{link&&<div className="telegram-status"><p>لینک فقط ۱۰ دقیقه معتبر است. ربات را باز کن و Start بزن؛ به روز برگرد؛ اتصال خودکار بررسی می‌شود. این لینک مخصوص حساب توست.</p><a className="primary" href={link} target="_blank" rel="noreferrer">باز کردن ربات تلگرام</a></div>}{(message||status?.serviceError)&&<p className="telegram-status" role="status">{message||status?.serviceError}</p>}</section>
}
