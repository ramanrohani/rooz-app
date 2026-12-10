import {DatePicker} from './pickers';
import {key,today} from '../lib/calendar';
export default function JalaliPicker({label,value,change,min,max,allowFuture=false}:{label:string;value:string;change:(s:string)=>void;min?:string;max?:string;allowFuture?:boolean}){
 return <DatePicker label={label} value={value} onChange={change} min={min} max={max||(allowFuture?undefined:key(today()))} required/>;
}
