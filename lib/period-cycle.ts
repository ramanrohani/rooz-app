export type CycleLog={id:string;start_date:string;end_date:string;flow:string;symptoms:string[];mood:string;note?:string};
export type CycleSettings={enabled:boolean;show_dots:boolean;cycle_length:number;period_length:number};
export type CycleMark='period'|'predicted-period'|'pms'|'fertile'|'ovulation';
export const validCycleDate=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const day=(value:string)=>Date.parse(value+'T00:00:00Z')/86400000;
const date=(value:number)=>new Date(value*86400000).toISOString().slice(0,10);
const median=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]};
export function cycleMarks(logs:CycleLog[],settings:CycleSettings,from:string,to:string){
 const marks:Record<string,CycleMark[]>={};
 if(!settings.enabled||!settings.show_dots||!validCycleDate(from)||!validCycleDate(to))return {marks,uncertain:false};
 const lower=day(from),upper=day(to);
 if(upper-lower>400||upper<lower)return {marks,uncertain:false};
 const put=(n:number,mark:CycleMark)=>{if(n<lower||n>upper)return;const key=date(n);(marks[key]??=[]).push(mark)};
 const sorted=[...logs].sort((a,b)=>a.start_date.localeCompare(b.start_date));
 const starts=sorted.map(l=>day(l.start_date));
 const gaps=starts.slice(1).map((n,i)=>n-starts[i]).filter(n=>n>=15&&n<=90);
 const cycleLength=gaps.length?median(gaps.slice(-6)):settings.cycle_length;
 const uncertain=gaps.length<2||Math.max(...gaps.slice(-6))-Math.min(...gaps.slice(-6))>7;
 for(const log of sorted){const start=day(log.start_date),end=day(log.end_date||new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran"}).format(new Date()));for(let n=Math.max(start,lower);n<=Math.min(end,upper);n++)put(n,'period')}
 if(!starts.length||sorted.some(log=>!log.end_date))return {marks,uncertain};
 const last=starts.at(-1)!;
 // Only project forward from the latest observation; older guesses never override recorded starts.
 for(let next=last+cycleLength;next<=upper+20&&next<=last+cycleLength*4;next+=cycleLength){
  if(next<=last||next<lower-20)continue;
  const ovulation=next-14;
  for(let n=ovulation-5;n<=ovulation+1;n++)if(!uncertain)put(n,n===ovulation?'ovulation':'fertile');
  for(let n=next-7;n<next;n++)put(n,'pms');
  for(let n=next;n<next+settings.period_length;n++)put(n,'predicted-period');
 }
 for(const values of Object.values(marks)){
  if(values.includes('period'))values.splice(0,values.length,'period');
  else if(values.includes('predicted-period'))values.splice(0,values.length,'predicted-period');
  else if(values.includes('ovulation'))values.splice(0,values.length,'ovulation');
  else if(values.includes('fertile'))values.splice(0,values.length,'fertile');
 }
 return {marks,uncertain};
}

export function countdown(logs:CycleLog[],settings:CycleSettings,now:string,ovulation:boolean){
 const sorted=[...logs].sort((a,b)=>a.start_date.localeCompare(b.start_date));
 const latest=sorted.at(-1);
 if(!latest||!latest.end_date)return null;
 const intervals=sorted.slice(1).map((log,i)=>day(log.start_date)-day(sorted[i].start_date)).slice(-6);
 if(ovulation&&(intervals.length<2||Math.max(...intervals)-Math.min(...intervals)>7||intervals.some(gap=>gap<15||gap>90)))return null;
 const usable=intervals.filter(gap=>gap>=15&&gap<=90);
 const length=usable.length?median(usable):settings.cycle_length;
 const next=day(latest.start_date)+length;
 if(next<day(now))return null;
 const target=ovulation?next-14:next;
 return target<day(now)?null:date(target);
}
