import {Event,Member,add,parse,key,parts,today,minutes,clock,freeSlots} from './calendar';
export type Task={id:string;title:string;created_by:string;assignee:string;due:string;done:number;revision:number};
export type Comment={id:string;event_id:string;owner_id:string;body:string;created_at:string};
export type Milestone={id:string;title:string;date:string;calendar:string;annual:number;owner_id:string};
export type PersonalTask={id:string;title:string;remind_at:string;reminder_count:number;interval_minutes:number;done:number;revision:number};
export type ExtraData={personal_tasks:PersonalTask[];tasks:Task[];comments:Comment[];milestones:Milestone[]};
const rruleDays=['SU','MO','TU','WE','TH','FR','SA'] as const;
function parseRruleUntil(raw:string){
 const m=raw.trim().match(/^(\d{4})(\d{2})(\d{2})/);
 return m?`${m[1]}-${m[2]}-${m[3]}`:'';
}
// A caller must not classify an incompletely expanded recurrence as free time.
export class RecurrenceExpansionIncomplete extends Error {}
type RecurrenceWork={remaining:number;incomplete?:true};
function expandCustomRrule(e:Event,from:string,to:string,excluded:Set<string>,work:RecurrenceWork,requireComplete:boolean):string[]{
 const line=(e.rrule_raw||[]).find(l=>/^RRULE:/i.test(l));
 if(!line)return e.date>=from&&e.date<=to&&!excluded.has(e.date)?[e.date]:[];
 const kv=Object.fromEntries(line.replace(/^RRULE:/i,'').split(';').map(p=>{const eq=p.indexOf('=');return eq>-1?[p.slice(0,eq).toUpperCase(),p.slice(eq+1).toUpperCase()]:[p.toUpperCase(),'']}));
 const freq=kv.FREQ||'',interval=Math.max(1,Number(kv.INTERVAL||'1')),maxCount=kv.COUNT?Math.max(1,Number(kv.COUNT)):Infinity;
 const until=kv.UNTIL?parseRruleUntil(kv.UNTIL):(e.repeat_until||'');
 const last=until&&until<to?until:to;
 if(last<e.date||last<from)return [];
 const byDay=(kv.BYDAY?kv.BYDAY.split(',').filter(Boolean):[]).map(t=>{const m=t.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);return m?{ord:m[1]?Number(m[1]):0,dow:rruleDays.indexOf(m[2] as typeof rruleDays[number])}:null}).filter(Boolean) as {ord:number;dow:number}[];
 const byMonthDay=kv.BYMONTHDAY?kv.BYMONTHDAY.split(',').map(Number).filter(Number.isFinite):[];
 const byMonth=kv.BYMONTH?kv.BYMONTH.split(',').map(Number).filter(Number.isFinite):[];
 const start=parse(e.date),startDom=start.getDate(),startMon=start.getMonth()+1,startYear=start.getFullYear(),startDow=start.getDay();
 const firstOffset=Math.max(0,Math.round((+parse(from)-+start)/86400000));
 const lastOffset=Math.round((+parse(last)-+start)/86400000);
 if(!Number.isInteger(firstOffset)||!Number.isInteger(lastOffset)||!Number.isInteger(interval)||!Number.isFinite(interval)||Number.isNaN(maxCount)){
  if(requireComplete)throw new RecurrenceExpansionIncomplete('Invalid recurrence');
  return [];
 }
 const maxSpan=Math.min(firstOffset+1462,lastOffset);
 const out:string[]=[];let count=0;
 const startWeekBase=+start-startDow*86400000;
 const matches=(i:number)=>{
  const d=add(start,i),mon=d.getMonth()+1,dom=d.getDate(),dow=d.getDay();
  if(byMonth.length&&!byMonth.includes(mon))return false;
  let ok=false;
  if(freq==='DAILY')ok=i%interval===0&&(!byDay.length||byDay.some(b=>b.dow===dow));
  else if(freq==='WEEKLY'){const wDiff=Math.round(((+d-dow*86400000)-startWeekBase)/(7*86400000));if(wDiff>=0&&wDiff%interval===0)ok=byDay.length?byDay.some(b=>b.dow===dow):dow===startDow}
  else if(freq==='MONTHLY'){const mDiff=(d.getFullYear()-startYear)*12+(mon-startMon);if(mDiff>=0&&mDiff%interval===0){if(byMonthDay.length)ok=byMonthDay.includes(dom);else if(byDay.length)ok=byDay.some(b=>{if(b.dow!==dow)return false;if(!b.ord)return true;if(b.ord>0)return Math.ceil(dom/7)===b.ord;const dim=new Date(d.getFullYear(),mon,0).getDate();return Math.ceil((dim-dom+1)/7)===Math.abs(b.ord)});else ok=dom===startDom}}
  else if(freq==='YEARLY'){const yDiff=d.getFullYear()-startYear;if(yDiff>=0&&yDiff%interval===0)ok=(byMonth.length?byMonth.includes(mon):mon===startMon)&&(byMonthDay.length?byMonthDay.includes(dom):dom===startDom)}
  return ok;
 };
 // COUNT limits generated occurrences, not those left after exclusions. If it
 // cannot bind even against the number of elapsed calendar days, skip the prefix.
 if(maxCount<=lastOffset&&firstOffset>0){
  if(freq==='DAILY'&&!byMonth.length){
   // A weekday mask on an interval sequence repeats after at most seven steps.
   const steps=Math.floor((firstOffset-1)/interval)+1;
   const block=Math.floor(steps/7),tail=steps%7;
   for(let j=0;j<7;j++)if(!byDay.length||byDay.some(b=>b.dow===(startDow+(j*interval)%7)%7))count+=block+Number(j<tail);
  }else{
   // This shared budget bounds the work across all complex counted histories.
   // An exhausted prefix is unknown, not an empty (free) calendar.
   const stride=freq==='DAILY'?interval:1;
   for(let i=0;i<firstOffset&&count<maxCount;i+=stride){
    if(--work.remaining<0)throw new RecurrenceExpansionIncomplete('Recurrence counting budget exceeded');
    if(matches(i))count++;
   }
  }
 }
 for(let i=firstOffset;i<=maxSpan&&count<maxCount;i++){
  if(!matches(i))continue;
  count++;
  const k=key(add(start,i));
  if(k>=from&&k<=last&&!excluded.has(k))out.push(k);
 }
 if(maxSpan<lastOffset&&count<maxCount){
  if(requireComplete)throw new RecurrenceExpansionIncomplete('Recurrence range exceeds visible budget');
  work.incomplete=true;
 }
 return out;
}
export type EventExpansion=Event[]&{incompleteRecurrence?:true};
export function expandEvents(rows:Event[],from:string,to:string,requireComplete=false){
 const result:EventExpansion=[];
 const work:RecurrenceWork={remaining:100000};
 for(const e of rows){
  if(e.recurrence_unsupported&&e.date<=to&&e.invitation_status!=='declined'&&e.transparency!=='transparent'){
   if(requireComplete)throw new RecurrenceExpansionIncomplete('Unsupported recurrence');
   result.incompleteRecurrence=true;
  }
  const excluded=new Set(e.excluded_occurrence_dates||[]);
  if(!e.repeat_rule||e.repeat_rule==='none'){
   if(e.end_date&&e.end_date>e.date){
    if(e.end_date<from||e.date>to)continue;
    const first=parse(e.date>from?e.date:from),stop=e.end_date<to?e.end_date:to;
    if(key(add(first,366))<stop){
     if(requireComplete)throw new RecurrenceExpansionIncomplete('Multi-day range exceeds visible budget');
     result.incompleteRecurrence=true;
    }
    for(let i=0;i<=366;i++){
     const d=add(first,i),k=key(d);if(k>stop)break;
     if(excluded.has(k))continue;
     if(e.all_day){result.push({...e,date:k,start:'00:00',end:'23:59',source_date:e.date});continue}
     const s=k===e.date?e.start:'00:00',endT=k===e.end_date?(e.end_time_final||e.end):'23:59';
     if(endT>s)result.push({...e,date:k,start:s,end:endT,source_date:e.date});
    }
    continue;
   }
   if(e.date>=from&&e.date<=to&&!excluded.has(e.date))result.push(e);
   continue;
  }
  if(e.repeat_rule==='custom_rrule'){
   try{for(const k of expandCustomRrule(e,from,to,excluded,work,requireComplete))result.push({...e,date:k,source_date:e.date});if(work.incomplete)result.incompleteRecurrence=true}
   catch(error){
    if(requireComplete||!(error instanceof RecurrenceExpansionIncomplete))throw error;
    // Listing remains useful for other events; omit only the unproven series.
    result.incompleteRecurrence=true;
    if(e.date>=from&&e.date<=to&&!excluded.has(e.date))result.push({...e,recurrence_unsupported:true});
   }
   continue;
  }
  const start=parse(e.date),last=e.repeat_until&&e.repeat_until<to?e.repeat_until:to;
  if(last<from)continue;
  // Bound work by the requested window, not by the age of the original series.
  // Keep i relative to DTSTART so weekly phase and month-end rules are unchanged.
  const minOffset=Math.max(0,Math.round((+parse(from)-+start)/86400000));
  const lastOffset=Math.round((+parse(last)-+start)/86400000);
  const maxDays=Math.min(minOffset+(e.repeat_until?366:1462),lastOffset);
  if(maxDays<lastOffset){
   if(requireComplete)throw new RecurrenceExpansionIncomplete('Recurrence range exceeds visible budget');
   result.incompleteRecurrence=true;
  }
  for(let i=minOffset;i<=maxDays;i++){let d=add(start,i),k=key(d);if(k>last)break;if(k<from||excluded.has(k))continue;
   if(e.repeat_rule==='daily'||e.repeat_rule==='daily_except_friday'&&d.getDay()!==5||e.repeat_rule==='weekly'&&i%7===0||e.repeat_rule==='monthly'&&d.getDate()===start.getDate())result.push({...e,date:k,source_date:e.date});
  }
 }
 return result.sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
}
export function conflictsFor(draft:Partial<Event>,events:Event[],me:string){
 if(!draft.date||!draft.start||!draft.end||draft.transparency==='transparent')return [];
 return events.filter(e=>e.id!==draft.id&&e.invitation_status!=='declined'&&e.transparency!=='transparent'&&e.date===draft.date&&e.start<draft.end!&&e.end>draft.start!&&(draft.shared||e.owner_id===me||e.shared&&['none','accepted'].includes(e.invitation_status||'none')));
}
export function nextMilestone(m:Milestone,base=today()){
 if(!m.annual)return m.date>=key(base)?{date:m.date,days:Math.round((+parse(m.date)-+base)/86400000)}:null;
 const p=parts(parse(m.date),m.calendar);for(let i=0;i<1462;i++){let d=add(base,i),q=parts(d,m.calendar);if(q.month===p.month&&q.day===p.day)return{date:key(d),days:i}}return null;
}
export const normalize=(s:string)=>s.replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.includes(c)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(c):'٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/‌/g,' ').replace(/\s+/g,' ').trim();
const numberWords:Record<string,string>={'یک':'1','دو':'2','سه':'3','چهار':'4','پنج':'5','شش':'6','هفت':'7','هشت':'8','نه':'9','ده':'10','یازده':'11','دوازده':'12'};
const withNumbers=(s:string)=>s.replace(/\b___\b/g,'').split(' ').map(w=>numberWords[w]||w).join(' ');
export function quickParse(input:string,base=today()){
 let s=withNumbers(normalize(input).replace(/سه شنبه/g,'سهشنبه').replace(/دو شنبه/g,'دوشنبه').replace(/یک شنبه/g,'یکشنبه')),date=key(base),foundDay=false,warnings:string[]=[];
 const explicit=s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
 if(explicit){const [_,y,m,d]=explicit;let candidate='';if(+y>=1700){candidate=`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;if(Number.isNaN(Date.parse(candidate))||new Date(candidate).toISOString().slice(0,10)!==candidate)candidate=''}else{const begin=new Date(+y+621,1,15,12);for(let i=0;i<410;i++){let dt=add(begin,i),p=parts(dt);if(p.year===+y&&p.month===+m&&p.day===+d){candidate=key(dt);break}}}if(!candidate)return{error:'تاریخ نوشته‌شده معتبر نیست.'};date=candidate;foundDay=true;s=s.replace(explicit[0],'')}
 else if(s.includes('پس فردا')){date=key(add(base,2));s=s.replace('پس فردا','');foundDay=true}
 else if(s.includes('فردا')){date=key(add(base,1));s=s.replace('فردا','');foundDay=true}
 else if(s.includes('امروز')){s=s.replace('امروز','');foundDay=true}
 else{const days=[['پنجشنبه',4],['پنج شنبه',4],['چهارشنبه',3],['چهار شنبه',3],['سهشنبه',2],['دوشنبه',1],['دو شنبه',1],['یکشنبه',0],['یک شنبه',0],['جمعه',5],['شنبه',6]] as const;for(const [name,day] of days){if(s.includes(name)){let delta=(day-base.getDay()+7)%7;if(s.includes('هفته آینده')||s.includes('هفته بعد'))delta+=7;date=key(add(base,delta));s=s.replace(name,'').replace(/هفته (آینده|بعد)/,'');foundDay=true;break}}}
 let range=s.match(/(?:ساعت\s*)?(\d{1,2})(?::(\d{2}))?\s*(?:تا|الی|-)\s*(\d{1,2})(?::(\d{2}))?/);
 let single=s.match(/ساعت\s*(\d{1,2})(?::(\d{2}))?/);if(!range&&!single)return{error:'ساعت را مشخص کن؛ مثلاً «فردا ساعت ۱۸ تا ۲۰ پیاده‌روی».'};
 let sh=Number(range?.[1]??single?.[1]),sm=Number(range?.[2]??single?.[2]??0),eh=range?Number(range[3]):sh+1,em=range?Number(range[4]||0):sm;
 const evening=/عصر|شب|شام|بعد از ظهر/.test(s);if(evening){if(sh<12)sh+=12;if(eh<12)eh+=12}else if(sh<12)warnings.push('ساعت کمتر از ۱۲ به‌صورت صبح در نظر گرفته شده؛ قبل از ثبت بررسی کن.');
 if(sh>23||eh>23||sm>59||em>59||eh*60+em<=sh*60+sm)return{error:'بازهٔ ساعت معتبر نیست؛ شروع و پایان باید در همان روز باشند.'};
 s=s.replace((range||single)![0],'').replace(/عصر|شب|بعد از ظهر|صبح|برای|با هم|دونفره/g,'').trim();if(!foundDay)warnings.push('تاریخ مشخص نشده؛ امروز انتخاب شده است.');
 return{draft:{title:s||'برنامهٔ جدید',date,start:clock(sh*60+sm),end:clock(eh*60+em)},warnings};
}
export function parsePlanner(input:string){
 const s=withNumbers(normalize(input));
 let hours:number|undefined,minutes:number|undefined;
 for(const match of s.matchAll(/\d+/g)){
  let unitStart=match.index+match[0].length;
  while(s[unitStart]===' ')unitStart++;
  if(s.startsWith('ساعت',unitStart)){
   hours=Number(match[0]);
   break;
  }
  if(minutes===undefined&&s.startsWith('دقیقه',unitStart))minutes=Number(match[0]);
 }
 const requestedDuration=hours===undefined?(minutes??60):hours*60;
 const duration=s.includes('نیم ساعت')?30:requestedDuration;
 if(duration<15||duration>720)return{error:'مدت را بین ۱۵ دقیقه و ۱۲ ساعت انتخاب کن.'};
 return{duration,nextWeek:/هفته آینده|هفته بعد/.test(s),evening:/عصر|شب/.test(s)};
}
export function suggestedSlotSnapshot(members:Member[],rows:Event[],duration:number,nextWeek=false,evening=false){
 const base=today(),offset=nextWeek?7-((base.getDay()+1)%7):0,first=add(base,offset),last=add(first,nextWeek?6:6-((base.getDay()+1)%7));
 const events=expandEvents(rows,key(first),key(last)),result:{date:string;range:number[]}[]=[];
 if(events.incompleteRecurrence)return {complete:false,slots:result};
 for(let d=first;d<=last;d=add(d,1)){for(let [a,b] of freeSlots(members,events,key(d),duration)){if(evening)a=Math.max(a,17*60);if(b-a>=duration)result.push({date:key(d),range:[a,a+duration]})}}
 return {complete:true,slots:result.slice(0,6)};
}
export function suggestedSlots(members:Member[],rows:Event[],duration:number,nextWeek=false,evening=false){
 return suggestedSlotSnapshot(members,rows,duration,nextWeek,evening).slots;
}
