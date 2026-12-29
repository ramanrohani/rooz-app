'use client';
import {useState} from 'react';
import {Clock3,Send} from 'lucide-react';
import {type Event,type Member,availability,fa,minutes,clock,fmt,parse} from '../lib/calendar';
export default function DayTimeline({date,members,events,hasPartner=false,availabilityUnknown=false}:{date:string;members:Member[];events:Event[];hasPartner?:boolean;availabilityUnknown?:boolean}){
 const [sending,setSending]=useState(false),[feedback,setFeedback]=useState('');
 async function remind(){if(sending)return;setSending(true);setFeedback('');try{const r=await fetch('/api/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'remind_partner'})}),b:any=await r.json();setFeedback(r.ok?'یادآوری برای پارتنرت ارسال شد.':b.error||'ارسال نشد.')}catch{setFeedback('ارتباط برقرار نشد.')}finally{setSending(false)}}
 const [detail,setDetail]=useState('');const start=360,end=1440;
 if(availabilityUnknown)return <section className="day-timeline" aria-label="زمان‌های پر و خالی روز انتخاب‌شده"><div className="timeline-head"><h3><Clock3 size={17}/>زمان‌های پر و خالی</h3></div><p className="helper" role="status">الگوی بعضی برنامه‌های تکراری این روز مشخص نیست. زمان‌های آزاد را نمایش نمی‌دهیم؛ برنامه‌های شناخته‌شده در فهرست باقی می‌مانند.</p></section>;
 return <section className="day-timeline" aria-label="زمان‌های پر و خالی روز انتخاب‌شده"><div className="timeline-head"><h3><Clock3 size={17}/>زمان‌های پر و خالی</h3><span>۶ صبح تا ۱۲ شب</span></div><p className="helper">{fmt(parse(date),{weekday:'long',day:'numeric',month:'long'})}</p><div className="timeline-scale" dir="ltr">{[0,3,6,9,12,15,18].map(h=><span key={h}>{fa(start/60+h)}</span>)}</div>{members.map(member=>{
 const busy=events.filter(e=>e.date===date&&e.invitation_status!=='declined'&&e.transparency!=='transparent'&&(e.owner_id===member.id||!!e.shared&&['accepted','none'].includes(e.invitation_status||'none')));
 const range=availability(member),a=Math.max(start,range?.[0]??start),b=Math.min(end,range?.[1]??start);
 return <div className="timeline-person" key={member.id}><b>{member.name}</b><div className="timeline-track" dir="ltr" role="group" aria-label={'زمان‌بندی '+member.name}>
 {b>a&&<div className="timeline-available" style={{left:(a-start)/1080*100+'%',width:(b-a)/1080*100+'%'}}/>}
 {Array.from({length:18},(_,i)=><span className="timeline-grid" key={i} style={{left:i/18*100+'%'}}/>)}
 {busy.map(e=>{const a=Math.max(start,minutes(e.start)),b=Math.min(end,minutes(e.end));return b>a?<button key={e.id+e.date} className={'timeline-busy tone-'+(member.slot-1)} style={{left:(a-start)/1080*100+'%',width:(b-a)/1080*100+'%',background:e.color||'#baa6da',color:contrast(e.color||'#baa6da')}} aria-label={`${member.name}: ${e.title}، ${e.start} تا ${e.end}`} onClick={()=>setDetail(`${member.name} · ${e.title} · ${e.start} تا ${e.end}`)}><span dir="rtl">{e.title}</span><small><span>{e.start}</span><span>–</span><span>{e.end}</span></small></button>:null})}
 </div></div>})}<div className="timeline-legend"><span><i className="available"/>بدون برنامهٔ ثبت‌شده</span><span><i className="busy"/>مشغول</span></div><p className="timeline-detail" role="status">{detail||'برای دیدن جزئیات، بخش رنگی را انتخاب کن.'}</p>{hasPartner&&<div className="partner-reminder"><button className="outline-button" disabled={sending} onClick={remind}><Send size={16}/>{sending?'در حال ارسال…':'یادآوری برنامهٔ بعدی به پارتنر'}</button>{feedback&&<p className="timeline-detail" role="status">{feedback}</p>}</div>}</section>
}

function contrast(hex:string){const c=hex.replace('#','');const l=[0,2,4].map(i=>Number.parseInt(c.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return l[0]*.2126+l[1]*.7152+l[2]*.0722>.179?'#101820':'#ffffff'}

