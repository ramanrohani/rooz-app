import {DateTimePicker} from './pickers';
import {reminderOffsets,tehranInstant,type EventReminders} from '../lib/event-reminders';

const labels=['زمان شروع','۵ دقیقه قبل','۱۰ دقیقه قبل','۱۵ دقیقه قبل','۳۰ دقیقه قبل','۱ ساعت قبل','۱ روز قبل'];
export default function EventReminderFields({date,legacy,value,onChange,disabled}:{date:string;legacy?:number;value?:EventReminders;onChange:(value:EventReminders)=>void;disabled:boolean}){
 const config=value??{offsets:legacy?[legacy]:[],custom:''};
 const local=config.custom?new Date(Date.parse(config.custom)+12600000).toISOString():'';
 return <fieldset disabled={disabled}><legend>یادآوری رویداد</legend>
 {reminderOffsets.map((minutes,i)=><label className="cycle-check" key={minutes}><input type="checkbox" checked={config.offsets.includes(minutes)}
 onChange={e=>onChange({...config,offsets:e.target.checked?[...config.offsets,minutes]:config.offsets.filter(n=>n!==minutes)})}/>{labels[i]}</label>)}
 <DateTimePicker label="یادآوری دلخواه (تهران)" value={local?[local.slice(0,10),local.slice(11,16)]:[date,'']}
 onChange={([d,t])=>onChange({...config,custom:new Date(tehranInstant(d,t)).toISOString()})}/>
 {local&&<button type="button" onClick={()=>onChange({...config,custom:''})}>حذف یادآوری دلخواه</button>}</fieldset>
}
