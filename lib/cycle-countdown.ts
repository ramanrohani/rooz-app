// Pure countdown selection for cycle forecasts. Inputs are Gregorian YYYY-MM-DD keys
// (the same keys produced by tehranDateKey); calendar-day arithmetic is done in UTC so
// the result never depends on the device time zone or on daylight-saving changes.
export type CycleCountdownInput={period:string|null;ovulation:string|null;activeDay:number|null};
export type CycleCountdown={phase:'active'|'ovulation'|'period'|'none';index:0|1;days:number|null;today:boolean};
const dayNumber=(value:string)=>Date.parse(value+'T00:00:00Z')/86400000;
/** Whole calendar days from `now` to `target`; null when unknown, invalid or already past. */
export function daysUntil(target:string|null|undefined,now:string){
 if(!target)return null;
 const days=dayNumber(target)-dayNumber(now);
 return Number.isInteger(days)&&days>=0?days:null;
}
/**
 * Chooses which forecast the cycle summary should lead with.
 * - During a period: the current period day is shown.
 * - After the period ends: days until the estimated ovulation.
 * - After ovulation (or when ovulation is not estimated for an irregular cycle): days until the next period.
 * - When every estimate is in the past: nothing is assumed; the caller shows that no estimate is available.
 * Index 0 is the next period and index 1 is ovulation, matching the ring order.
 */
export function nearestCycleEvent(value:CycleCountdownInput,now:string):CycleCountdown{
 const period=daysUntil(value.period,now),ovulation=daysUntil(value.ovulation,now);
 if(value.activeDay)return {phase:'active',index:0,days:period,today:false};
 if(ovulation!==null&&(period===null||ovulation<=period))return {phase:'ovulation',index:1,days:ovulation,today:ovulation===0};
 if(period!==null)return {phase:'period',index:0,days:period,today:period===0};
 return {phase:'none',index:0,days:null,today:false};
}
