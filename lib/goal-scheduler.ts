import {add,clock,key,minutes,parse,tehranDateKey,type Event} from './calendar';
import {expandEvents} from './features';

export type GoalPlan={id:string;start_date:string;deadline:string;target:number;completed:number;scheduled:number;session_minutes:number;priority:string;weekdays:string;preferred_start:string;preferred_end:string;excluded_dates:string;excluded_ranges?:string;daily_limit:number;break_minutes:number;unit:string;mode:string;status:string};
export type GoalSession={id:string;goal_id:string;date:string;start:string;end:string;status:string;source?:string};
export type GoalSuggestion={goal_id:string;date:string;start:string;end:string;minutes:number};
const jsonArray=(value:string):unknown[]=>{try{const result=JSON.parse(value);return Array.isArray(result)?result:[]}catch{return []}};
const overlaps=(a:number,b:number,c:number,d:number,rest=0)=>a<d+rest&&b+rest>c;

export function planGoals(goals:GoalPlan[],sessions:GoalSession[],events:Event[],rejections:{goal_id:string;date:string;start:string}[],availability:{start:string;end:string}[],now=new Date()):{suggestions:GoalSuggestion[];impossible:string[]}{
 const today=tehranDateKey(now),maxDeadline=goals.reduce((max,g)=>g.deadline>max?g.deadline:max,today);
 const expanded=expandEvents(events,today,key(add(parse(today),Math.min(366,Math.max(0,Math.round((+parse(maxDeadline)-+parse(today))/86400000))))));
 const work=sessions.filter(s=>s.status==='scheduled'||s.status==='accepted');
 const busy=new Map<string,[number,number][]>();
 for(const event of expanded){if(event.invitation_status==='declined'||event.transparency==='transparent')continue;const list=busy.get(event.date)||[];list.push([minutes(event.start),minutes(event.end)]);busy.set(event.date,list)}
 for(const session of work){const list=busy.get(session.date)||[];list.push([minutes(session.start),minutes(session.end)]);busy.set(session.date,list)}
 const sorted=[...goals].filter(g=>g.status==='active'&&g.mode!=='manual').sort((a,b)=>a.deadline.localeCompare(b.deadline)||({high:0,medium:1,low:2}[a.priority]??1)-({high:0,medium:1,low:2}[b.priority]??1));
 const suggestions:GoalSuggestion[]=[],impossible:string[]=[];
 const currentTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 for(const goal of sorted){
  let remaining=Math.max(0,goal.target-goal.completed-goal.scheduled);
  if(!remaining)continue;
  if(goal.deadline<today){impossible.push(goal.id);continue;}
  const weekdays=jsonArray(goal.weekdays).map(Number),excluded=jsonArray(goal.excluded_dates),excludedRanges=jsonArray(goal.excluded_ranges||'[]') as {start:string;end:string}[];
  const limit=Math.min(366,Math.max(0,Math.round((+parse(goal.deadline)-+parse(today))/86400000)));
  for(let day=0;day<=limit&&remaining>0;day++){
   const date=key(add(parse(today),day));if(date<goal.start_date||date>goal.deadline||!weekdays.includes(parse(date).getDay())||excluded.includes(date))continue;
   let daily=work.filter(s=>s.goal_id===goal.id&&s.date===date).reduce((n,s)=>n+minutes(s.end)-minutes(s.start),0);
   daily+=suggestions.filter(s=>s.goal_id===goal.id&&s.date===date).reduce((n,s)=>n+s.minutes,0);
   const start=Math.max(minutes(goal.preferred_start),...availability.map(a=>minutes(a.start)),day===0?Math.ceil((minutes(currentTime)+15)/15)*15:0);
   const end=Math.min(minutes(goal.preferred_end),...availability.map(a=>minutes(a.end)));
   if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
   const budget=Math.floor((end-start)*0.75/15)*15;
   let global=work.filter(s=>s.date===date).reduce((n,s)=>n+minutes(s.end)-minutes(s.start),0)+suggestions.filter(s=>s.date===date).reduce((n,s)=>n+s.minutes,0);
   let at=Math.ceil(start/15)*15;
   while(at+15<=end&&remaining>0&&daily<goal.daily_limit){
    const duration=Math.min(goal.session_minutes,goal.unit==='minute'?remaining:goal.session_minutes,goal.daily_limit-daily,budget-global,end-at);
    if(duration<15){at+=15;continue}
    const finish=at+duration;
    if((busy.get(date)||[]).some(([s,e])=>overlaps(at,finish,s,e,goal.break_minutes))){at+=15;continue}
    if(excludedRanges.some(range=>overlaps(at,finish,minutes(range.start),minutes(range.end)))){at+=15;continue}
    if(rejections.some(r=>r.goal_id===goal.id&&r.date===date&&r.start===clock(at))){at+=15;continue}
    suggestions.push({goal_id:goal.id,date,start:clock(at),end:clock(finish),minutes:duration});
    const list=busy.get(date)||[];list.push([at,finish]);busy.set(date,list);
    remaining-=goal.unit==='minute'?duration:1;daily+=duration;global+=duration;
    // Keep open time in each day even when a large free block remains.
    if(daily>=Math.min(goal.daily_limit,goal.session_minutes*2)||remaining<=0)break;
    at=finish+goal.break_minutes;
   }
  }
  if(remaining>0&&goal.deadline<=key(add(parse(today),366)))impossible.push(goal.id);
 }
 return {suggestions,impossible};
}
