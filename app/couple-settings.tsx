'use client';
import {useEffect,useState} from 'react';
import {Member} from '../lib/calendar';
import ModalDialog from './modal-dialog';

export default function CoupleSettings({partner,ready,act,toast}:{partner?:Member;ready:boolean;act:(body:any)=>Promise<any>;toast:(message:string)=>void}){
 const [invite,setInvite]=useState(''),[received,setReceived]=useState(''),[busy,setBusy]=useState(false),[confirmDisconnect,setConfirmDisconnect]=useState(false);
 useEffect(()=>{setInvite('');setReceived('')},[partner?.id]);
 async function perform(body:any){
  setBusy(true);
  try{const result=await act(body);if(result.url)setInvite(result.url);else toast('ارتباط به‌روز شد.')}
  catch(error){toast(error instanceof Error?error.message:'درخواست انجام نشد.')}
  finally{setBusy(false)}
 }
 async function copy(){try{await navigator.clipboard.writeText(invite);toast('لینک کپی شد.')}catch{toast('لینک را از کادر انتخاب و کپی کن.')}}
 async function share(){try{if(navigator.share)await navigator.share({title:'دعوت به روز',url:invite});else await copy()}catch{/* Sharing was cancelled. */}}
 async function accept(){
  let token: string;
  try{
   const url=new URL(received);
   if(url.origin!==location.origin||url.pathname!=='/account'||url.searchParams.get('mode')!=='invite'||!/^#[a-f0-9]{64}$/.test(url.hash))throw Error();
   token=url.hash.slice(1);
  }catch{toast('لینک دعوت معتبر همین سایت را وارد کن.');return}
  await perform({action:'accept',token});
 }
 return <section className="settings-card couple-settings"><h2>ارتباط دونفره</h2><p className="helper" role="status">{!ready?'در حال بررسی اتصال…':partner?'متصل به '+partner.name:'هنوز پارتنری متصل نیست.'}</p>
 {partner?<><p className="helper">با قطع ارتباط، فضای مشترک بایگانی و دسترسی هر دو نفر قطع می‌شود. اطلاعات شخصی باقی می‌ماند.</p><button type="button" className="outline-button" disabled={busy} onClick={()=>setConfirmDisconnect(true)}>قطع ارتباط</button>{confirmDisconnect&&<ModalDialog role="alertdialog" label="قطع ارتباط" className="compact-dialog" onClose={()=>setConfirmDisconnect(false)}><div className="section-heading"><h2>قطع ارتباط با {partner.name}</h2><button type="button" onClick={()=>setConfirmDisconnect(false)} aria-label="بستن">×</button></div><p className="helper">ارتباط با {partner.name} قطع شود؟ فضای مشترک بایگانی می‌شود و اطلاعات شخصی هر دو نفر باقی می‌ماند.</p><div className="modal-actions"><button type="button" className="danger-button" disabled={busy} onClick={async()=>{setConfirmDisconnect(false);await perform({action:'disconnect',confirm:true})}}>تأیید قطع ارتباط</button><button type="button" className="outline-button compact-btn" onClick={()=>setConfirmDisconnect(false)}>انصراف</button></div></ModalDialog>}</>:<>
 <button className="primary" disabled={!ready||busy} onClick={()=>perform({action:'invite'})}>ساخت لینک دعوت</button>
 {invite&&<><label>لینک دعوت<input readOnly value={invite} onFocus={e=>e.target.select()}/></label><div className="choice-row"><button className="outline-button" onClick={copy}>کپی لینک</button><button className="outline-button" onClick={share}>اشتراک‌گذاری</button></div><p className="helper">یک‌بارمصرف؛ تا ۲۴ ساعت معتبر.</p></>}
 <label>لینک دعوت دریافت‌شده<input type="url" value={received} onChange={e=>setReceived(e.target.value)} placeholder="https://…/account?mode=invite#…"/></label><p className="helper">با پذیرش، یک فضای مشترک با فرستندهٔ لینک ایجاد می‌شود.</p><button className="outline-button" disabled={!ready||busy||!received} onClick={accept}>تأیید و پذیرش دعوت</button>
 </>}
 </section>;
}
