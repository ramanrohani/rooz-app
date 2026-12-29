import {useEffect,useRef,useState} from 'react';
import {fmt,parse} from '../lib/calendar';
import {MarkChoice} from './day-marks';
import type {CampaignContent} from '../lib/campaigns';

export type Suggestion={id:string;fa:CampaignContent['fa'];en:CampaignContent['en'];event?:CampaignContent['event'];marks?:CampaignContent['marks'];action:string;image?:string;notice:string};
export default function CampaignCards({account,edit,accept,dashboard=false}:{account:string;edit:(card:Suggestion)=>void;accept:(card:Suggestion)=>Promise<void>;dashboard?:boolean}){
 const [rows,setRows]=useState<Suggestion[]>([]),[error,setError]=useState(false),[busy,setBusy]=useState<string|null>(null);
 const [result,setResult]=useState('');
 const list=useRef<HTMLDivElement>(null),viewed=useRef(new Set<string>());
 const en=typeof document!=='undefined'&&document.documentElement.lang.startsWith('en');
 const t=(fa:string,eng:string)=>en?eng:fa;
 const headers={'X-Rooz-Account':account,'Content-Type':'application/json'};
 useEffect(()=>{
  let active=true,sequence=0;
  const refresh=async()=>{
   const current=++sequence;
   try{
    const response=await fetch('/api/suggestions',{headers:{'X-Rooz-Account':account},cache:'no-store'});
    if(!response.ok)throw Error();
    const data=await response.json() as {campaigns:Suggestion[]};
    if(active&&sequence===current){setRows(data.campaigns);setError(false)}
   }catch{if(active&&sequence===current){setRows([]);setError(true)}}
  };
  void refresh();window.addEventListener('rooz-campaign-state',refresh);window.addEventListener('focus',refresh);
  return ()=>{active=false;window.removeEventListener('rooz-campaign-state',refresh);window.removeEventListener('focus',refresh)};
 },[account]);
 useEffect(()=>{
  if(!('IntersectionObserver' in window)||!list.current)return;
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    const id=(entry.target as HTMLElement).dataset.campaignId;
    if(!id||!entry.isIntersecting||entry.intersectionRatio<0.5||document.visibilityState!=='visible'||viewed.current.has(id))continue;
    viewed.current.add(id);
    void fetch('/api/suggestions',{method:'POST',headers:{'X-Rooz-Account':account,'Content-Type':'application/json'},
     body:JSON.stringify({id,action:'view'})}).then(response=>{if(!response.ok)viewed.current.delete(id)}).catch(()=>viewed.current.delete(id));
   }
  },{threshold:0.5});
  for(const card of list.current.querySelectorAll('[data-campaign-id]'))observer.observe(card);
  return ()=>observer.disconnect();
 },[account,rows]);
 async function action(id:string,method:'dismiss'|'view'){
  const response=await fetch('/api/suggestions',{method:'POST',headers,body:JSON.stringify({id,action:method})});
  if(!response.ok)throw Error();
  if(method==='dismiss')window.dispatchEvent(new Event('rooz-campaign-state'));
 }
 async function run(card:Suggestion,method:'accept'|'dismiss'|'edit'|'marks',dates?:string[]){
  setBusy(card.id);setResult('');
  try{
   if(method==='marks'){
    const response=await fetch('/api/suggestions',{method:'POST',headers,body:JSON.stringify({id:card.id,action:'accept_marks',dates})});
    if(!response.ok)throw Error();
    const saved=await response.json() as {alreadyResponded?:boolean};
    setResult(saved.alreadyResponded?t('قبلاً به این پیشنهاد پاسخ دادی.','Already answered.'):t('نشان‌های انتخابی روی روزهای تقویمت نمایش داده می‌شوند.','Selected badges are on your calendar.'));
    window.dispatchEvent(new Event('rooz-campaign-state'));
    return;
   }
   if(method!=='dismiss')void action(card.id,'view').catch(()=>{});
   if(method==='accept')await accept(card);
   if(method==='edit')edit(card);
   if(method==='dismiss')await action(card.id,'dismiss');
  }catch{setError(true)}finally{setBusy(null)}
 }
 return <div ref={list}>{result&&<p role="status">{result}</p>}{error&&!dashboard&&<p role="status">{t('دریافت یا ذخیرهٔ پیشنهادها انجام نشد.','Could not load or save campaigns.')}</p>}
 {(dashboard?rows.filter(r=>r.event).slice(0,1):rows).map(card=>{
  const message=en?card.en:card.fa;
  return <article className="feature-card campaign-card" key={card.id} data-campaign-id={card.id}><small>{card.marks?t('نشان پیشنهادی تقویم','Suggested calendar badges'):card.event?t('پیشنهاد روزاما','Roozama suggestion'):t('اطلاعیهٔ روزاما','Roozama announcement')}</small>
   <h3>{message.title}</h3>{card.image&&<img src={card.image} width={64} height={64} alt=""/>}<p>{message.message}</p>
   {card.marks&&<MarkChoice marks={card.marks} en={en} busy={busy!==null} save={dates=>void run(card,'marks',dates)}/>}
   {card.event&&<><p>{fmt(parse(card.event.date),{dateStyle:'long'},en?'gregory':'persian')} · {card.event.allDay?t('تمام روز','All day'):card.event.start+' – '+card.event.end}</p>
   {card.event.location&&<p>{card.event.location}</p>}
   <p>{card.event.reminder?card.event.reminder+' '+t('دقیقه قبل','minute reminder'):t('بدون یادآوری','No reminder')}</p>
   <button type="button" className="primary" disabled={busy!==null} onClick={()=>void run(card,'accept')}>{t('افزودن به تقویم من','Add to My Calendar')}</button>
   <button type="button" disabled={busy!==null} onClick={()=>void run(card,'edit')}>{t('ویرایش و افزودن','Edit and Add')}</button></>}
   {card.action&&<a href={card.action} onClick={e=>{e.preventDefault();void action(card.id,'view').catch(()=>{}).finally(()=>{location.href=card.action})}}>{t('مشاهده','Open')}</a>}
   <button type="button" disabled={busy!==null} onClick={()=>void run(card,'dismiss')}>{card.marks?t('رد پیشنهاد','Decline'):t('فعلاً نه','Dismiss')}</button>
  </article>
 })}</div>;
}
