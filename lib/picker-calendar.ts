import {add,parts,startMonth} from './calendar';

// Move through actual calendar boundaries. Intl supplies the length of Esfand.
export function calendarMonth(date:Date, offset:number, calendar:string){
 let first=startMonth(date,calendar);
 for(let i=0;i<Math.abs(offset);i++){
  first=startMonth(add(first,offset<0?-1:32),calendar);
 }
 return first;
}
export function calendarYearStart(date:Date, calendar:string){
 return calendarMonth(date,1-parts(date,calendar).month,calendar);
}
