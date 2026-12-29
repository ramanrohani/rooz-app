import {useEffect,useMemo,useState} from 'react';
import {fmt,parse} from '../lib/calendar';
import type {DayMark} from '../lib/campaigns';

type SavedMark=DayMark&{fa:string;en:string};
export type MarksByDate=Record<string,SavedMark[]>;
const label=(kind:DayMark['kind'],en:boolean)=>kind==='holiday'?(en?'Holiday':'تعطیلی'):(en?'Occasion':'مناسبت');

export function MarkChoice({marks,en,busy,save}:{marks:DayMark[];en:boolean;busy:boolean;save:(dates:string[])=>void}){
 const [dates,setDates]=useState<string[]>([]);
 return <fieldset className="mark-choice" disabled={busy}>
  <legend>{en?'Choose days to mark':'روزهایی را که می‌خواهی انتخاب کن'}</legend>
  {marks.length>1&&<label><input type="checkbox" checked={dates.length===marks.length}
   onChange={e=>setDates(e.target.checked?marks.map(m=>m.date):[])}/>{en?'Select all':'انتخاب همه'}</label>}
  <div className="mark-options">{marks.map(({date,kind})=><label key={date}>
   <input type="checkbox" checked={dates.includes(date)} onChange={e=>setDates(e.target.checked?[...dates,date]:dates.filter(d=>d!==date))}/>
   <time dateTime={date}>{fmt(parse(date),{dateStyle:'long'},en?'gregory':'persian')}</time>
   <b className={'date-badge '+kind}>{label(kind,en)}</b>
  </label>)}</div>
  <p>{en?'Only you see these badges. No time is booked. Unchecked days will be skipped. Remove a badge later by tapping its day.':
   'فقط خودت این نشان‌ها را می‌بینی و وقتت آزاد می‌ماند. روزهای انتخاب‌نشده رد می‌شوند. برای حذف هر نشان، روی همان روز بزن.'}</p>
  <button type="button" className="primary" disabled={!dates.length} onClick={()=>save(dates)}>
   {en?'Add selected badges to my calendar':'افزودن نشان‌های انتخابی به تقویم من'}
  </button>
 </fieldset>;
}

export function useDayMarks(account:string|undefined,from:string,visibilityEpoch=0){
 // A resumed same-account request is a new display scope, not permission to show
 // the previous account/range result while the fresh authorization is pending.
 const scope=useMemo(()=>({account,from,visibilityEpoch}),[account,from,visibilityEpoch]);
 const [result,setResult]=useState<{scope:typeof scope;days:MarksByDate;failed:boolean}|null>(null);
 if(result&&result.scope!==scope)setResult(null);
 useEffect(()=>{
  if(!scope.account)return;
  let sequence=0;
  let controller:AbortController|undefined;
  const hide=()=>{sequence++;controller?.abort();setResult(null)};
  const refresh=async()=>{
   if(!navigator.onLine){hide();return}
   controller?.abort();controller=new AbortController();
   const signal=controller.signal,current=++sequence;
   try{
    const response=await fetch('/api/suggestions?marks='+encodeURIComponent(scope.from),{headers:{'X-Rooz-Account':scope.account!},cache:'no-store',signal});
    if(!response.ok)throw Error();
    const {marks}=await response.json() as {marks:SavedMark[]};
    const days:MarksByDate={};
    for(const mark of marks)(days[mark.date]??=[]).push(mark);
    if(current===sequence&&!signal.aborted)setResult({scope,days,failed:false});
   }catch{if(current===sequence&&!signal.aborted)setResult({scope,days:{},failed:true})}
  };
  void refresh();
  const events=['rooz-campaign-state','focus','online'];
  for(const event of events)window.addEventListener(event,refresh);
  window.addEventListener('offline',hide);
  return ()=>{sequence++;controller?.abort();window.removeEventListener('offline',hide);for(const event of events)window.removeEventListener(event,refresh)};
 },[scope]);
 return account&&result?.scope===scope?result:{days:{} as MarksByDate,failed:false};
}
export function DayBadges({marks,en}:{marks?:SavedMark[];en:boolean}){
 if(!marks?.length)return null;
 return <>{marks.map(m=><b key={m.kind} className={'date-badge '+m.kind}
  aria-label={label(m.kind,en)+' · '+(en?m.en:m.fa)}>{label(m.kind,en)}</b>)}</>;
}
export function MarkDetails({marks,account,en,failed}:{marks?:SavedMark[];account:string;en:boolean;failed:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function remove({date,kind}:DayMark){
  setBusy(true);setError(false);
  try{
   const response=await fetch('/api/suggestions',{method:'POST',headers:{'X-Rooz-Account':account,'Content-Type':'application/json'},
    body:JSON.stringify({action:'remove_mark',date,kind})});
   if(!response.ok)throw Error();
   window.dispatchEvent(new Event('rooz-campaign-state'));
  }catch{setError(true)}finally{setBusy(false)}
 }
 if(failed)return <p role="status">{en?'Could not load your badges.':'نشان‌های تقویمت بارگذاری نشد.'} <button type="button"
  onClick={()=>window.dispatchEvent(new Event('rooz-campaign-state'))}>{en?'Retry':'تلاش دوباره'}</button></p>;
 if(!marks?.length)return null;
 return <div className="day-mark-details">
  {marks.map(m=><div key={m.kind}><DayBadges marks={[m]} en={en}/><span>{en?m.en:m.fa}</span>
   <button type="button" disabled={busy} aria-label={(en?'Remove badge: ':'حذف نشان: ')+label(m.kind,en)}
    onClick={()=>void remove(m)}>{en?'Remove badge':'حذف نشان'}</button></div>)}
  {error&&<p role="alert">{en?'Could not remove badge. Try again.':'نشان حذف نشد، دوباره تلاش کن.'}</p>}
 </div>;
}
