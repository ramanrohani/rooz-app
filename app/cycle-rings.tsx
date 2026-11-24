import {useEffect,useRef,useState} from 'react';
import {fa,fmt,key,parse,today} from '../lib/calendar';
export type RingData={period:string|null;ovulation:string|null;activeDay:number|null};
export default function CycleRings({value,length=28,animateOnFirstView=true}:{value:RingData;length?:number;animateOnFirstView?:boolean}){
 const [index,select]=useState(0),[ringOffsets,setRingOffsets]=useState<[number,number]>([100,100]),[ringAnimating,setRingAnimating]=useState(false);
 const initialized=useRef(false);
 const labels=['پریود بعدی','تخمک‌گذاری احتمالی'];
 const dates=[value.period,value.ovulation];
 const days=dates.map(date=>date?Math.max(0,(Date.parse(date)-Date.parse(key(today())))/86400000):null);
 const progresses=days.map(day=>day===null?0:Math.min(1,Math.max(0,1-day/length)));
 useEffect(()=>{
  if(dates.every(date=>!date))return;
  const target=progresses.map(amount=>100-amount*100) as [number,number];
  if(initialized.current){setRingAnimating(false);setRingOffsets(target);return}
  initialized.current=true;
  let shouldAnimate=false;
  if(animateOnFirstView){try{shouldAnimate=!sessionStorage.getItem('rooz-cycle-rings-seen');if(shouldAnimate)sessionStorage.setItem('rooz-cycle-rings-seen','1')}catch{}}
  if(!shouldAnimate){setRingOffsets(target);return}
  setRingAnimating(true);
  const frame=requestAnimationFrame(()=>setRingOffsets(target));
  const timeout=window.setTimeout(()=>setRingAnimating(false),650);
  return()=>{cancelAnimationFrame(frame);window.clearTimeout(timeout)}
 },[value.period,value.ovulation,length,animateOnFirstView]);
 const count=value.activeDay??days[index];
 return <section className="cycle-summary"><div className="double-ring">
 <svg className={ringAnimating?'ring-animating':undefined} viewBox="0 0 120 120" aria-hidden="true">{[52,42].map((r,i)=>{
 const color=i?'#f0cd69':'#ed96aa';
 return <g key={r} fill="none" stroke={color} strokeWidth="5"><circle cx="60" cy="60" r={r} opacity=".28"/><circle cx="60" cy="60" r={r} pathLength="100" strokeDasharray="100 100" strokeDashoffset={ringOffsets[i]} transform="rotate(-90 60 60)"/></g>})}</svg>
 <div aria-live="polite"><strong>{count===null?'—':fa(count)}</strong><small>{value.activeDay?'روز پریود':'روز تا '+labels[index]}</small></div></div>
 <div className="forecast-cards">{labels.map((label,i)=><button type="button" key={label} aria-pressed={index===i} onClick={()=>select(i)}><b>{label} (تخمینی)</b><span>{days[i]===null?'تخمین در دسترس نیست':fa(days[i]!)+' روز دیگر'}</span>{dates[i]&&<small>{fmt(parse(dates[i]!),{dateStyle:'long'})}</small>}</button>)}</div></section>
}
