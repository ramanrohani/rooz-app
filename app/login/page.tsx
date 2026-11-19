import {env} from 'cloudflare:workers';
import InternalForm from './internal-form';
import {CalendarDays,ShieldCheck,Users,ArrowLeft,Clock3} from 'lucide-react';
import {getChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
export const dynamic='force-dynamic';
export default async function Login(){
 const user=await getChatGPTUser();if(user)redirect('/');
 return <main className="login-page"><div className="login-decoration"/><section className="login-card"><a href="/login" className="login-brand"><span className="brand-mark"><CalendarDays size={28}/></span><strong>روز<small>ROOZ TOGETHER</small></strong></a><span className="login-label">فضای خصوصی دو نفره</span><h1>روزهای بهتر،<br/>از کنار هم بودن شروع می‌شوند.</h1><p>برنامه‌های خودت را مرتب کن، وقت‌های آزاد همدیگر را ببین و برای با هم بودن جا باز کن.</p>{(env as unknown as {AUTH_MODE?:string}).AUTH_MODE==='internal'?<InternalForm/>:<a href="/auth/continue" target="_top" className="primary login-submit">ورود به فضای من<ArrowLeft size={18}/></a>}<div className="login-benefits"><span><CalendarDays size={16}/>تقویم شخصی</span><span><Users size={16}/>قرارهای دونفره</span><span><Clock3 size={16}/>زمان آزاد مشترک</span></div><div className="login-security"><ShieldCheck size={17}/><span>ورود امن برای دو حساب مجاز؛ برنامه‌ها فقط در فضای شما دیده می‌شوند.</span></div></section><p className="login-footer">دو نفر. یک ریتم مشترک.</p></main>
}
