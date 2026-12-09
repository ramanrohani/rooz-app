import {api,el,graphic,t,fmt,date,field,select,heading,panel,empty,icon} from './rooz-ops-common.js';

const dayMs=86400000;
const tr=(label,value)=>el('div',{},el('span',{},label),el('strong',{},fmt(value)));
function metric(label,value,caption,key) {
 return el('article',{class:'frame metric'},el('div',{class:'metric-title'},label,icon(key)),
  el('strong',{},fmt(value)),el('small',{},caption));
}
function chart(title,description,rows,percent=false) {
 const noData=t('برای این بازه دادهٔ کافی وجود ندارد.','No measurements are available for this range.');
 if(!rows.some(row=>row.value!=null))return panel(title,description,el('div',{class:'chart-empty'},empty(noData)));
 const w=500,h=195,left=42,right=12,top=14,bottom=25;
 const plotH=h-top-bottom,plotW=w-left-right;
 const max=percent?1:Math.max(4,...rows.map(row=>row.value??0));
 const x=(index)=>left+(rows.length===1?plotW/2:index*plotW/(rows.length-1));
 const y=(value)=>top+(1-value/max)*plotH;
 const svg=graphic('svg',{class:'chart',viewBox:'0 0 '+w+' '+h,'aria-hidden':'true',dir:'ltr'});
 for(let step=0;step<=4;step++){
  const value=max*step/4,pos=y(value);
  svg.append(graphic('line',{class:'chart-grid-line',x1:left,y1:pos,x2:w-right,y2:pos}),
   graphic('text',{class:'chart-label',x:left-8,y:pos+4,'text-anchor':'end'},fmt(percent?value:Math.round(value),percent)));
 }
 const leftDate=date(rows[0].day*dayMs),rightDate=date(rows.at(-1).day*dayMs);
 svg.append(graphic('text',{class:'chart-label',x:left,y:h-3,'text-anchor':'start'},leftDate));
 if(rows.length>1)svg.append(graphic('text',{class:'chart-label',x:w-right,y:h-3,'text-anchor':'end'},rightDate));
 const segments=[];
 let segment=[];
 rows.forEach((row,index)=>{
  if(row.value==null){if(segment.length)segments.push(segment);segment=[];}
  else segment.push([x(index),y(row.value)]);
 });
 if(segment.length)segments.push(segment);
 for(const points of segments){
  const coords=points.map(point=>point.join(' ')).join(' L');
  if(points.length>1){
   const area='M'+points[0][0]+' '+y(0)+' L'+coords+' L'+points.at(-1)[0]+' '+y(0)+' Z';
   svg.append(graphic('path',{class:'chart-fill',d:area}),graphic('path',{class:'chart-data',d:'M'+coords}));
  }else svg.append(graphic('circle',{class:'chart-point',cx:points[0][0],cy:points[0][1],r:3}));
 }
 const point=graphic('circle',{class:'chart-point',r:5});
 svg.append(point);
 const range=el('input',{type:'range',min:0,max:Math.max(rows.length-1,0),step:1,dir:'ltr',
  'aria-label':t('مشاهده مقدار در تاریخ انتخابی','Explore values by date')});
 const output=el('output',{'aria-live':'polite'});
 const update=(index)=>{
  range.value=String(index);
  const row=rows[index];
  output.textContent=date(row.day*dayMs)+' · '+fmt(row.value,percent);
  range.setAttribute('aria-valuetext',output.textContent);
  point.setAttribute('visibility',row.value==null?'hidden':'visible');
  point.setAttribute('cx',String(x(index)));
  point.setAttribute('cy',String(y(row.value??0)));
 };
 range.addEventListener('input',()=>update(Number(range.value)));
 svg.addEventListener('pointermove',event=>{
  if(event.pointerType==='touch')return;
  const box=svg.getBoundingClientRect();
  const current=Math.max(0,Math.min(rows.length-1,Math.round(((event.clientX-box.left)*w/box.width-left)/plotW*(rows.length-1))));
  update(current);
 });
 update(Math.max(0,rows.map(row=>row.value!=null).lastIndexOf(true)));
 return panel(title,description,svg,el('div',{class:'chart-footer'},range,output));
}
export async function dashboardView(root,params,refresh) {
 const data=await api('dashboard?'+params);
 const preset=params.get('range')??'30';
 const range=select([['today',t('امروز','Today')],['7',t('۷ روز','7 days')],['30',t('۳۰ روز','30 days')],
  ['90',t('۹۰ روز','90 days')],['custom',t('بازهٔ دلخواه','Custom')]],preset);
 const selected=el('rooz-date-range',{'data-from':params.get('from')??new Date(data.range.from*dayMs).toISOString().slice(0,10),
  'data-to':params.get('to')??new Date(data.range.to*dayMs).toISOString().slice(0,10),'data-max':new Date(data.range.today*dayMs).toISOString().slice(0,10)});
 if(preset==='custom')await import('./rooz-admin-picker.js');
 const customAlert=el('p',{role:'alert',hidden:''},t('بازهٔ زمانی باید ۱ تا ۹۰ روز باشد و از امروز فراتر نرود.','Choose a range of 1–90 days ending today or earlier.'));
 const custom=el('div',{class:'filters',hidden:preset==='custom'?null:''},
  selected,el('button',{class:'primary',type:'submit'},t('اعمال','Apply')),customAlert);
 const filters=el('form',{class:'filters'},field(t('بازهٔ زمانی به وقت UTC','Date range in UTC'),range),custom);
 range.addEventListener('change',()=>{
  if(range.value==='custom'){custom.hidden=false;void import('./rooz-admin-picker.js').catch(()=>{customAlert.hidden=false;customAlert.textContent=t('بارگذاری تقویم انجام نشد.','Calendar could not load.')});}
  else refresh(new URLSearchParams({range:range.value}));
 });
 filters.addEventListener('submit',event=>{
  event.preventDefault();
  const start=Date.parse(selected.dataset.from),end=Date.parse(selected.dataset.to);
  const valid=start<=end&&end-start<90*dayMs&&end<=data.range.today*dayMs;
  customAlert.hidden=valid;
  if(valid)refresh(new URLSearchParams({range:'custom',from:selected.dataset.from,to:selected.dataset.to}));
 });
 const {population,registered,pending,analytics,health}=data;
 const current=t('بازهٔ تقویمی جاری','Current calendar period');
 const filtered=t('تا پایان بازهٔ انتخابی','Ending on selected date');
 const snapshot=population?date(population.measured_at,true):t('در انتظار اولین نمونه','Awaiting first snapshot');
 const metrics=el('div',{class:'metric-grid'},
  metric(t('کل حساب‌ها','Total accounts'),population?.total,snapshot,'users'),
  metric(t('ثبت‌نام امروز','New today'),registered.today,current,'users'),
  metric(t('ثبت‌نام این هفته','New this week'),registered.week,current,'users'),
  metric(t('ثبت‌نام این ماه','New this month'),registered.month,current,'users'),
  metric(t('کاربران فعال روزانه','Daily active users'),analytics.active?.daily,filtered,'health'),
  metric(t('کاربران فعال هفتگی','Weekly active users'),analytics.active?.weekly,filtered,'health'),
  metric(t('کاربران فعال ماهانه','Monthly active users'),analytics.active?.monthly,filtered,'health'),
  metric(t('بازخورد در انتظار','Pending feedback'),pending?.pending,t('جدید: ','New: ')+fmt(pending?.unread),'feedback'));
 const charts=el('div',{class:'chart-grid'},
  chart(t('رشد ثبت‌نام','Registration growth'),t('حساب‌های ایجادشده در هر روز','Accounts created per day'),data.growth),
  chart(t('ماندگاری روز هفتم','Day 7 retention'),t('سهم گروه ثبت‌نامی که پس از ۷ روز برگشتند','Share of each signup cohort active seven days later'),analytics.retention,true));
 const adoption=Object.entries({
  calendar:t('تقویم','Calendar'),personal_tasks:t('کارهای شخصی','Personal tasks'),shared_tasks:t('کارهای مشترک','Shared tasks'),
  smart_goals:t('اهداف هوشمند','Smart Goals'),quick_add:t('ثبت سریع','Quick Add'),themes:t('پوسته‌ها','Themes'),
  pwa:t('اپ نصب‌شده','Installed app'),
 }).map(([key,label])=>tr(label,analytics.adoption[key]));
 const breakdown=el('div',{class:'split'},
  panel(t('تأیید و اتصال حساب‌ها','Account verification & connections'),snapshot,el('div',{class:'sublist'},
   tr(t('ایمیل تأییدشده','Verified email'),population?.verified),
   tr(t('ایمیل تأییدنشده','Unverified email'),population?population.total-population.verified:null),
   tr(t('حالت شخصی','Solo mode'),population?.solo),tr(t('حالت دونفره','Couple mode'),population?.couple),
   tr(t('اتصال تلگرام','Telegram connected'),population?.telegram),tr(t('اتصال تقویم گوگل','Google Calendar connected'),population?.google),
   tr(t('خطاهای ثبت‌شده در بازه','Recorded errors in range'),health?.errors),
   el('div',{},el('a',{href:'#health'},t('مشاهدهٔ سلامت سرویس‌ها','View service health'))))),
  panel(t('استفاده از قابلیت‌ها','Feature usage'),t('مجموع روزهای استفادهٔ کاربران داوطلب','Opt-in account-days in the selected range'),
   el('div',{class:'sublist'},...adoption)));
 root.replaceChildren(heading('overview',t('وضعیت حساب‌ها، استفاده از قابلیت‌ها و پشتیبانی','Account activity, feature usage and support at a glance'),filters),metrics,charts,breakdown);
}
