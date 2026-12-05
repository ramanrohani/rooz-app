export function completedFocusMinutes(activeMilliseconds:number){
 if(!Number.isFinite(activeMilliseconds)||activeMilliseconds<60000)return 0;
 return Math.round(activeMilliseconds/60000);
}
