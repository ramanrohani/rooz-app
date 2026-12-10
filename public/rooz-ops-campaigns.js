import {api,t,el,field,button,announce,select,sensitive} from './rooz-ops-common.js';
import {localInstant,zonedFields} from './rooz-admin-picker.js';

const blank={type:'general',audience:'all',users:[],channels:['inApp'],action:'',image:'',timezone:'UTC',fa:{title:'',message:''},en:{title:'',message:''}};
const template={date:'',start:'09:00',end:'10:00',allDay:false,color:'#baa6da',reminder:15,location:''};
function picker(label,stamp,zone){
 const f=zonedFields(stamp,zone);
 return el('rooz-date-time',{'data-label':label,'data-zone':zone,'data-date':f.year+'-'+f.month+'-'+f.day,'data-time':f.hour+':'+f.minute});
}
const stamp=picker=>localInstant(picker.dataset.date,picker.dataset.time,picker.dataset.zone);
const option=(items,value)=>select(items.map(v=>Array.isArray(v)?v:[v,v]),value);
const types=[
 ['general',t('اطلاعیه عمومی','General announcement')],['individual',t('پیام فردی','Individual message')],
 ['scheduled',t('اطلاعیه زمان‌بندی‌شده','Scheduled announcement')],['feature',t('قابلیت جدید','Feature announcement')],
 ['maintenance',t('نگهداری','Maintenance')],['welcome',t('خوش‌آمدگویی','Welcome message')],
 ['suggestion',t('رویداد پیشنهادی','Suggested event')],['seasonal',t('مناسبت','Seasonal campaign')]
];
const audiences=[
 ['all',t('همهٔ کاربران واجد شرایط','All eligible users')],['selected',t('کاربران انتخاب‌شده','Selected users')],
 ['solo',t('حالت شخصی','Solo Mode')],['couple',t('حالت دونفره','Couple Mode')],['recent',t('ثبت‌نام‌های اخیر','Recently registered')],
 ['fa',t('فارسی','Persian')],['en',t('انگلیسی','English')]
];
const states={draft:t('پیش‌نویس','Draft'),scheduled:t('زمان‌بندی‌شده','Scheduled'),publishing:t('در حال انتشار','Publishing'),
 published:t('منتشرشده','Published'),completed:t('پایان‌یافته','Completed'),cancelled:t('لغوشده','Cancelled'),
 expired:t('منقضی‌شده','Expired'),failed:t('ارسال ناقص یا ناموفق','Failed or partially sent')};
export async function campaignsView(root,params,refresh){
 const data=await api('campaigns');
 const selected=data.campaigns.find(c=>c.id===params.get('id'));
 const content=selected?.content||blank,event=content.event||template;
 const status=el('p',{role:'status'}),problem=error=>{status.textContent=error.message};
 root.replaceChildren(el('header',{class:'page-head'},el('h1',{},t('مرکز ارتباط با کاربران','Campaign Center'))),status);
 const history=el('section',{class:'frame campaign-history'},el('h2',{},t('کارزارها','Campaigns')));
 for(const row of data.campaigns){
  history.append(button(row.name+' · '+states[row.state],()=>refresh(new URLSearchParams({id:row.id}))));
 }
 root.append(history);
 if(selected){
  const actions=el('div',{class:'filters'});
  const run=async(action,values={})=>{await api('campaigns',{id:selected.id,revision:selected.revision,action,...values});refresh(new URLSearchParams())};
  if(data.edit)actions.append(button(t('کپی پیش‌نویس','Duplicate as draft'),()=>void run('duplicate').catch(problem)));
  if(data.analytics)actions.append(button(t('آمار','Analytics'),async()=>{try{
   const result=await api('campaigns',{action:'analytics',id:selected.id});
   const rate=result.metrics.recipients?new Intl.NumberFormat(document.documentElement.lang,{style:'percent',maximumFractionDigits:1}).format(result.metrics.accepted/result.metrics.recipients):'—';
   const labels={recipients:t('گیرندگان','Recipients'),views:t('بازدیدها','In-app views'),accepted:t('پذیرفته‌شده','Accepted'),dismissed:t('رد شده','Dismissed'),in_app:t('اعلان های درون برنامه','In-app notices')};
   status.replaceChildren(el('span',{},t('درصد پذیرش','Acceptance rate')+' '+rate+' · '),...Object.entries(result.metrics).map(([k,v])=>el('span',{},labels[k]+' '+v+' · ')),
    ...result.providers.map(p=>el('span',{},'Push '+p.status+' '+p.requests+' · ')),...result.telegram.map(p=>el('span',{},'Telegram '+p.status+' '+p.requests+' · ')));
  }catch(e){problem(e)}}));
  for(const [action,enabled,label] of [
   ['cancel',data.cancel&&['scheduled','publishing','published','completed'].includes(selected.state),t('توقف ارسال','Stop unsent delivery')],
   ['archive',data.cancel&&['published','completed','cancelled','expired','failed'].includes(selected.state),t('بایگانی','Archive')],
   ['test',data.publish&&selected.state==='draft',t('ارسال به حساب آزمایشی','Send to configured test account')]
  ])if(enabled)actions.append(button(label,()=>void sensitive(label,selected.name,()=>run(action,{confirm:true}))));
  if(data.publish&&selected.state==='draft')actions.append(button(t('پیش‌نمایش و انتشار','Review and publish'),async()=>{try{
   const preview=await api('campaigns',{action:'preview',content});
   const box=el('dialog',{class:'campaign-review','aria-label':t('تأیید انتشار','Confirm publication')},
    el('h2',{},selected.name),(selected.hasImage||content.image)?el('img',{src:selected.hasImage?'/api/admin/campaigns?image='+encodeURIComponent(selected.id):content.image,width:64,height:64,alt:''}):null,el('p',{},t('گیرندگان برآورد شده','Estimated recipients')+' '+preview.estimate),
    el('p',{},preview.content.channels.join(', ')+' · '+new Date(selected.publish_at).toISOString()),
    el('h3',{},content.fa.title),el('p',{},content.fa.message),el('h3',{},content.en.title),el('p',{},content.en.message));
   box.append(button(t('انصراف','Cancel'),()=>box.close()),button(t('تأیید و انتشار','Confirm publication'),async()=>{
    box.close();await sensitive(t('تأیید انتشار','Confirm publication'),selected.name,()=>run('publish',{confirm:true,estimate:preview.estimate}));
   },'primary'));
   box.addEventListener('close',()=>box.remove(),{once:true});document.body.append(box);box.showModal();
  }catch(e){problem(e)}}));
  root.append(actions);
 }
 if(!data.edit)return;
 root.append(button(t('پیش‌نویس جدید','New draft'),()=>refresh(new URLSearchParams())));
 if(selected&&selected.state!=='draft')return;
 const control=(tag,value,attrs={})=>{const node=el(tag,attrs);node.value=value??'';return node};
 const name=control('input',selected?.name,{maxlength:100,required:''});
 const faTitle=control('input',content.fa.title,{maxlength:100,required:''}),enTitle=control('input',content.en.title,{maxlength:100,required:''});
 const faBody=control('textarea',content.fa.message,{maxlength:2000,required:''}),enBody=control('textarea',content.en.message,{maxlength:2000,required:''});
 const type=option(types,content.type);
 const audience=option(audiences,content.audience);
 const users=control('input',content.users.join(', '),{maxlength:5000,dir:'ltr'});
 const inApp=el('input',{type:'checkbox'}),push=el('input',{type:'checkbox'});const telegram=el('input',{type:'checkbox'});telegram.checked=content.channels.includes('telegram');inApp.checked=content.channels.includes('inApp');push.checked=content.channels.includes('push');
 const link=option([['',t('بدون پیوند','No link')],'/?page=calendar','/?page=board','/?page=settings','/?page=goals'],content.action);
 const timezone=option([...new Set(['UTC','Asia/Tehran',Intl.DateTimeFormat().resolvedOptions().timeZone,content.timezone])],content.timezone);
 const schedule=el('div',{class:'filters'});
 let from,until;
 const init=(start,end)=>{
  from=picker(t('انتشار','Publication'),start,timezone.value);
  until=picker(t('انقضا','Expiration'),end,timezone.value);
  schedule.replaceChildren(from,until);
 };
 init(selected?.publish_at??Date.now(),selected?.expires??Date.now()+604800000);
 timezone.addEventListener('change',()=>{
  let start=stamp(from),end=stamp(until);
  if(!Number.isFinite(start))start=Date.now();
  if(!Number.isFinite(end))end=start+604800000;
  init(start,end);
 });
 const image=option([['',t('بدون تصویر','No image')],['/icons/icon-512.png',t('نشان روزاما','Roozama illustration')]],content.image||'');
 const eventDate=el('rooz-date-time',{'data-label':t('تاریخ و شروع (تهران)','Event date and start (Tehran)'),'data-date':event.date,'data-time':event.start,'data-zone':'Asia/Tehran'});
 const eventEnd=el('rooz-date-time',{'data-label':t('تاریخ و پایان (تهران)','Event date and end (Tehran)'),'data-date':event.date,'data-time':event.end,'data-zone':'Asia/Tehran'});
 const allDay=el('input',{type:'checkbox'});allDay.checked=event.allDay;
 const color=option(['#baa6da','#acc8b0','#efc2aa','#edb8ce','#afcbe6','#e8d69e'],event.color);
 const reminder=option([0,5,10,15,30,60,1440].map(v=>[v,String(v)]),event.reminder);
 const loc=control('input',event.location,{maxlength:180});
 const eventFields=el('fieldset',{},el('legend',{},t('رویداد پیشنهادی','Suggested event')),eventDate,eventEnd,field(t('تمام روز','All day'),allDay),
  field(t('رنگ','Color'),color),field(t('دقیقه یادآوری','Reminder minutes'),reminder),field(t('مکان','Location'),loc));
 const toggle=()=>{eventFields.hidden=type.value!=='suggestion'};type.addEventListener('change',toggle);toggle();
 const upload=el('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});
 async function saveImage(data){
  try{await api('campaigns',{action:'image',id:selected.id,revision:selected.revision,image:data});refresh(new URLSearchParams({id:selected.id}))}catch(e){problem(e)}
 }
 upload.addEventListener('change',async()=>{
  const file=upload.files?.[0];if(!file)return;
  if(file.size>131072){problem(Error(t('حداکثر حجم تصویر ۱۲۸ کیبی‌بایت است.','Maximum image size is 128 KiB.')));return}
  const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  await saveImage(btoa(binary));
 });
 if(selected){
  const cover=el('section',{class:'frame'},field(t('بارگذاری تصویر','Upload cover image'),upload));
  if(selected.hasImage)cover.append(el('img',{src:'/api/admin/campaigns?image='+encodeURIComponent(selected.id),width:64,height:64,alt:''}),
   button(t('حذف تصویر','Remove image'),()=>void saveImage(null)));
  root.append(cover);
 }
 const form=el('form',{class:'frame campaign-form'},field(t('نام','Campaign name'),name),field(t('نوع','Type'),type),
  field(t('عنوان فارسی','Persian title'),faTitle),field(t('پیام فارسی','Persian message'),faBody),
  field(t('عنوان انگلیسی','English title'),enTitle),field(t('پیام انگلیسی','English message'),enBody),
  field(t('مخاطبان','Audience'),audience),field(t('شناسهٔ کاربران (با ویرگول)','User IDs (comma separated)'),users),
  field(t('داخل برنامه','In app'),inApp),field(t('اعلان دستگاه','Web Push'),push),field('Telegram',telegram),field(t('پیوند','Action link'),link),field(t('تصویر','Image'),image),field(t('منطقهٔ زمانی','Publication time zone'),timezone),schedule,eventFields,
  el('button',{class:'primary',type:'submit'},t('ذخیره پیش‌نویس','Save draft')));
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
   if(type.value==='suggestion'&&!allDay.checked&&eventDate.dataset.date!==eventEnd.dataset.date)throw Error(t('شروع و پایان باید در یک روز باشند.','Choose the same day for start and end.'));
   const draft={type:type.value,fa:{title:faTitle.value,message:faBody.value},en:{title:enTitle.value,message:enBody.value},
    audience:audience.value,users:users.value.split(',').map(s=>s.trim()).filter(Boolean),channels:[...(inApp.checked?['inApp']:[]),...(push.checked?['push']:[]),...(telegram.checked?['telegram']:[])],
    timezone:timezone.value,image:image.value,action:link.value,event:{date:eventDate.dataset.date,start:eventDate.dataset.time,end:eventEnd.dataset.time,allDay:allDay.checked,color:color.value,reminder:Number(reminder.value),location:loc.value}};
   if(!Number.isFinite(stamp(from))||!Number.isFinite(stamp(until)))throw Error(t('زمان انتخاب‌شده در این منطقه معتبر یا یکتا نیست.','Choose an unambiguous date and time in this time zone.'));
   const saved=await api('campaigns',{action:'save',id:selected?.id,revision:selected?.revision,name:name.value,content:draft,publishAt:stamp(from),expires:stamp(until)});
   announce(t('پیش‌نویس ذخیره شد.','Draft saved.'));refresh(new URLSearchParams({id:saved.id}));
  }catch(e){problem(e)}
 });
 root.append(form);
}
