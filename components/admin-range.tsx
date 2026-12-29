import {createRoot, type Root} from 'react-dom/client';
import {DateRangePicker,PickerCalendar,PickerTimeZone} from '../app/pickers';

class AdminRange extends HTMLElement{
 private root:Root|null=null;
 connectedCallback(){this.root=createRoot(this);this.renderControl()}
 disconnectedCallback(){this.root?.unmount();this.root=null}
 private renderControl(){
  const en=document.documentElement.lang==='en';
  this.root?.render(<PickerTimeZone.Provider value="UTC"><PickerCalendar.Provider value={en?'gregory':'persian'}><DateRangePicker label={en?'Date range':'بازهٔ تاریخ'} value={[this.dataset.from!,this.dataset.to!]} max={this.dataset.max} onChange={([from,to])=>{this.dataset.from=from;this.dataset.to=to;this.renderControl()}}/></PickerCalendar.Provider></PickerTimeZone.Provider>);
 }
}
customElements.define('rooz-date-range',AdminRange);
import {DateTimePicker} from '../app/pickers';

class AdminDateTime extends HTMLElement{
 private root:Root|null=null;
 connectedCallback(){this.root=createRoot(this);this.renderControl()}
 disconnectedCallback(){this.root?.unmount();this.root=null}
 private renderControl(){
  const en=document.documentElement.lang==='en';
  this.root?.render(<PickerTimeZone.Provider value={this.dataset.zone||'UTC'}><PickerCalendar.Provider value={en?'gregory':'persian'}>
   <DateTimePicker label={this.dataset.label||'Date and time'} value={[this.dataset.date||'',this.dataset.time||'']}
    onChange={([date,time])=>{this.dataset.date=date;this.dataset.time=time;this.renderControl()}}/>
  </PickerCalendar.Provider></PickerTimeZone.Provider>);
 }
}
customElements.define('rooz-date-time',AdminDateTime);

export {localInstant,zonedFields} from '../lib/campaign-time';
export {add,fmt,key,parse,startMonth,startWeek,today} from '../lib/calendar';
