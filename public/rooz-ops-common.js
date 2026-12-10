export const en=document.documentElement.lang==='en';
export const t=(fa,english)=>en?english:fa;
export const apiRoot='/api/admin/';
const number=new Intl.NumberFormat(en?'en':'fa');
const percentage=new Intl.NumberFormat(en?'en':'fa',{style:'percent',maximumFractionDigits:1});
const dateOnly=new Intl.DateTimeFormat(en?'en':'fa',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const dateTime=new Intl.DateTimeFormat(en?'en':'fa',{timeZone:'UTC',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
export const fmt=(value,percent=false)=>value==null?'—':(percent?percentage:number).format(value);
export const date=(value,withTime=false)=>value==null?'—':(withTime?dateTime:dateOnly).format(value);
export const $=(id)=>document.getElementById(id);
export function el(tag,attrs={},...content) {
 const node=document.createElement(tag);
 for(const [name,value] of Object.entries(attrs)) if(value!=null) node.setAttribute(name,String(value));
 node.append(...content.flat().filter(item=>item!=null));
 return node;
}
export const button=(label,run,style='toolbar-button')=>{
 const node=el('button',{type:'button',class:style},label);
 node.addEventListener('click',run);
 return node;
};

const paths={
 overview:'M3 12h7V3H3z M14 21h7v-9h-7z M3 21h7v-5H3z M14 8h7V3h-7z',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M11 7a3 3 0 1 1-6 0a3 3 0 0 1 6 0 M22 21v-2a4 4 0 0 0-3-4 M16 4a3 3 0 0 1 0 6',
 feedback:'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
 health:'M2 12h5l3-7 4 14 3-7h5',
 flags:'M5 22V3 M5 4h14l-3 4 3 4H5',
 audit:'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
 administrators:'M12 22s7-4 7-10V5l-7-3-7 3v7c0 6 7 10 7 10z M9 12l2 2 4-4',
};
export function graphic(tag,attributes,...children) {
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [name,value] of Object.entries(attributes)) node.setAttribute(name,String(value));
 node.append(...children);
 return node;
}
export function icon(name) {
 return graphic('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.65,
  'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'},
  graphic('path',{d:paths[name]??paths.overview}));
}

export const labels={
 campaigns:t('مرکز ارتباط با کاربران','Campaign Center'),
 overview:t('نمای کلی','Overview'),users:t('کاربران','Users'),feedback:t('بازخورد و پشتیبانی','Feedback & Support'),
 health:t('سلامت سرویس‌ها','Service health'),flags:t('پرچم قابلیت‌ها','Feature flags'),audit:t('گزارش ممیزی','Audit log'),
 administrators:t('مدیران','Administrators'),super:t('مدیر ارشد','Super Admin'),support:t('پشتیبانی','Support'),
 read:t('فقط خواندنی','Read-only'),active:t('فعال','Active'),suspended:t('معلق','Suspended'),solo:t('شخصی','Solo'),
 couple:t('دونفره','Couple'),new:t('جدید','New'),in_review:t('در حال بررسی','In Review'),
 needs_info:t('نیازمند اطلاعات','Needs Info'),in_progress:t('در دست انجام','In Progress'),resolved:t('حل‌شده','Resolved'),
 closed:t('بسته','Closed'),low:t('پایین','Low'),medium:t('متوسط','Medium'),high:t('بالا','High'),critical:t('بحرانی','Critical'),
 bug:t('خطا','Bug'),visual:t('ظاهر','Visual'),performance:t('عملکرد','Performance'),feature:t('پیشنهاد','Feature request'),
 other:t('بازخورد عمومی','General feedback'),worker:t('ورکر کلادفلر','Cloudflare Worker'),d1:t('پایگاه داده','D1 database'),
 telegram_bot:t('ربات تلگرام','Telegram bot'),telegram_webhook:t('وب‌هوک تلگرام','Telegram webhook'),
 google_calendar:t('تقویم گوگل','Google Calendar'),email:t('ایمیل','Email delivery'),cron:t('کارهای زمان‌بندی‌شده','Scheduled Cron'),
 account_deletion:t('حذف و بازیابی حساب','Account deletion and recovery'),feedback_retention:t('نگهداری بازخورد','Feedback retention'),
 application_errors:t('خطاهای برنامه','Application errors'),operational:t('عملیاتی','Operational'),degraded:t('افت عملکرد','Degraded'),
 unavailable:t('خارج از دسترس','Unavailable'),unknown:t('نامشخص','Unknown'),maintenance:t('حالت نگهداری','Maintenance mode'),
 analytics:t('آمار اختیاری','Opt-in analytics'),support_intake:t('دریافت درخواست پشتیبانی','Support intake'),
 premium_preview:t('پیش‌نمایش پریمیوم','Premium preview'),global:t('سراسری','Global'),staging:'Staging',
 ok:t('موفق','Succeeded'),denied:t('رد شد','Denied'),failed:t('ناموفق','Failed'),attempted:t('تلاش ثبت شد','Attempted'),
};
export const name=(key)=>labels[key]??key??'—';
export const empty=(message=t('در این بخش داده‌ای وجود ندارد.','No data to display.'))=>el('p',{class:'empty'},message);
export const badge=(content,style='')=>el('span',{class:'pill '+style},content);
export function field(label,control) {return el('label',{class:'field'},label,control);}
export function select(options,value) {
 const node=el('select',{},...options.map(([key,label])=>el('option',{value:key},label)));
 node.value=String(value??'');
 return node;
}
export const options=(keys)=>keys.map(key=>[key,name(key)]);
export const all=t('همه','All');
export function heading(section,description,control) {
 return el('header',{class:'page-head'},el('div',{},el('h1',{},name(section)),el('p',{},description)),control);
}
export function panel(title,description,...children) {
 return el('section',{class:'frame'},el('header',{class:'card-head'},
  el('div',{},el('h2',{},title),description?el('p',{},description):null)),...children);
}
export function table(columns,rows) {
 if(!rows.length)return empty();
 const header=el('thead',{},el('tr',{},...columns.map(column=>el('th',{scope:'col'},column))));
 const data=el('tbody',{},...rows.map(row=>el('tr',{},...row.map(value=>el('td',{},value??'—')))));
 return el('div',{class:'table-scroll',tabindex:'0','aria-label':t('جدول قابل پیمایش','Scrollable table')},
  el('table',{},header,data));
}

const errors={
 unauthorized:t('نشست پایان یافته است. دوباره وارد شوید.','Your session ended. Sign in again.'),
 invalid_credentials:t('اطلاعات ورود معتبر نیست. اگر کد را استفاده کردید، برای کد بعدی منتظر بمانید.','Sign-in failed. If you used this code, wait for a new one.'),
 forbidden:t('این عملیات برای نقش شما مجاز نیست.','Your role cannot perform this action.'),
 rate_limited:t('تلاش‌های زیادی انجام شده است. کمی صبر کنید.','Too many attempts. Try again later.'),
 invalid_date_range:t('بازه باید حداکثر ۹۰ روز باشد و از امروز فراتر نرود.','Select up to 90 days ending no later than today.'),
 invalid_request:t('مقادیر واردشده را بررسی کنید.','Check the submitted values.'),
 feedback_conflict:t('گزارش تغییر کرده است. آن را دوباره باز کنید.','The report changed. Open it again to refresh.'),
 flag_unchanged:t('مقدار پرچم تغییری نکرد.','The flag was unchanged.'),
};
export class ApiError extends Error {
 constructor(code,status){
  super(errors[code]??t('درخواست انجام نشد. دوباره تلاش کنید.','The request failed. Try again.'));
  this.code=code;
  this.status=status;
 }
}
export async function api(path,data) {
 const response=await fetch(apiRoot+path,{cache:'no-store',...(data===undefined?{}:{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
 })});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw new ApiError(payload.code,response.status);
 return payload;
}
export function announce(message) {
 const live=$('live');
 if(!live)return;
 live.textContent=message;
 window.clearTimeout(announce.timer);
 announce.timer=window.setTimeout(()=>{live.textContent='';},5500);
}
function prompt(title,description,requireAuth) {
 const dialog=$('confirmation');
 const form=el('form',{},el('h2',{id:'prompt-title'},title),el('p',{},description));
 const password=el('input',{type:'password',autocomplete:'current-password',maxlength:128,required:'',dir:'ltr'});
 const otp=el('input',{inputmode:'numeric',autocomplete:'one-time-code',maxlength:6,required:'',dir:'ltr'});
 const alert=el('p',{role:'alert',hidden:''});
 const submit=el('button',{class:'primary',type:'submit'},t('تأیید','Confirm'));
 if(requireAuth)form.append(field(t('رمز عبور','Password'),password),field(t('کد شش‌رقمی','Six-digit code'),otp));
 form.append(alert,el('div',{class:'actions'},
  button(t('انصراف','Cancel'),()=>dialog.close()),submit));
 dialog.setAttribute('aria-labelledby','prompt-title');
 dialog.replaceChildren(form);
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{dialog.replaceChildren();resolve(dialog.returnValue==='ok');},{once:true});
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   if(requireAuth){
    submit.disabled=true;
    try {await api('reauthenticate',{password:password.value,otp:normalizeDigits(otp.value)});}
    catch(error){alert.hidden=false;alert.textContent=error.message;return;}
    finally{submit.disabled=false;}
   }
   dialog.close('ok');
  });
  dialog.returnValue='';
  dialog.showModal();
 });
}
export const normalizeDigits=(value)=>value.replace(/[۰-۹٠-٩]/g,digit=>String(digit.charCodeAt(0)&15));
export async function sensitive(title,description,action) {
 if(!await prompt(title,description,false))return false;
 try {await action();return true;}
 catch(error){
  if(error.code!=='reauthentication_required'){announce(error.message);return false;}
 }
 if(!await prompt(t('احراز هویت دوباره','Verify your identity'),t('برای ادامه، رمز عبور و کد تازه را وارد کنید.','Enter your password and a fresh authenticator code to continue.'),true))return false;
 try {await action();return true;}
 catch(error){announce(error.message);return false;}
}
