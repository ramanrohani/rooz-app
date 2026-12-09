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
