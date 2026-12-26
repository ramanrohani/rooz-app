export type Member={id:string;slot:number;name:string;available_start:string;available_end:string;free_until?:string};
export type Event={color?:string;id:string;owner_id:string;offline_personal?:boolean;title:string;date:string;end_date?:string;all_day?:boolean;ends_at_midnight?:boolean;end_time_final?:string;start:string;end:string;category:string;notes:string;visibility:string;shared:number;revision:number;repeat_rule?:string;repeat_until?:string;rrule_raw?:string[];recurrence_readonly?:boolean;recurrence_unsupported?:boolean;excluded_occurrence_dates?:string[];is_recurrence_exception?:boolean;recurring_event_id?:string;reminder_minutes?:number;reminders?:{offsets:number[];custom:string};invitation_status?:string;proposed_date?:string;proposed_start?:string;proposed_end?:string;proposal_by?:string;source_date?:string;is_goal_session?:boolean;goal_id?:string;session_source?:string;transparency?:string;external_source?:string;calendar_name?:string;read_only_remote?:boolean;google_sync?:boolean;has_conflict?:boolean};
// Cursor fields are already visible in a calendar goal session, even when its
// partner-private IDs/title are intentionally replaced by a busy alias.
export type GoalCalendarCursor=[date:string,start:string,end:string,owner:string];
export const goalCalendarPageSize=500;
export function validGoalCalendarCursor(value:unknown):value is GoalCalendarCursor{
 if(!Array.isArray(value)||value.length!==4)return false;
 const [date,start,end,owner]=value;
 const time=(v:unknown)=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date
  &&time(start)&&time(end)&&start<end&&typeof owner==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(owner);
}
export function compareGoalCalendarCursor(a:GoalCalendarCursor,b:GoalCalendarCursor){
 for(let i=0;i<a.length;i++){if(a[i]<b[i])return -1;if(a[i]>b[i])return 1}
 return 0;
}
export const fa=(n:number|string)=>new Intl.NumberFormat('fa-IR',{useGrouping:false}).format(Number(n));
export const key=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const parse=(s:string)=>new Date(s+'T12:00:00');
const tehranFormatter=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
export function tehranDateKey(now=new Date()){
 const fields=Object.fromEntries(tehranFormatter.formatToParts(now).map(({type,value})=>[type,value]));
 return [fields.year,fields.month,fields.day].join('-');
}
export const today=()=>parse(tehranDateKey());
export const add=(d:Date,n:number)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
export const parts=(d:Date,cal='persian')=>Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-'+cal,{year:'numeric',month:'numeric',day:'numeric'}).formatToParts(d).map(p=>[p.type,Number(p.value)]));
export const startMonth=(d:Date,cal='persian')=>add(d,1-parts(d,cal).day);
export const startWeek=(d:Date)=>add(d,-((d.getDay()+1)%7));
export const fmt=(d:Date,opts:Intl.DateTimeFormatOptions={},cal='persian')=>new Intl.DateTimeFormat(cal==='persian'?'fa-IR':'en-GB',{calendar:cal,...opts}).format(d);
export const minutes=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3));
export const clock=(m:number)=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
export function availability(member:Member){
 const start=Math.max(0,minutes(member.available_start||'06:00')),end=Math.min(24*60,minutes(member.available_end||'24:00'));
 return end>start?[start,end]:null;
}
export function freeSlots(members:Member[],events:Event[],date:string,duration=30,now=new Date()){
 if(members.length!==2)return [];
 const ranges=members.map(availability);if(ranges.some(range=>!range))return [];
 let a=Math.max(...ranges.map(range=>range![0])),b=Math.min(...ranges.map(range=>range![1]));
 if(b<=a)return [];
 const current=tehranDateKey(now);if(date<current)return [];if(date===current){const fields=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(({type,value})=>[type,value]));const minute=Number(fields.hour)*60+Number(fields.minute)+(Number(fields.second)>0||now.getMilliseconds()>0?1:0);a=Math.max(a,Math.ceil(minute/30)*30)}
 const busy=events.filter(e=>e.date===date&&e.invitation_status!=='declined'&&e.transparency!=='transparent').map(e=>[minutes(e.start),minutes(e.end)]).sort((x,y)=>x[0]-y[0]);
 let free:number[][]=[],p=a;for(const [s,e] of busy){if(e<=p||s>=b)continue;if(s>p&&s-p>=duration)free.push([p,Math.min(s,b)]);p=Math.max(p,e);if(p>=b)break}if(b-p>=duration)free.push([p,b]);return free;
}
