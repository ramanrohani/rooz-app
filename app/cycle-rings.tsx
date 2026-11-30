import {fa,fmt,parse} from '../lib/calendar';
import {milestoneLabels,phaseLabels,type CycleTimeline} from '../lib/period-cycle';

const point=(position:number,r=104)=>({x:140+r*Math.sin(position*2*Math.PI),y:140-r*Math.cos(position*2*Math.PI)});
export default function CycleRings({value}:{value:CycleTimeline|null}){
 if(!value)return <p className="helper">برای محاسبه، شروع واقعی چرخه را ثبت کن.</p>;
 const {days,length,todayIndex,milestones}=value,today=point(todayIndex/length),ovulation=days.findIndex(day=>day.phase==='ovulation');
 const predictions=(['period','ovulation'] as const).map(kind=>({kind,event:milestones.find(event=>event.kind===kind)}));
 return <section className="cycle-summary">
  <div className="cycle-clock">
   <svg viewBox="0 0 280 280" width="280" height="280" role="img" aria-label={'ساعت چرخه؛ شروع از بالا، ساعت‌گرد؛ امروز روز '+fa(value.cycleDay)}>
    {days.map((day,i)=>{const a=point(i/length),b=point((i+.94)/length);return <path key={day.date} pathLength="1" style={{animationDelay:`${i*12}ms`}} className={'cycle-arc '+day.phase} d={`M ${a.x} ${a.y} A 104 104 0 0 1 ${b.x} ${b.y}`}><title>{fa(i+1)+' · '+phaseLabels[day.phase]}</title></path>})}
    {[0,Math.floor(length/4),Math.floor(length/2),Math.floor(length*3/4)].map(i=>{const p=point(i/length,128);return <text key={i} x={p.x} y={p.y} dy=".35em" textAnchor="middle" className="cycle-tick">{fa(i+1)}</text>})}
    {ovulation>=0&&<circle cx={point(ovulation/length,89).x} cy={point(ovulation/length,89).y} r="3" className="ovulation-marker"><title>تخمک‌گذاری احتمالی</title></circle>}
    <circle cx={today.x} cy={today.y} r="7" className="today-marker"><title>امروز</title></circle>
   </svg>
   <div className="clock-countdown" aria-live="polite"><div className="cycle-day-center"><strong>روز {fa(value.cycleDay)}</strong><small>امروز</small></div>{predictions.map(({kind,event})=><div key={kind} className={'clock-prediction '+kind}><strong>{event&&event.days>=0?event.days===0?'امروز':fa(event.days):'—'}</strong><span>{event&&event.days>0?'روز تا ':''}{kind==='period'?'پریود بعدی':'تخمک‌گذاری'}<small> (تخمینی)</small></span></div>)}</div>
  </div>
  <p className="clock-direction">شروع از بالا · ساعت‌گرد · <i className="today-key"/> امروز</p>
  <p className="cycle-phase">فاز فعلی: {phaseLabels[value.phase]}</p>
  <div className="forecast-cards">{predictions.map(({kind,event})=><article key={kind}><strong>{milestoneLabels[kind]}</strong>{event?<><time dateTime={event.date}>{fmt(parse(event.date),{day:'numeric',month:'long',year:'numeric'})}</time><small>{event.days<0?'تاریخ تخمینی گذشته است':event.days===0?'امروز':fa(event.days)+' روز مانده'}</small></>:<small>تخمین قابل اتکا در دسترس نیست</small>}</article>)}</div>
  {value.overdue&&<p className="helper">زمان تخمینی گذشته است؛ تا ثبت شروع واقعی، شمارش تازه‌ای نمایش داده نمی‌شود.</p>}
 </section>;
}
