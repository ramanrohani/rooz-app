import {fa,fmt,parse} from '../lib/calendar';
import {milestoneLabels,phaseLabels} from '../lib/period-cycle';
import type {PartnerCycleSummary} from '../lib/cycle-sharing';

export default function PartnerCycleCard({value}:{value:PartnerCycleSummary|null}){
 return <section className="settings-card partner-cycle-card" aria-live="polite"><h2>چرخه پارتنر</h2>
  {value?<><p>فاز فعلی: {value.phase?phaseLabels[value.phase]:'اطلاعات کافی نیست'}</p>
   {value.next?<><strong>{value.next.days===0?'امروز: ':fa(value.next.days)+' روز تا '}{milestoneLabels[value.next.kind]}</strong><p>{fmt(parse(value.next.date),{day:'numeric',month:'long',year:'numeric'})}</p></>:<p className="helper">رویداد آیندهٔ قابل تخمین در دسترس نیست.</p>}
   <small className="helper">پیش‌بینی‌ها تخمینی‌اند.</small></>:<p className="helper">اطلاعات اشتراک‌گذاری‌شده‌ای در دسترس نیست. نمایش این کارت به رضایت پارتنر و اتصال معتبر نیاز دارد.</p>}
 </section>;
}
