import {fa,fmt,parse} from '../lib/calendar';
import {milestoneLabels,phaseLabels} from '../lib/period-cycle';
import type {PartnerCycleSummary} from '../lib/cycle-sharing';

export default function PartnerCycleCard({value}:{value:PartnerCycleSummary|null}){
 if(!value)return null;
 const next=value.next&&value.next.days>=0?value.next:null;
 return <section className="settings-card partner-cycle-card" aria-labelledby="partner-cycle-heading">
  <h2 id="partner-cycle-heading">چرخه پارتنر</h2>
  <div className="partner-cycle-summary" aria-live="polite">
   <div className="partner-cycle-ring" aria-hidden="true" data-phase={value.phase||'unknown'}>
    <span>{next?(next.days===0?'امروز':fa(next.days)):'ـ'}</span>
    {next&&next.days>0&&<small>روز</small>}
   </div>
   <div>
    <p>فاز فعلی: {value.phase?phaseLabels[value.phase]:'اطلاعات کافی نیست'}</p>
    {next?<><strong>{next.days===0?'امروز: ':fa(next.days)+' روز تا '}{milestoneLabels[next.kind]}</strong><p><time dateTime={next.date}>{fmt(parse(next.date),{day:'numeric',month:'long',year:'numeric'})}</time></p></>:<p className="helper">رویداد آیندهٔ قابل تخمین در دسترس نیست.</p>}
    <small className="helper">پیش‌بینی‌ها تخمینی‌اند.</small>
   </div>
  </div>
 </section>;
}
