import {tehranDateKey} from './calendar';

export type CycleLog={id:string;start_date:string;end_date:string;start_only?:number;flow:string;symptoms:string[];mood:string;note?:string};
export type CycleSettings={enabled:boolean;show_dots:boolean;cycle_length:number;period_length:number};
export type CycleMark='period'|'predicted-period'|'pms'|'fertile'|'ovulation';
export const validCycleDate=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const day=(value:string)=>Date.parse(value+'T00:00:00Z')/86400000;
const date=(value:number)=>new Date(value*86400000).toISOString().slice(0,10);
export const cycleOffsets={fertile:-19,ovulation:-14,fertileEnd:-13,pms:-7} as const;
export const milestoneLabels={period:'شروع پریود بعدی (تخمینی)',pms:'شروع PMS احتمالی',fertile:'شروع احتمالی پنجره باروری',ovulation:'تخمک‌گذاری احتمالی'};
export type CycleMilestone={kind:keyof typeof milestoneLabels;date:string;days:number};
export type CyclePhase=CycleMark|'other'|'unknown';
export const phaseLabels:Record<CyclePhase,string>={period:'پریود ثبت‌شده','predicted-period':'پریود احتمالی',pms:'PMS احتمالی',fertile:'پنجره باروری احتمالی',ovulation:'تخمک‌گذاری احتمالی',other:'سایر روزهای چرخه',unknown:'فاز فعلی نامشخص؛ شروع تازه ثبت نشده'};
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b),m=Math.floor(s.length/2);return Math.round(s.length%2?s[m]:(s[m-1]+s[m])/2)};
export function cycleEstimate(logs:CycleLog[],settings:CycleSettings,now=tehranDateKey()){
 const sorted=[...logs].sort((a,b)=>a.start_date.localeCompare(b.start_date)),latest=sorted.at(-1);
 const gaps=sorted.slice(1).map((l,i)=>day(l.start_date)-day(sorted[i].start_date)).slice(-6);
 const usable=gaps.filter(n=>n>=15&&n<=90);
 const length=usable.length?median(usable):settings.cycle_length;
 const irregular=usable.length!==gaps.length||(usable.length>1&&Math.max(...usable)-Math.min(...usable)>7);
 const activeDay=latest&&day(now)>=day(latest.start_date)&&(latest.end_date?now<=latest.end_date:!latest.start_only||day(now)-day(latest.start_date)<settings.period_length)?day(now)-day(latest.start_date)+1:null;
 return {latest,length,irregular,uncertain:usable.length<2||irregular,cycleDay:latest?day(now)-day(latest.start_date)+1:null,activeDay};
}
// Calendar-day arithmetic uses UTC date keys, while "today" is resolved in Tehran.
// Forecasts never insert observations or infer a confirmed end date.
export function cycleForecasts(logs:CycleLog[],settings:CycleSettings,now=tehranDateKey(),count=3){
 const estimate=cycleEstimate(logs,settings,now),last=estimate.latest;
 if(!last||!settings.enabled)return [];
 const first=day(last.start_date)+estimate.length;
 const skip=Math.max(0,Math.ceil((day(now)-first)/estimate.length));
 return Array.from({length:Math.min(12,Math.max(0,count))},(_,i)=>{
  const next=first+(skip+i)*estimate.length;
  return {start:date(next),end:date(next+settings.period_length-1),ovulation:estimate.irregular?null:date(next+cycleOffsets.ovulation),uncertain:estimate.uncertain};
 });
}
export function cycleMarks(logs:CycleLog[],settings:CycleSettings,from:string,to:string){
 const marks:Record<string,CycleMark[]>={};
 if(!settings.enabled||!settings.show_dots||!validCycleDate(from)||!validCycleDate(to))return {marks,uncertain:false};
 const lower=day(from),upper=day(to);if(upper-lower>400||upper<lower)return {marks,uncertain:false};
 const estimate=cycleEstimate(logs,settings),sorted=[...logs].sort((a,b)=>a.start_date.localeCompare(b.start_date));
 const put=(n:number,mark:CycleMark)=>{if(n>=lower&&n<=upper)(marks[date(n)]??=[]).push(mark)};
 for(const [i,log] of sorted.entries()){
  const start=day(log.start_date),next=sorted[i+1]?day(sorted[i+1].start_date)-1:Infinity;
  const end=log.end_date?day(log.end_date):log.start_only?start+settings.period_length-1:day(tehranDateKey());
  for(let n=Math.max(start,lower);n<=Math.min(end,upper,next);n++)put(n,log.start_only&&!log.end_date&&n>start?'predicted-period':'period');
 }
 const last=estimate.latest;if(!last)return {marks,uncertain:estimate.uncertain};
 const start=day(last.start_date);
 // Include the cycle preceding the visible range for PMS/fertility markers.
 const first=Math.max(1,Math.floor((lower-start-settings.period_length)/estimate.length));
 for(let next=start+first*estimate.length;next<=upper+14;next+=estimate.length){
  if(!estimate.irregular)for(let n=next+cycleOffsets.fertile;n<=next+cycleOffsets.fertileEnd;n++)put(n,n===next+cycleOffsets.ovulation?'ovulation':'fertile');
  for(let n=next+cycleOffsets.pms;n<next;n++)put(n,'pms');
  for(let n=next;n<next+settings.period_length;n++)put(n,'predicted-period');
 }
 for(const values of Object.values(marks))for(const mark of ['period','predicted-period','ovulation','fertile'] as CycleMark[])if(values.includes(mark)){values.splice(0,values.length,mark);break}
 return {marks,uncertain:estimate.uncertain};
}
export function countdown(logs:CycleLog[],settings:CycleSettings,now:string,ovulation:boolean){
 const {latest,length,irregular}=cycleEstimate(logs,settings,now);
 if(!latest||!settings.enabled||(ovulation&&irregular))return null;
 const target=day(latest.start_date)+length+(ovulation?cycleOffsets.ovulation:0);
 return target<day(now)?null:date(target);
}

// One observed cycle anchors the clock, countdown, partner card and reminders.
// Never turn a missed prediction into an observed start by wrapping the clock.
export function cycleMilestones(logs:CycleLog[],settings:CycleSettings,now=tehranDateKey()):CycleMilestone[]{
 const {latest,length,irregular}=cycleEstimate(logs,settings,now);
 if(!settings.enabled||!latest||!validCycleDate(now)||latest.start_date>now)return [];
 const next=day(latest.start_date)+length;
 // Stable tie order: period, PMS, ovulation, fertility.
 return (['period','pms','ovulation','fertile'] as const)
  .filter(kind=>!irregular||kind==='period'||kind==='pms')
  .map(kind=>{const target=next+(kind==='period'?0:cycleOffsets[kind]);return {kind,date:date(target),days:target-day(now)}})
  .filter(event=>event.date>=latest.start_date).sort((a,b)=>a.days-b.days);
}
export function cycleTimeline(logs:CycleLog[],settings:CycleSettings,now=tehranDateKey()){
 const estimate=cycleEstimate(logs,settings,now),latest=estimate.latest;
 if(!settings.enabled||!latest||latest.start_date>now)return null;
 const start=day(latest.start_date),end=start+estimate.length,elapsed=day(now)-start;
 const marks=cycleMarks(logs,{...settings,show_dots:true},latest.start_date,date(end-1)).marks;
 const days=Array.from({length:estimate.length},(_,i)=>({date:date(start+i),phase:(marks[date(start+i)]?.[0]||'other') as CyclePhase}));
 const overdue=day(now)>end;
 return {length:estimate.length,cycleDay:elapsed+1,overdue,uncertain:estimate.uncertain,
  phase:(elapsed<days.length?days[elapsed].phase:'unknown') as CyclePhase,
  milestones:cycleMilestones(logs,settings,now),
  next:cycleMilestones(logs,settings,now).find(event=>event.days>=0)||null,
  days,todayIndex:Math.min(elapsed,estimate.length-1)};
}
export type CycleTimeline=NonNullable<ReturnType<typeof cycleTimeline>>;
