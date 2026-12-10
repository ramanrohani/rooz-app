import {expandEvents} from './features';
import type {Event as CalendarEvent} from './calendar';

export const reminderOffsets=[0,5,10,15,30,60,1440] as const;
export type EventReminders={offsets:number[];custom:string};
const day=86400000;
export const reminderDay=(t:number)=>new Date(t+12600000).toISOString().slice(0,10);
export const tehranInstant=(date:string,time:string)=>Date.parse(date+'T'+time+':00+03:30');
export function parseEventReminders(value:unknown):EventReminders|null{
 if(!value||typeof value!=='object')return null;
 const {offsets,custom}=value as EventReminders;
 if(!Array.isArray(offsets)||offsets.length>reminderOffsets.length||offsets.some(n=>!reminderOffsets.some(v=>v===n)))return null;
 if(typeof custom!=='string')return null;
 if(custom&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(custom)||!Number.isFinite(Date.parse(custom))||new Date(custom).toISOString()!==custom))return null;
 return {offsets:[...new Set(offsets)].sort((a,b)=>a-b),custom};
}

export function eventReminderTimes(event:CalendarEvent,from:number,to:number){
 if(event.invitation_status==='declined')return [];
 const config=parseEventReminders(event.reminders);
 const offsets=config?.offsets??(event.reminder_minutes?[event.reminder_minutes]:[]);
 const recurring=event.repeat_rule&&event.repeat_rule!=='none';
 const occurrences=recurring&&offsets.length?expandEvents([event],reminderDay(from),reminderDay(to+day)):
  event.excluded_occurrence_dates?.includes(event.date)?[]:[event];
 const times=new Map<number,CalendarEvent>();
 for(const occurrence of occurrences){
  for(const minutes of offsets){
   const due=tehranInstant(occurrence.date,occurrence.start)-minutes*60000;
   if(due>=from&&(!recurring||due<=to))times.set(due,occurrence);
  }
 }
 if(config?.custom&&Date.parse(config.custom)>=from&&occurrences.length)times.set(Date.parse(config.custom),event);
 return [...times].map(([at,occurrence])=>({at,occurrence}));
}
