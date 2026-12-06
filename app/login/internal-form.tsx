'use client';
import {useState,useEffect} from 'react';
import {Eye,EyeOff,ArrowLeft,LoaderCircle,UserRound,LockKeyhole} from 'lucide-react';
export default function InternalForm(){
 const [username,setUsername]=useState('Raman'),[password,setPassword]=useState(''),[show,setShow]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  const code=new URLSearchParams(window.location.search).get('error');
  if(code)setError(({credentials:'نام کاربری یا رمز عبور درست نیست.',rate:'تلاش زیاد؛ ۱۵ دقیقه بعد دوباره امتحان کن.',setup:'تنظیمات ورود سرور کامل نیست.',request:'درخواست ورود پذیرفته نشد. صفحه را دوباره باز کن.'} as Record<string,string>)[code]||'ورود انجام نشد. دوباره تلاش کن.');
 },[]);
 return <form action="/api/auth/login" method="post" className="internal-login" onSubmit={()=>setPending(true)}>
  <label>نام کاربری
   <div className="login-field">
    <UserRound size={17}/>
    <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={e=>setUsername(e.target.value)} dir="ltr"/>
   </div>
  </label>
  <div className="account-picks">
   {['Raman','Baran'].map(n=><button type="button" key={n} className={username.toLowerCase()===n.toLowerCase()?'selected':''} onClick={()=>setUsername(n)}>{n}</button>)}
  </div>
  <label>رمز عبور
   <div className="login-field">
    <LockKeyhole size={17}/>
    <input name="password" type={show?'text':'password'} autoComplete="current-password" required minLength={12} maxLength={256} value={password} onChange={e=>setPassword(e.target.value)} dir="ltr"/>
    <button type="button" aria-label={show?'پنهان کردن رمز':'نمایش رمز'} aria-pressed={show} onClick={()=>setShow(!show)}>{show?<EyeOff size={17}/>:<Eye size={17}/>}</button>
   </div>
  </label>
  <div className="login-error-slot">{error&&<p className="form-error" role="alert">{error}</p>}</div>
  <button type="submit" className="primary login-submit" disabled={pending} aria-busy={pending}>
   {pending?<><LoaderCircle size={18} className="spin"/><span>در حال ورود…</span></>:<><span>ورود به فضای من</span><ArrowLeft size={18}/></>}
  </button>
 </form>;
}
