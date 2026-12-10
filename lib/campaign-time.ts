export function zonedFields(instant:number,zone:string){
 return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant).map(({type,value})=>[type,value]));
}
export function localInstant(date:string,time:string,zone:string){
 const target=Date.parse(date+'T'+time+'Z');
 if(!Number.isFinite(target))return Number.NaN;
 const offsets=new Set<number>();
 for(const day of [-2,0,2]){
  const instant=target+day*86400000;
  const f=zonedFields(instant,zone);
  offsets.add(Date.parse(f.year+'-'+f.month+'-'+f.day+'T'+f.hour+':'+f.minute+'Z')-instant);
 }
 const matches=[...offsets].map(offset=>target-offset).filter(instant=>{
  const f=zonedFields(instant,zone);
  return f.year+'-'+f.month+'-'+f.day===date&&f.hour+':'+f.minute===time;
 });
 return matches.length===1?matches[0]:Number.NaN;
}
