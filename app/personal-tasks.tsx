'use client';
import {DateTimePicker} from './pickers';
import {useLayoutEffect,useRef,useState} from 'react';
import {Check,Pencil,Trash2} from 'lucide-react';
import {PersonalTask} from '../lib/features';
import {fa,fmt} from '../lib/calendar';
import TaskEntry from './task-entry';
import ModalDialog from './modal-dialog';

export default function PersonalTasks({tasks,act,toast}:{tasks:PersonalTask[];act:(body:any)=>Promise<any>;toast:(message:string)=>void}){
 const [editing,setEditing]=useState<PersonalTask|null>(null);
 function clear(){setEditing(null);setTitle('');setCount(0);setInterval(60);setDate('');setTime('09:00')}
 const [title,setTitle]=useState(''),[date,setDate]=useState(''),[time,setTime]=useState('09:00');
 const [count,setCount]=useState(0),[interval,setInterval]=useState(60),[pending,setPending]=useState(false),[confirmDelete,setConfirmDelete]=useState<PersonalTask|null>(null);
 const reminderControl=useRef<HTMLSelectElement>(null),anchor=useRef<number|null>(null);
 useLayoutEffect(()=>{
  if(anchor.current===null)return;
  // Safari does not support overflow-anchor. Preserve the control's position
  // when reminder fields resize the document, including a keyboard viewport.
  const top=anchor.current;anchor.current=null;
  const frame=requestAnimationFrame(()=>{
   const control=reminderControl.current;if(!control)return;
   const box=control.getBoundingClientRect(),height=window.visualViewport?.height||window.innerHeight;
   if(box.top<0||box.bottom>height-90)control.scrollIntoView({block:'center',behavior:'auto'});
   else if(Math.abs(box.top-top)>1)window.scrollBy(0,box.top-top);
  });
  return()=>cancelAnimationFrame(frame);
 },[count]);
 async function perform(body:any){
  setPending(true);
  try{await act(body);return true}catch(error){toast(error instanceof Error?error.message:'ذخیره نشد؛ دوباره امتحان کن.');return false}finally{setPending(false)}
 }
 return <><form className="task-compose" noValidate onSubmit={async e=>{
  e.preventDefault();
  if(pending)return;
  if(!title.trim()){toast('عنوان کار را وارد کن.');return}
  if(count>0&&(!date||!time)){toast('تاریخ و ساعت یادآوری را وارد کن.');return}
  if(await perform({action:'personal_save',id:editing?.id,revision:editing?.revision,title,date,time,reminder_count:count,interval_minutes:interval}))clear();
 }}>
  <TaskEntry editing={editing?.id} cancel={clear} title={title} change={setTitle} pending={pending} summary={count?fa(count)+' یادآوری'+(date?' · '+fmt(new Date(date+'T12:00:00'),{month:'long',day:'numeric'})+' · '+time.replace(/\d/g,d=>fa(d)):' · انتخاب زمان'):undefined}>
  <p className="helper">فقط خودت این کارها را می‌بینی. یادآوری‌ها به تلگرام خودت فرستاده می‌شوند.</p>
  <label>تعداد یادآوری<select ref={reminderControl} value={count} onChange={e=>{anchor.current=e.target.getBoundingClientRect().top;setCount(Number(e.target.value))}}>
   <option value={0}>خاموش</option>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>{fa(i+1)} بار</option>)}
  </select></label>
  {count>0&&<><DateTimePicker label="زمان اولین یادآوری (تهران)" value={[date,time]} onChange={([d,t])=>{setDate(d);setTime(t)}}/>
  {count>1&&<label>فاصلهٔ یادآوری‌ها<select value={interval} onChange={e=>setInterval(Number(e.target.value))}>{[[15,'۱۵ دقیقه'],[30,'۳۰ دقیقه'],[60,'۱ ساعت'],[120,'۲ ساعت'],[1440,'۱ روز']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
  <p className="helper">با انجام دادن یا حذف کار، یادآوری‌های بعدی متوقف می‌شوند.</p></>}
  </TaskEntry>
 </form><div className="section-heading"><h2>{fa(tasks.filter(task=>!task.done).length)} کار باقی‌مانده</h2><span className="muted-label">{fa(tasks.filter(task=>task.done).length)} انجام‌شده</span></div><div className="task-list">{tasks.map(task=><article className={'task-card '+(task.done?'done':'')} key={task.id}>
  <button aria-label={task.done?'انجام نشده':'انجام شد'} className="task-check" disabled={pending} onClick={()=>perform({action:'personal_toggle',id:task.id,revision:task.revision,done:!task.done})}>{!!task.done&&<Check className="task-checkmark" size={16}/>}</button>
  <div><strong>{task.title}</strong><small>{task.reminder_count?fa(task.reminder_count)+' یادآوری · '+fmt(new Date(task.remind_at),{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}):'بدون یادآوری'}</small></div>
  <button aria-label="ویرایش کار شخصی" disabled={pending} onClick={()=>{
   setEditing(task);setTitle(task.title);setCount(task.reminder_count);setInterval(task.interval_minutes);
   setDate(task.remind_at?.slice(0,10)||'');setTime(task.remind_at?.slice(11,16)||'09:00');
  }}><Pencil size={16}/></button>
  <button aria-label="حذف کار شخصی" disabled={pending} onClick={()=>setConfirmDelete(task)}><Trash2 size={16}/></button>
  </article>)}{!tasks.length&&<div className="empty"><Check size={28}/><strong>اولین کار شخصی‌ات را ثبت کن.</strong></div>}</div>{confirmDelete&&<ModalDialog role="alertdialog" label="حذف کار شخصی" className="compact-dialog" onClose={()=>setConfirmDelete(null)}><div className="section-heading"><h2>حذف کار شخصی</h2><button type="button" onClick={()=>setConfirmDelete(null)} aria-label="بستن">×</button></div><p className="helper">آیا «{confirmDelete.title}» حذف شود؟</p><div className="modal-actions"><button type="button" className="danger-button" disabled={pending} onClick={async()=>{if(await perform({action:'personal_delete',id:confirmDelete.id,revision:confirmDelete.revision}))setConfirmDelete(null)}}>تأیید حذف</button><button type="button" className="outline-button compact-btn" onClick={()=>setConfirmDelete(null)}>انصراف</button></div></ModalDialog>}</>;
}
