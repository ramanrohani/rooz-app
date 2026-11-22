import {useState} from 'react';
import {add,fa,fmt,key,parse,parts,startMonth,startWeek,today} from '../lib/calendar';
export default function JalaliPicker({label,value,change}:{label:string;value:string;change:(s:string)=>void}){
 const [open,setOpen]=useState(false),[cursor,setCursor]=useState(()=>value?parse(value):today());
 const first=startMonth(cursor),begin=startWeek(first),next=startMonth(add(first,32)),max=key(today());
 return <div className="jalali-picker"><button className="outline-button" type="button" aria-expanded={open} onClick={()=>{setCursor(value?parse(value):today());setOpen(!open)}}>{label} · {value?fmt(parse(value),{dateStyle:'long'}):'انتخاب تاریخ'}</button>{open&&<div><header><button type="button" onClick={()=>setCursor(add(first,-1))}>ماه قبل</button><b>{fmt(first,{month:'long',year:'numeric'})}</b><button type="button" disabled={key(next)>max} onClick={()=>setCursor(next)}>ماه بعد</button></header><div className="jalali-grid">{['ش','ی','د','س','چ','پ','ج'].map(v=><small key={v}>{v}</small>)}{Array.from({length:42},(_,i)=>{const d=add(begin,i),k=key(d);return k<key(first)||k>=key(next)?<span key={k}/>:<button key={k} type="button" disabled={k>max} aria-pressed={k===value} onClick={()=>{change(k);setOpen(false)}}>{fa(parts(d).day)}</button>})}</div></div>}</div>
}
