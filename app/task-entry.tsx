import {useId, useRef, useState, useLayoutEffect, type ReactNode} from 'react';
import {Bell, CalendarDays, Check, Plus, LoaderCircle} from 'lucide-react';

type Props = {
 title: string;
 change: (title:string)=>void;
 pending: boolean;
 shared?: boolean;
 editing?: string;
 cancel?: ()=>void;
 summary?: string;
 children: ReactNode;
};

export default function TaskEntry({title,change,pending,shared,editing,cancel,summary,children}:Props){
 const [expanded,setExpanded]=useState(false);
 const id=useId();
 const input=useRef<HTMLInputElement>(null);
 const options=shared?'مسئول و مهلت':'یادآوری کار';
 const label=editing?'ویرایش کار':shared?'کار مشترک جدید':'کار شخصی جدید';
 const save=shared?'ذخیره کار':'ذخیره کار شخصی';
 useLayoutEffect(()=>{
  if(editing){
   input.current?.focus();
   input.current?.scrollIntoView({block:'center'});
  }
 },[editing]);
 return <>
  <div className="task-entry">
   <input ref={input} aria-label={label} placeholder={label} required maxLength={150} value={title}
    enterKeyHint="done" disabled={pending} onChange={e=>change(e.target.value)}/>
   <button type="button" aria-label={options} title={options} aria-controls={id} aria-expanded={expanded}
    onClick={()=>setExpanded(!expanded)}>{shared?<CalendarDays size={19}/>:<Bell size={19}/>}</button>
   <button type="submit" className="primary" aria-label={save} title={save} disabled={pending||!title.trim()}>
    {pending?<LoaderCircle className="spin" size={18}/>:editing?<Check size={19}/>:<Plus size={20}/>}
   </button>
  </div>
  {!expanded&&summary&&<button type="button" className="task-summary" onClick={()=>setExpanded(true)}>{summary}</button>}
  <div hidden={!expanded} className="task-options" id={id}>{children}</div>
  {editing&&<button type="button" className="text-button" disabled={pending} onClick={cancel}>انصراف از ویرایش</button>}
 </>;
}
