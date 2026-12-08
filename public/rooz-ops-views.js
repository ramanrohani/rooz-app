import {api,t,el,button,field,select,options,heading,panel,table,fmt,date,badge,name,all,sensitive,announce} from './rooz-ops-common.js';

const searchLabel=t('جست‌وجو','Search');
const filterLabel=t('اعمال فیلتر','Apply filters');
const actionsLabel=t('عملیات','Actions');
const statusLabel=t('وضعیت','Status');
const priorityLabel=t('اولویت','Priority');
const enabledLabel=t('فعال','Enabled');
const disabledLabel=t('غیرفعال','Disabled');
const yes=t('بله','Yes');
const no=t('خیر','No');
const success=t('تغییر ذخیره شد.','Change saved.');
const person=(value)=>el('bdi',{},value??'—');
const submit=(label)=>el('button',{type:'submit',class:'primary'},label);
const allSelect=(keys,value)=>select([['',all],...options(keys)],value);
const confirmText=t('تغییر زیر را تأیید کنید. این عملیات در گزارش ممیزی ثبت می‌شود.','Confirm this change. The action will be logged.');
const pickStatus=['new','in_review','needs_info','in_progress','resolved','closed'];
const pickPriority=['low','medium','high','critical'];

function pagination(next,previous,nextPage,firstPage) {
 const controls=el('div',{class:'pages'});
 if(previous)controls.append(button(t('صفحهٔ اول','First page'),firstPage));
 if(next)controls.append(button(t('صفحهٔ بعد','Next page'),()=>nextPage(next)));
 return controls;
}
function queryForm(callback,...children) {
 const form=el('form',{class:'filters'},...children,submit(filterLabel));
 form.addEventListener('submit',event=>{event.preventDefault();callback();});
 return form;
}
function search(params) {
 return el('input',{type:'search',value:params.get('q')??'',maxlength:100});
}
function changed(params,key,value) {
 const result=new URLSearchParams(params);
 if(value==null)result.delete(key);
 else result.set(key,String(value));
 return result;
}
export async function usersView(root,params,refresh,session) {
 const data=await api('users?'+params);
 const privileged=session.role!=='read',superAdmin=session.role==='super';
 const query=search(params);
 const by=select([['name',t('نام','Name')],['id',t('شناسه','ID')],...(privileged?[['email',t('ایمیل','Email')]]:[])],params.get('field')??'name');
 const sort=select([['name',t('نام','Name')],['id',t('شناسه','ID')],['registered',t('ثبت‌نام','Registration')],['active',t('آخرین فعالیت','Last activity')]],params.get('sort')??'name');
 const order=select([['asc',t('صعودی','Ascending')],['desc',t('نزولی','Descending')]],params.get('order')??'asc');
 const mode=allSelect(['solo','couple'],params.get('mode'));
 const status=allSelect(['active','suspended'],params.get('status'));
 const verification=select([['',all],['yes',yes],['no',no]],params.get('verified'));
 const queryField=field(searchLabel,query);queryField.classList.add('grow');
 const filters=queryForm(()=>{
  const filters={q:query.value,field:by.value,sort:sort.value,order:order.value,mode:mode.value,status:status.value};
  if(privileged)filters.verified=verification.value;
  refresh(new URLSearchParams(filters));
 },queryField,field(t('جست‌وجو بر اساس','Search by'),by),field(statusLabel,status),
 field(t('حالت','Mode'),mode),privileged?field(t('تأیید ایمیل','Email verified'),verification):null,
 field(t('مرتب‌سازی','Sort by'),sort),field(t('ترتیب','Order'),order));
 async function mutate(user,action,label){
  if(await sensitive(label+' · '+user.name,confirmText,()=>api('users/'+encodeURIComponent(user.id)+'/'+action,{confirm:true}))){
   announce(success);refresh(params);
  }
 }
 const cols=[t('حساب','Account'),...(privileged?[t('ایمیل و تأیید','Email and verification')]:[]),
  t('ثبت‌نام','Registered'),t('آخرین فعالیت','Last activity'),statusLabel,t('حالت','Mode'),t('اتصال‌ها','Connections'),...(superAdmin?[actionsLabel]:[])];
 const rows=data.items.map(user=>[
  el('div',{},el('strong',{},person(user.name)),el('small',{},person(user.id))),
  ...(privileged?[el('div',{},person(user.email),el('small',{},user.verified?t('تأییدشده','Verified'):t('تأییدنشده','Unverified')))]:[]),
  date(user.registered_at),date(user.last_active_at),badge(name(user.suspended?'suspended':'active'),user.suspended?'state-warn':'state-ok'),
  name(user.couple?'couple':'solo'),
  [user.telegram?t('تلگرام','Telegram'):null,user.google?t('تقویم گوگل','Google Calendar'):null].filter(Boolean).join(' · ')||'—',
  ...(superAdmin?[el('div',{class:'actions'},button(user.suspended?t('بازگردانی','Restore'):t('تعلیق','Suspend'),()=>mutate(user,
   user.suspended?'restore_user':'suspend_user',user.suspended?t('بازگردانی حساب','Restore account'):t('تعلیق حساب','Suspend account'))),
  button(t('لغو نشست‌ها','Revoke sessions'),()=>mutate(user,'revoke_user_sessions',t('لغو همهٔ نشست‌ها','Revoke all sessions'))))]:[]),
 ]);
 const pages=pagination(data.next,params.has('cursor'),cursor=>refresh(changed(params,'cursor',cursor)),()=>refresh(changed(params,'cursor',null)));
 root.replaceChildren(heading('users',t('حساب‌ها، دسترسی و وضعیت اتصال','Accounts, access and connection status')),
  panel(t('فهرست حساب‌ها','Account directory'),t('جست‌وجو از ابتدای نام، شناسه یا ایمیل انجام می‌شود.','Search matches the start of the selected field.'),filters,table(cols,rows),pages));
}

async function showFeedback(host,id,assignees,role,reload) {
 host.replaceChildren(el('div',{class:'skeleton','aria-hidden':'true'}));
 try{
  const report=await api('feedback/'+id);
  const status=select(options(pickStatus),report.status),priority=select(options(pickPriority),report.priority);
  const assigned=select([['',t('بدون مسئول','Unassigned')],
   ...assignees.map(admin=>[admin.id,admin.handle])],report.assigned_admin_id??'');
  const notes=el('textarea',{maxlength:3000},report.internal_notes);
  const response=el('textarea',{maxlength:2000},report.admin_response);
  const duplicate=el('input',{maxlength:36,dir:'ltr',value:report.duplicate_of??''});
  const attachment=report.attachment_id?el('a',{href:'/api/admin/feedback/'+id+'/attachments/'+report.attachment_id,
   target:'_blank',rel:'noopener noreferrer'},t('باز کردن تصویر خصوصی','Open private screenshot')):null;
  const detail=el('div',{class:'detail'},el('strong',{},person(report.reference)),el('p',{},report.description),
   report.reproduction_steps?el('p',{class:'hint'},report.reproduction_steps):null,attachment);
  if(report.diagnostics_json){
   let formatted='—';
   try{formatted=JSON.stringify(JSON.parse(report.diagnostics_json),null,2);}catch{}
   detail.append(el('details',{},el('summary',{},t('اطلاعات فنی ارسال‌شده','Submitted diagnostics')),el('pre',{dir:'ltr'},formatted)));
  }
  if(report.duplicates.length){
   detail.append(el('div',{class:'actions'},el('span',{class:'muted'},t('گزارش‌های مشابه','Possible duplicates')),
    ...report.duplicates.map(item=>button(item.reference+' · '+item.title,()=>{duplicate.value=item.id;}))));
  }
  if(report.history.length)detail.append(el('details',{},el('summary',{},t('تاریخچهٔ رسیدگی','Triage history')),
   el('ul',{},...report.history.map(event=>el('li',{},date(event.created_at,true)+' · '+event.action)))));
  const form=el('form',{class:'detail'},el('div',{class:'filters'},field(statusLabel,status),field(priorityLabel,priority),field(t('مسئول','Assignee'),assigned)),
   field(t('پاسخ قابل مشاهده برای کاربر','Response visible to the reporter'),response),
   field(t('یادداشت داخلی','Internal note'),notes),field(t('شناسهٔ گزارش تکراری','Duplicate report ID'),duplicate),
   el('div',{class:'actions'},submit(t('ذخیرهٔ تغییرات','Save changes'))));
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   if(await sensitive(t('به‌روزرسانی گزارش','Update report'),confirmText,()=>api('feedback/'+id+'/update',{
    confirm:true,version:report.updated_at,assignedAdminId:assigned.value||null,status:status.value,priority:priority.value,
    adminResponse:response.value,internalNotes:notes.value,duplicateOf:duplicate.value.trim()||null,
   }))){announce(success);reload();}
  });
  const github=el('div',{class:'detail'});
  if(role==='super')github.append(button(t('پیش‌نمایش امن GitHub','Preview sanitized GitHub issue'),async()=>{
   try{
    const preview=await api('feedback/'+id+'/github-preview',{});
    github.replaceChildren(el('strong',{},preview.draft.title),el('pre',{},preview.draft.body));
    if(preview.alreadyCreated)github.append(el('p',{class:'muted'},t('شناسهٔ Issue ثبت‌شده','Linked issue')+' #'+preview.githubIssueNumber));
    else if(preview.githubConfigured)github.append(button(t('ایجاد Issue','Create issue'),async()=>{
     if(await sensitive(t('ارسال Issue به GitHub','Send issue to GitHub'),
      t('متن پیش‌نمایش‌شده به مخزن تنظیم‌شده ارسال می‌شود.','The previewed content will be sent to the configured repository.'),
      ()=>api('feedback/'+id+'/github-issue',{approved:true}))){announce(success);reload();}
    }));
    else github.append(el('p',{class:'muted'},t('ارسال به GitHub تنظیم نشده است.','GitHub issue creation is unavailable.')));
   }catch(error){announce(error.message);}
  }));
  host.replaceChildren(panel(report.title,t('جزئیات و رسیدگی','Report details and triage'),detail,form,github));
  host.focus();
 }catch(error){host.replaceChildren(el('p',{class:'empty',role:'alert'},error.message));}
}
export async function feedbackView(root,params,refresh,session) {
 const data=await api('feedback?'+params);
 const query=search(params),status=allSelect(pickStatus,params.get('status'));
 const priority=allSelect(pickPriority,params.get('priority'));
 const category=allSelect(['bug','visual','performance','feature','other','support'],params.get('category'));
 const assignee=select([['',all],['unassigned',t('بدون مسئول','Unassigned')],...data.assignees.map(admin=>[admin.id,admin.handle])],params.get('assignee'));
 const filters=queryForm(()=>refresh(new URLSearchParams({q:query.value,status:status.value,priority:priority.value,
  category:category.value,assignee:assignee.value})),field(searchLabel,query),field(statusLabel,status),
  field(priorityLabel,priority),field(t('دسته','Category'),category),field(t('مسئول','Assignee'),assignee));
 const detail=el('section',{class:'detail',tabindex:'-1'});
 const counts=fmt(data.counts.pending)+' '+t('در انتظار','pending')+' · '+fmt(data.counts.unread)+' '+t('جدید','new');
 const rows=data.items.map(report=>[
  button(report.reference,()=>showFeedback(detail,report.id,data.assignees,session.role,()=>refresh(params))),
  report.title,name(report.support_request?'support':report.category),name(report.status),name(report.priority),
  data.assignees.find(admin=>admin.id===report.assigned_admin_id)?.handle??'—',date(report.created_at,true),
 ]);
 root.replaceChildren(heading('feedback',t('گزارش‌ها، پیشنهادها و درخواست‌های کاربران','Reports, feature requests and support cases')),
  panel(t('صف رسیدگی','Triage queue'),counts,filters,
   table([t('شماره','Reference'),t('عنوان','Title'),t('دسته','Category'),statusLabel,priorityLabel,t('مسئول','Assignee'),t('ثبت‌شده','Received')],rows),
   pagination(data.next,params.has('before'),before=>refresh(changed(params,'before',before)),()=>refresh(changed(params,'before',null)))),
  detail);
}
export async function healthView(root) {
 const data=await api('health');
 const rows=data.items.map(item=>[name(item.service),
  badge(name(item.status),{operational:'state-ok',degraded:'state-warn',unavailable:'state-bad'}[item.status]),
  date(item.lastSuccess,true),date(item.lastFailure,true),
  item.latency==null?'—':fmt(item.latency)+' ms',
  item.rate==null?fmt(item.failures):fmt(item.rate,true),item.error?person(item.error):'—']);
 root.replaceChildren(heading('health',t('آمادگی زیرساخت و نمونه‌های عملیاتی','Readiness and observed service activity')),
  panel(t('وضعیت سرویس‌ها','Service status'),t('آمار خطا بر اساس نمونه‌های ثبت‌شده در ۷ روز UTC است.','Failure statistics use recorded observations from the last 7 UTC days.'),
   table([t('سرویس','Service'),statusLabel,t('آخرین موفقیت','Last success'),t('آخرین خطا','Last failure'),
    t('زمان پاسخ','Latency'),t('خطا یا نرخ شکست','Errors or failure rate'),t('کد خطا','Error code')],rows)));
}
export async function flagsView(root,params,refresh) {
 const data=await api('flags');
 const rows=Object.entries(data.defaults).flatMap(([key,fallback])=>['global','staging'].map(scope=>{
  const override=data.overrides.find(row=>row.name===key&&row.scope===scope);
  const choice=select([['inherit',t('ارث‌بری','Inherit')],['on',enabledLabel],['off',disabledLabel]],override?override.enabled?'on':'off':'inherit');
  choice.setAttribute('aria-label',name(key)+' · '+name(scope));
  const global=data.overrides.find(row=>row.name===key&&row.scope==='global');
  const effective=override?.enabled??(scope==='staging'?global?.enabled:undefined)??fallback;
  const save=button(t('ذخیره','Save'),async()=>{
   const enabled=choice.value==='inherit'?null:choice.value==='on';
   if(await sensitive(name(key)+' · '+name(scope),confirmText,()=>api('flags',{name:key,scope,enabled,confirm:true}))){
    announce(success);refresh(params);
   }
  });
  return [name(key),name(scope),badge(effective?enabledLabel:disabledLabel),choice,date(override?.updated_at,true),save];
 }));
 root.replaceChildren(heading('flags',t('کنترل قابلیت‌های برنامه در سمت سرور','Server-side availability and environment overrides')),
  panel(t('تنظیم قابلیت‌ها','Availability'),t('مقدار Staging بر مقدار سراسری اولویت دارد.','Staging overrides take precedence over global values.'),
   table([t('قابلیت','Feature'),t('گستره','Scope'),t('مقدار مؤثر','Effective value'),t('جایگزین','Override'),t('آخرین تغییر','Last updated'),actionsLabel],rows)));
}
export async function auditView(root,params,refresh) {
 const data=await api('audit?'+params);
 const rows=data.items.map(item=>[date(item.happened_at,true),person(item.actor_id),person(item.action),person(item.target_id),name(item.outcome)]);
 root.replaceChildren(heading('audit',t('تاریخچهٔ تغییرات و تلاش‌های مدیریتی','Administrative activity and authorization attempts')),
  panel(t('رویدادها','Events'),t('سوابق ممیزی تا ۳۶۵ روز نگهداری می‌شوند.','Audit records are retained for 365 days.'),
   table([t('زمان','Time'),t('مدیر','Administrator'),actionsLabel,t('هدف','Target'),t('نتیجه','Outcome')],rows),
   pagination(data.next,params.has('before'),before=>refresh(changed(params,'before',before)),()=>refresh(changed(params,'before',null)))));
}
export async function administratorsView(root,params,refresh,session) {
 const data=await api('administrators');
 const rows=data.items.map(admin=>{
  const role=select(options(['super','support','read']),admin.role);
  const enabled=select([['1',enabledLabel],['0',disabledLabel]],String(admin.enabled));
  role.setAttribute('aria-label',t('نقش','Role')+' · '+admin.handle);
  enabled.setAttribute('aria-label',statusLabel+' · '+admin.handle);
  async function change(action){
   const changing=action==='update';
   if(await sensitive(admin.handle,confirmText,()=>api('administrators/'+admin.id+'/'+action,
    changing?{role:role.value,enabled:enabled.value==='1',confirm:true}:{confirm:true}))){
    announce(success);refresh(params);
   }
  }
  return [person(admin.handle),admin.handle===session.handle?name(admin.role):role,admin.handle===session.handle?enabledLabel:enabled,
   date(admin.created_at,true),el('div',{class:'actions'},
    admin.handle!==session.handle?button(t('ذخیره','Save'),()=>change('update')):null,
    button(t('لغو نشست‌ها','Revoke sessions'),()=>change('revoke')))];
 });
 root.replaceChildren(heading('administrators',t('نقش‌ها و نشست‌های حساب‌های مدیریت','Roles and sessions for administrator accounts')),
  panel(t('حساب‌های مدیریت','Administrator accounts'),t('ثبت مدیر جدید از طریق شیوه‌نامهٔ راه‌اندازی انجام می‌شود.','New administrators are enrolled using the provisioning runbook.'),
   table([t('شناسهٔ ورود','Handle'),t('نقش','Role'),statusLabel,t('ایجاد','Created'),actionsLabel],rows)));
}
