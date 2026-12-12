'use client';
import {createContext, useContext, useCallback, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {useSheetViewport} from '../hooks/use-sheet-viewport';
import {createPortal} from 'react-dom';
import {add, key, parse, parts, startMonth, startWeek, today} from '../lib/calendar';
import {calendarMonth,calendarYearStart} from '../lib/picker-calendar';

export const PickerTimeZone = createContext('Asia/Tehran');
export const PickerCalendar = createContext('persian');
type Field = { value: string; onChange: (value: string) => void; label?: string; disabled?: boolean; required?: boolean; min?: string; max?: string; isDateDisabled?:(date:string)=>boolean; 'aria-label'?: string };
const copy = {
 fa: ['تاریخ','ساعت','امروز','اکنون','پاک کردن','انصراف','تأیید','ماه قبل','ماه بعد','ساعت','دقیقه'],
 en: ['Date','Time','Today','Now','Clear','Cancel','Confirm','Previous month','Next month','Hour','Minute']
};
function language(){return typeof document !== 'undefined' && document.documentElement.lang.startsWith('en')?'en':'fa'}
function Panel({label,close,children,time=false}:{label:string;close:()=>void;children:ReactNode;time?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useSheetViewport(ref);
 useLayoutEffect(()=>{
  const dialog=ref.current!;
  const previous=document.activeElement;
  const overflow=document.body.style.overflow;
  const root=document.documentElement;
  const gutter=root.style.scrollbarGutter;
  if(time&&window.innerWidth>root.clientWidth)root.style.scrollbarGutter='stable';
  dialog.showModal();
  document.body.style.overflow='hidden';
  return ()=>{
   dialog.close();
   document.body.style.overflow=overflow;
   if(time)root.style.scrollbarGutter=gutter;
   if(previous instanceof HTMLElement)previous.focus({preventScroll:true});
  };
 },[time]);
 return createPortal(<dialog className={time?"rooz-picker rooz-picker--time":"rooz-picker"} data-motion="open" ref={ref} dir={language()==='fa'?'rtl':'ltr'} aria-label={label}
 onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape"){e.preventDefault();close()}}} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}><h2>{label}</h2>{children}</dialog>,document.body)
}
function wheelRowHeight(wheel:HTMLDivElement){
 return wheel.firstElementChild?.getBoundingClientRect().height||0;
}
function Wheel({value,count,label,change}:{value:number;count:number;label:string;change:(n:number)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 // Use the middle copy at rest so both ends have scrollable neighbors.
 const index=useRef(count+value);
 const settle=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const numberFormat=new Intl.NumberFormat(language(),{minimumIntegerDigits:2});
 const moveTo=useCallback((wheel:HTMLDivElement,next:number)=>{
  index.current=next;
  wheel.scrollTop=next*wheelRowHeight(wheel);
 },[]);
 useLayoutEffect(()=>{
  if(index.current%count!==value)moveTo(ref.current!,count+value);
 },[count,value,moveTo]);
 useLayoutEffect(()=>{
  const wheel=ref.current!;
  const align=()=>moveTo(wheel,index.current);
  const observer=new ResizeObserver(align);
  observer.observe(wheel);
  align();
  return ()=>{observer.disconnect();clearTimeout(settle.current)};
 },[moveTo]);
 function select(wheel:HTMLDivElement,next:number){
  clearTimeout(settle.current);
  moveTo(wheel,next);
  change(next%count);
 }
 return <div className="rooz-wheel" ref={ref} tabIndex={0} role="spinbutton" aria-label={label} aria-valuemin={0} aria-valuemax={count-1} aria-valuenow={value}
 onKeyDown={e=>{
  const step=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
  if(!step)return;
  e.preventDefault();
  select(e.currentTarget,count+value+step);
 }}
 onScroll={e=>{
  const wheel=e.currentTarget,height=wheelRowHeight(wheel);
  if(!height)return;
  const next=Math.max(0,Math.min(3*count-1,Math.round(wheel.scrollTop/height)));
  if(next!==index.current){
   index.current=next;
   change(next%count);
  }
  clearTimeout(settle.current);
  if(next<count||next>=2*count){
   settle.current=setTimeout(()=>moveTo(wheel,count+index.current%count),150);
  }
 }}>
 {Array.from({length:3*count},(_,i)=>{
  const number=i%count;
  return <button type="button" key={i} tabIndex={-1} aria-hidden="true" className={number===value?'selected':''}
   onMouseDown={e=>e.preventDefault()} onClick={()=>{
    const wheel=ref.current!;
    wheel.focus({preventScroll:true});
    select(wheel,i);
   }}>
   {numberFormat.format(number)}
  </button>;
 })}
 </div>
}
function Picker({kind,...field}:Field & {kind:'date'|'time'}){
 const [open,setOpen]=useState(false),[draft,setDraft]=useState(''),[cursor,setCursor]=useState(today);
 const zone=useContext(PickerTimeZone);
 const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const cal=useContext(PickerCalendar),locale=language(),t=copy[locale],date=kind==='date';
 const label=field.label||field['aria-label']||t[date?0:1];
 const format=(d:Date,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(locale,{calendar:cal,...options}).format(d);
 const valid=(v:string)=>(!date||!field.isDateDisabled?.(v))&&(!field.min||v>=field.min)&&(!field.max||v<=field.max);
 function stage(v:string){setDraft(v);if(date&&v)setCursor(parse(v))}
 const trigger=<button type="button" className="outline-button rooz-picker-trigger" aria-label={field['aria-label']} disabled={field.disabled} aria-haspopup="dialog" aria-expanded={open}
 onClick={e=>{e.currentTarget.focus({preventScroll:true});stage(field.value);if(!field.value)setCursor(parse(localDay));setOpen(true)}}>{field.value&&field.label&&field.label+' · '}{field.value?(date?format(parse(field.value),{year:'numeric',month:'long',day:'numeric'}):field.value.replace(/\d/g,d=>Number(d).toLocaleString(locale))):label}</button>;
 if(!open)return trigger;
 const first=startMonth(cursor,cal),next=startMonth(add(first,32),cal),begin=startWeek(first);
 const yearStart=calendarYearStart(first,cal),current=parts(first,cal);
 const timeValid=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(draft);
 const [hour,minute]=(timeValid?draft:'00:00').split(':').map(Number);
 function changeTime(part:number,value:number){
  setDraft(previous=>{
   const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(previous)?previous.split(':'):['00','00'];
   time[part]=String(value).padStart(2,'0');
   return time.join(':');
  });
 }
 return <>{trigger}<Panel label={label} close={()=>setOpen(false)} time={!date}>{date?<><header><button type="button" disabled={!!field.min&&key(add(first,-1))<field.min} onClick={()=>setCursor(add(first,-1))}>{t[7]}</button>
 <strong>{format(first,{year:'numeric',month:'long'})}</strong><button type="button" disabled={!!field.max&&key(next)>field.max} onClick={()=>setCursor(next)}>{t[8]}</button></header>
 <div className="rooz-month-select"><select aria-label={locale==='fa'?'ماه':'Month'} value={current.month} onChange={e=>setCursor(calendarMonth(yearStart,Number(e.target.value)-1,cal))}>
 {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{format(calendarMonth(yearStart,i,cal),{month:'long'})}</option>)}</select>
 <select aria-label={locale==='fa'?'سال':'Year'} value={current.year} onChange={e=>setCursor(calendarMonth(first,(Number(e.target.value)-current.year)*12,cal))}>
 {Array.from({length:101},(_,i)=>current.year+i-50).map(y=><option key={y} value={y}>{y.toLocaleString(locale,{useGrouping:false})}</option>)}</select></div>
 <div className="rooz-days">{Array.from({length:7},(_,i)=><small key={i}>{format(add(begin,i),{weekday:'short'})}</small>)}
 {Array.from({length:42},(_,i)=>{const d=add(begin,i),s=key(d);return d<first||d>=next?<span key={s}/>:<button type="button" key={s} disabled={!valid(s)} aria-label={format(d,{dateStyle:'full'})} aria-current={s===localDay?'date':undefined} aria-pressed={draft===s} onClick={()=>stage(s)}>{parts(d,cal).day.toLocaleString(locale)}</button>})}</div></>:<>
  <div className="rooz-wheels" dir="ltr">
  <Wheel label={t[9]} count={24} value={hour} change={n=>changeTime(0,n)}/>
  <span className="rooz-wheel-separator" aria-hidden="true">:</span>
  <Wheel label={t[10]} count={60} value={minute} change={n=>changeTime(1,n)}/>
 </div>
 <input aria-label={label} aria-invalid={!!draft&&!timeValid} dir="ltr" inputMode="numeric" placeholder="HH:MM" value={draft} onChange={e=>{const digits=e.target.value.replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-1776)).replace(/[^0-9]/g,'').slice(0,4);setDraft(digits.length>2?digits.slice(0,2)+':'+digits.slice(2):digits)}}/>{draft&&!timeValid&&<small role="status">{locale==='fa'?'ساعت و دقیقه را مانند ۰۹:۳۰ وارد کن.':'Enter hours and minutes, for example 09:30.'}</small>}</>}
 <footer><button type="button" disabled={date&&!valid(localDay)} onClick={()=>stage(date?localDay:new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()))}>{t[date?2:3]}</button>
 {!field.required&&<button type="button" onClick={()=>stage('')}>{t[4]}</button>}<button type="button" onClick={()=>setOpen(false)}>{t[5]}</button>
 <button type="button" className="primary" disabled={draft?(!valid(draft)||(!date&&!timeValid)):field.required} onClick={()=>{field.onChange(draft);setOpen(false)}}>{t[6]}</button></footer></Panel></>
}
export function DatePicker(props:Field){return <Picker {...props} kind="date"/>}
export function TimePicker(props:Field){return <Picker {...props} kind="time"/>}

type PairField = {label:string; value:readonly [string,string]; onChange:(value:[string,string])=>void; disabled?:boolean; min?:string; max?:string};
function PairPicker({mode,label,value,onChange,disabled,min,max}:PairField & {mode:'dates'|'times'|'datetime'}){
 const [draft,setDraft]=useState<[string,string]|null>(null);
 const locale=language(), t=copy[locale],calendar=useContext(PickerCalendar);
 const firstLabel=mode==='datetime'?t[0]:locale==='fa'?'شروع':'Start';
 const lastLabel=mode==='datetime'?t[1]:locale==='fa'?'پایان':'End';
 const First=mode==='times'?TimePicker:DatePicker;
 const Last=mode==='dates'?DatePicker:TimePicker;
 const format=(v:string)=>v.length===10?new Intl.DateTimeFormat(locale,{calendar,dateStyle:'medium'}).format(parse(v)):v.replace(/\d/g,d=>Number(d).toLocaleString(locale));
 const ordered=draft&&(mode==='datetime'||(mode==='dates'?draft[0]<=draft[1]:draft[0]<draft[1]));
 return <><button type="button" className="outline-button" disabled={disabled} aria-haspopup="dialog" aria-expanded={!!draft} onClick={e=>{e.currentTarget.focus({preventScroll:true});setDraft([...value])}}>{label} · {value.filter(Boolean).map(format).join(' – ')}</button>
 {draft&&<Panel label={label} close={()=>setDraft(null)}><div className="form-row"><First label={firstLabel} required value={draft[0]} min={min} max={max} onChange={v=>setDraft([v,draft[1]])}/>
 <Last label={lastLabel} required value={draft[1]} min={mode==='dates'?draft[0]:undefined} max={mode==='datetime'?undefined:max} onChange={v=>setDraft([draft[0],v])}/></div>
 {!ordered&&draft.every(Boolean)&&<p role="alert">{locale==='fa'?'بازهٔ انتخاب‌شده معتبر نیست.':'Choose a valid range.'}</p>}
 <footer><button type="button" onClick={()=>setDraft(null)}>{t[5]}</button><button type="button" className="primary" disabled={!draft.every(Boolean)||!ordered} onClick={()=>{onChange(draft);setDraft(null)}}>{t[6]}</button></footer></Panel>}</>
}
export function DateTimePicker(props:PairField){return <PairPicker mode="datetime" {...props}/>}
export function DateRangePicker(props:PairField){return <PairPicker mode="dates" {...props}/>}
export function TimeRangePicker(props:PairField){return <PairPicker mode="times" {...props}/>}
