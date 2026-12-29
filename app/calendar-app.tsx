'use client';
import {cycleProcessingVersion} from '../lib/cycle-processing';
import SyncStatus from './sync-status';
import {initial,LocalCalendar} from './local-calendar';
import {readCalendar,SessionEnded,Unavailable} from './read-calendar';
import {DayBadges,MarkDetails,useDayMarks,type MarksByDate} from './day-marks';
import CampaignCards,{type Suggestion} from './campaign-cards';
import EventReminderFields from './event-reminder-fields';
import type {EventReminders} from '../lib/event-reminders';
import NotificationCenter from './notification-center';
import {DatePicker, TimePicker, PickerCalendar} from './pickers';
import PersonalTasks from './personal-tasks';
import DayTimeline from './day-timeline';
import {normalizeGcalStatus,type GcalStatus} from './google-calendar-settings';
import {useOperationsAnalytics} from '../hooks/use-operations-analytics';
import SettingsHub,{type SettingsSubpage} from './settings/settings-hub';
import type {ContextualFeedbackSeed} from './settings/feedback-form';
import PartnerCycleCard from './partner-cycle-card';
import Goals,{TodayGoals} from './goals';
import type {PartnerCycleSummary} from '../lib/cycle-sharing';
import {useSheetViewport} from '../hooks/use-sheet-viewport';
import {useDialogMotion} from '../hooks/use-dialog-motion';
import {useGlassMotion} from '../hooks/use-glass-motion';
import {normalizeAppearance,DEFAULT_APPEARANCE,type AppearancePreference} from '../lib/appearance';
import {fetchWithTimeout} from '../lib/browser-fetch';
import {saveFeaturePreference} from '../lib/feature-settings';
import {captureDevice,listenToTabs,type Connection,type DeviceLease} from '../lib/offline-store';
import PeriodTracker,{cycleLabels,type CycleData} from './period-tracker';
import {cycleMarks} from '../lib/period-cycle';
import {useEffect,useRef,useState,useCallback,useMemo} from 'react';
import {CalendarDays,CalendarHeart,Clock3,Users,Plus,X,ChevronLeft,ChevronRight,Search,Settings2,ArrowUpLeft,Check,Cloud,LockKeyhole,Eye,Trash2,Pencil,RefreshCw,CalendarCheck2,Sun,CheckCheck,LogIn,Download,AlertCircle,ArrowRight,LoaderCircle,UserRound,ShieldCheck,ListChecks,Bell,Repeat2,Sparkles,Target} from 'lucide-react';
import {Member,Event,fa,key,parse,today,add,parts,startMonth,startWeek,fmt,minutes,clock,freeSlots} from '../lib/calendar';
import {expandEvents,conflictsFor,quickParse,ExtraData} from '../lib/features';
import {FreeNow,SmartPlanner,Invitations,PlannerBoard,EventDiscussion,InstallApp} from './feature-panels';
type GoalSessionRow={id:string;goal_id:string;title:string;date:string;start:string;end:string;color:string;owner_id:string;shared:number;visibility:string;source?:string;revision:number;status:string};
export type Data={offlineRevision?:string;campaignsEnabled?:boolean;notificationsEnabled?:boolean;defaultReminderMinutes?:number;cycleEligible?:boolean;cycleGender?:string;features?:string[];usageMode?:string;showGettingStarted?:boolean;goal_sessions?:GoalSessionRow[]}&ExtraData&{couple?:string|null;moods?:{user_id:string;mood:string}[];preferences?:(AppearancePreference & {revision?:number})[];me:string;members:Member[];events:Event[];syncedAt:string};
const categories:Record<string,{name:string;className:string}>={personal:{name:'شخصی',className:'purple'},work:{name:'کار و پروژه',className:'blue'},learn:{name:'یادگیری',className:'amber'},health:{name:'سلامتی',className:'green'}};
const weekDays=['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'];
const moodOptions=[['🫂','دلم بغل می‌خواد'],['🥺','دلم خیلی تنگ شده، لطفاً همو ببینیم'],['😔','غم اومده خونه‌م، انگشت رو در می‌زنه'],['❤️','خیلی دوستت دارم'],['😊','خوشحالم']] as const;
const eventPalette=[["یاسی", "#baa6da"], ["اسطوخودوس", "#C9B8EA"], ["صورتی", "#EDB8CE"], ["رز", "#E5ACB6"], ["هلویی", "#EFC2AA"], ["مرجانی", "#E9ACA3"], ["زرد", "#E8D69E"], ["کرم", "#E5DAC0"], ["سبز روشن", "#C4DCAA"], ["مریم‌گلی", "#ACC8B0"], ["نعنایی", "#A7D8C4"], ["فیروزه‌ای", "#A3D5D4"], ["آبی", "#AFCBE6"], ["آبی مه‌آلود", "#B9C2E3"], ["نقره‌ای", "#C9CED6"]];
const eventTitleRequired='عنوان رویداد را وارد کن.';
const eventVisibilityRequired='انتخاب کن پارتنرت از این رویداد چه چیزی ببیند.';
const blank=(date:string)=>({title:'',date,all_day:false,start:'09:00',end:'10:00',category:'personal',color:'#baa6da',notes:'',visibility:'details',shared:false,repeat_rule:'none',repeat_until:key(add(parse(date),28)),reminder_minutes:15,reminders:undefined as EventReminders|undefined,google_sync:false});
// Keep filter identity stable across state updates so keyboard focus stays on the chosen member.
function MembersFilter({person,hasPartner,partnerName,onChange}:{person:string;hasPartner:boolean;partnerName?:string;onChange:(value:'me'|'all'|'partner')=>void}){
 return <div className="person-filters"><button aria-pressed={person==='me'} className={person==='me'?'active':''} onClick={()=>onChange('me')}><span className="person-dot"/>من</button>{hasPartner&&<><button aria-pressed={person==='all'} className={person==='all'?'active':''} onClick={()=>onChange('all')}><Users size={14}/>هردومون</button><button aria-pressed={person==='partner'} className={person==='partner'?'active':''} onClick={()=>onChange('partner')}><span className="person-dot partner"/>{partnerName||'پارتنر'}</button></>}</div>
}
const fullDateFormats=new Map<string,Intl.DateTimeFormat>();
function fullDate(date:Date,cal:string,en:boolean){
 const locale=en?'en-GB':'fa-IR',id=locale+':'+cal;
 let formatter=fullDateFormats.get(id);
 if(!formatter){formatter=new Intl.DateTimeFormat(locale,{calendar:cal,weekday:'long',day:'numeric',month:'long',year:'numeric'});fullDateFormats.set(id,formatter)}
 return formatter.format(date);
}
const visuallyHiddenDate={position:'absolute' as const,width:1,height:1,overflow:'hidden',clipPath:'inset(50%)',whiteSpace:'nowrap' as const};
function monthDateName(date:Date,cal:string,en:boolean){
 const p=(en?'Persian calendar: ':'شمسی: ')+fullDate(date,'persian',en);
 const g=(en?'Gregorian calendar: ':'میلادی: ')+fullDate(date,'gregory',en);
 return cal==='persian'?p+'؛ '+g:g+'؛ '+p;
}
function Empty({text='برای این روز برنامه‌ای نداری.'}:{text?:string}){return <div className="empty"><CalendarCheck2 size={30} strokeWidth={1.3}/><strong>{text}</strong><span>جا برای یک اتفاق خوب هست.</span></div>}

export default function CalendarApp(){
 const [theme,setTheme]=useState('green'),[glassEnabled,setGlassEnabled]=useState(false),[glassIntensity,setGlassIntensity]=useState(55),[glassBlur,setGlassBlur]=useState(50),[reflectionIntensity,setReflectionIntensity]=useState(50),[motionEffects,setMotionEffects]=useState(true),[motionIntensity,setMotionIntensity]=useState(55),[mood,setMood]=useState(''),[moodMsg,setMoodMsg]=useState(''),[moodSaving,setMoodSaving]=useState(false),[appearanceSaving,setAppearanceSaving]=useState(false);
 const applyAppearance=(raw:Partial<AppearancePreference>)=>{const value=normalizeAppearance(raw),root=document.documentElement;setTheme(value.theme);setGlassEnabled(value.glassEnabled);setGlassIntensity(value.glassIntensity);setGlassBlur(value.glassBlur);setReflectionIntensity(value.reflectionIntensity);setMotionEffects(value.motionEffects);setMotionIntensity(value.motionIntensity);root.dataset.theme=value.theme;root.dataset.appearance=value.glassEnabled?'glass':'normal';root.style.setProperty('--glass-tint',String((.19+value.glassIntensity*.003).toFixed(3)));root.style.setProperty('--glass-opacity',`${44+Math.round(value.glassIntensity*.28)}%`);root.style.setProperty('--glass-blur',`${Math.round(6+value.glassBlur*.18)}px`);root.style.setProperty('--glass-reflection',String((value.reflectionIntensity/100).toFixed(2)));try{localStorage.setItem('rooz-theme',value.theme);localStorage.setItem('rooz-glass-enabled',value.glassEnabled?'on':'off');localStorage.setItem('rooz-glass-intensity',String(value.glassIntensity));localStorage.setItem('rooz-glass-blur',String(value.glassBlur));localStorage.setItem('rooz-glass-reflection',String(value.reflectionIntensity));localStorage.setItem('rooz-glass-motion',value.motionEffects?'on':'off');localStorage.setItem('rooz-glass-motion-intensity',String(value.motionIntensity))}catch{}};
 useEffect(()=>{try{const saved=localStorage.getItem('rooz-theme')||'green';applyAppearance({theme:saved,glassEnabled:localStorage.getItem('rooz-glass-enabled')==='on',glassIntensity:Number(localStorage.getItem('rooz-glass-intensity')??55),glassBlur:Number(localStorage.getItem('rooz-glass-blur')??50),reflectionIntensity:Number(localStorage.getItem('rooz-glass-reflection')??50),motionEffects:localStorage.getItem('rooz-glass-motion')!=='off',motionIntensity:Number(localStorage.getItem('rooz-glass-motion-intensity')??55)});}catch{}const ua=navigator.userAgent;const oldIOS=/iP(hone|ad|od).*OS (?:1[0-6])_/.test(ua);if(oldIOS||navigator.hardwareConcurrency<=2||matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.dataset.glassLite='true'},[]);
 function selectTheme(next:string){recordUsage('themes');applyAppearance({theme:next,glassEnabled,glassIntensity,glassBlur,reflectionIntensity,motionEffects,motionIntensity})}
 function toggleTheme(){selectTheme(theme==='green'?'navy':'green')}
 const [cycle,setCycle]=useState<CycleData|null>(null),[cycleLoading,setCycleLoading]=useState(false),[cycleError,setCycleError]=useState(''),[cycleSharingSaving,setCycleSharingSaving]=useState(false),[gcalStatus,setGcalStatus]=useState<GcalStatus|null>(null);
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[unauthorized,setUnauthorized]=useState(false),[loading,setLoading]=useState(true),[syncing,setSyncing]=useState(false),[lastSync,setLastSync]=useState('');
 const [page,setPage]=useState('today'),[settingsSubpage,setSettingsSubpage]=useState<SettingsSubpage>(null),[contextualFeedback,setContextualFeedback]=useState<ContextualFeedbackSeed|null>(null),[authMeta,setAuthMeta]=useState<{email:string;accountDeletionEnabled:boolean}>({email:'',accountDeletionEnabled:false}),[view,setView]=useState('week'),[cal,setCal]=useState('persian'),[cursor,setCursor]=useState(()=>today()),[selected,setSelected]=useState(()=>key(today())),[person,setPerson]=useState('me'),[search,setSearch]=useState(''),[searchOpen,setSearchOpen]=useState(false),[notice,setNotice]=useState(''),[duration,setDuration]=useState(60);
 const analytics=useOperationsAnalytics(data?.me),recordUsage=analytics.record;
 useEffect(()=>{if(page==='calendar')recordUsage('calendar');else if(page==='board')recordUsage('personal_tasks');else if(page==='goals')recordUsage('smart_goals')},[page,recordUsage]);
 const [quickText,setQuickText]=useState(''),[quickMessage,setQuickMessage]=useState(''),[reminder,setReminder]=useState<{id:string;title:string;time:string}|null>(null);
 useGlassMotion(glassEnabled,motionEffects,motionIntensity,page,view,+cursor,reflectionIntensity);
 const [modal,setModal]=useState(false),[editing,setEditing]=useState<Event|null>(null),[draft,setDraft]=useState<any>(()=>blank(key(today()))),[saving,setSaving]=useState(false),[formError,setFormError]=useState(''),[deleteConfirm,setDeleteConfirm]=useState(false),[goalConflictMode,setGoalConflictMode]=useState<'block'|'reschedule'|'keep'>('block'),[profile,setProfile]=useState({name:'',available_start:'09:00',available_end:'22:00'}),[legacy,setLegacy]=useState<any[]>([]),[importing,setImporting]=useState(false);
 const [draftContext,setDraftContext]=useState<{owner:string;space:string|null}|null>(null);
 const discardEditor=useCallback(()=>{
  setModal(false);setEditing(null);setDraftContext(null);setDraft(blank(key(today())));
  setFormError('');setQuickText('');setQuickMessage('');setDeleteConfirm(false);setGoalConflictMode('block');
 },[]);
 const membershipVersion=useRef(0);
 const dialog=useRef<HTMLDialogElement>(null),busy=useRef(false),toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const toast=(s:string)=>{setNotice(s);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setNotice(''),3500)};
 const [guideDismissed,setGuideDismissed]=useState(true),[featureSaving,setFeatureSaving]=useState(false);
 useEffect(()=>{if(data?.me)try{setGuideDismissed(localStorage.getItem('rooz-guide-dismissed:'+data.me)==='1')}catch{setGuideDismissed(false)}},[data?.me]);
 const featureOn=(id:string)=>!data?.features||data.features.includes(id);
 async function setFeature(id:string,enabled:boolean){if(!data||featureSaving)return;const account=data.me;setFeatureSaving(true);try{await saveFeaturePreference(account,id,enabled,()=>loadedAccount.current===account);await refresh();toast('انتخاب‌ها ذخیره شد.')}catch(e){toast(e instanceof Error?e.message:'ذخیره نشد.')}finally{setFeatureSaving(false)}}
 async function setCycleOptIn(enabled:boolean){if(!data||featureSaving)return;setFeatureSaving(true);try{const status=await fetch('/api/onboarding',{credentials:'include',cache:'no-store',headers:{'X-Rooz-Account':data.me}});if(!status.ok)throw Error('تنظیمات دریافت نشد.');const state:any=await status.json();const response=await fetch('/api/onboarding',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-Rooz-Account':data.me},body:JSON.stringify({action:'cycle',revision:state.revision,enabled,...(enabled?{processingConsent:{accepted:true,version:cycleProcessingVersion}}:{})})});if(!response.ok)throw Error(((await response.json()) as any).error||'ذخیره نشد.');if(!enabled){cycleVersion.current++;setCycle(null);setPartnerCycle(null)}await refresh();await reloadCycle();toast(enabled?'ردیاب چرخه فعال شد.':'رضایت پردازش لغو شد؛ سوابق حذف نشدند.')}catch(e){toast(e instanceof Error?e.message:'ذخیره نشد.')}finally{setFeatureSaving(false)}}
 const loadedAccount=useRef<string|null>(null);
 const [status,setStatus]=useState(initial);
 // Labels are a separate, online-only private display, never a partner/shared calendar view.
 const markAccount=data?.campaignsEnabled&&!status.offline&&!status.sessionExpired&&!unauthorized&&page==='calendar'&&view!=='agenda'&&person==='me'?data.me:undefined;
 const dayMarks=useDayMarks(markAccount,key(startWeek(startMonth(cursor,cal))),status.visibilityEpoch??0);
 const marksEn=typeof document!=='undefined'&&document.documentElement.lang.startsWith('en');
 const [local]=useState(()=>new LocalCalendar(setData,setStatus));
 const revalidate=useRef(false);
 const [viewHold,setViewHold]=useState(false),[heldEpoch,setHeldEpoch]=useState(0);
 const heldConnection=useRef<Connection|null>(null);
 const quarantineView=useCallback((connection:Connection,epoch:number)=>{
  if(local.connection!==connection||membershipVersion.current!==epoch||local.status.sessionExpired)return;
  // A still-attached device whose native proof becomes unavailable must
  // immediately lose all document authorization, including unsaved drafts.
  // A new hold ticket fences any earlier recovery/authorization attempt.
  const next=++membershipVersion.current;heldConnection.current=connection;setHeldEpoch(next);setViewHold(true);discardEditor();local.hidePartner();setData(null);setReminder(null);setPartnerCycle(null);
  return next;
 },[local,discardEditor]);
 const restoreHeldPersonal=useCallback(async(held:Connection,epoch:number,keep:()=>boolean=()=>true)=>{
  const generation=local.viewGeneration;
  const current=()=>keep()&&heldConnection.current===held&&local.connection===held&&
   membershipVersion.current===epoch&&local.viewGeneration===generation&&!local.live&&!local.status.sessionExpired;
  if(!current()||!await local.restoreVerifiedPersonal(held,current)||!current())return;
  heldConnection.current=null;setViewHold(false);loadedAccount.current=held.account;setError('');return held.account;
 },[local]);
 useEffect(()=>{
  if(!viewHold)return;
  // Read-only local recovery must not depend on the serialized server refresh.
  // After brief native I/O errors, an upstream GET may still be blackholed
  // even though the same device's encrypted personal vault is readable again.
  let stopped=false,attempt=0,timer:number|undefined;
  const held=heldConnection.current,epoch=heldEpoch;
  const current=()=>!stopped&&!!held&&heldConnection.current===held&&local.connection===held&&
   membershipVersion.current===epoch&&!local.live&&!local.status.sessionExpired;
  const retry=async()=>{
   if(!held||!current())return;
   if(await restoreHeldPersonal(held,epoch,current))return;
   if(current()&&++attempt<4)timer=window.setTimeout(retry,250*2**attempt);
  };
  timer=window.setTimeout(retry,250);
  return ()=>{stopped=true;window.clearTimeout(timer)};
 },[local,viewHold,heldEpoch,restoreHeldPersonal]);
 const validateView=useCallback(async(connection:Connection,epoch:number)=>{
  let observed=epoch;
  const proof=await connection.validateView(()=>{
   // Quarantine before any retry can establish a fresh positive device proof.
   observed=quarantineView(connection,observed)??observed;
  });
  if(local.connection!==connection||membershipVersion.current!==observed)return;
  if(proof==='unknown'){
   // A second unavailable native proof still denies access, but does not prove
   // a different account/device. Keep the neutral held view and let the bounded
   // read-only retry obtain independent positive cookie + encrypted vault proof.
   return;
  }
  if(proof==='changed'){
   // A confirmed invalid view is not recoverable by an earlier held retry.
   ++membershipVersion.current;heldConnection.current=null;setViewHold(true);discardEditor();local.hidePartner();setData(null);setReminder(null);setPartnerCycle(null);location.reload();return;
  }
  if(heldConnection.current===connection){
   // WebKit can report online while the uplink is unavailable. Once the
   // device is proven, bring back only its own verified encrypted data before
   // any server GET; a stalled transport is not a reason to blank that board.
   await restoreHeldPersonal(connection,observed);
   if(local.connection!==connection||membershipVersion.current!==observed)return;
  }
  return {epoch:observed,recovered:observed!==epoch};
 },[local,discardEditor,quarantineView,restoreHeldPersonal]);
 const refresh=useCallback(async(quiet=false)=>{
  if(busy.current){
   if(quiet){revalidate.current=true;return}
   while(busy.current)await new Promise(resolve=>setTimeout(resolve,50));
  }
  busy.current=true;
  let version=membershipVersion.current;
  let lease:DeviceLease|undefined;
  const restorePersonal=async()=>{
   const held=heldConnection.current;
   if(!held)return local.restore();
   return restoreHeldPersonal(held,version);
  };
  const staleDevice=(retry=true)=>{
   if(version!==membershipVersion.current)return;
   local.hidePartner();setData(null);setReminder(null);setPartnerCycle(null);
   if(retry)revalidate.current=true;
  };
  const proveLease=async(captured:DeviceLease)=>{
   const proof=await captured.status();
   if(proof==='current')return true;
   const attached=local.connection;
   if(proof==='unknown'&&attached?.lease===captured){
    // A native read can fail after validateView already matched the cookie
    // and wrapper. Quarantine this exact attachment rather than abandoning
    // the personal view to a coalesced, potentially stalled network refresh.
    // No GET, accept or replay proceeds on the unknown lease; the existing
    // bounded local retry must establish a fresh independent positive proof.
    if(quarantineView(attached,version)!==undefined)return false;
   }
   // Confirmed change, missing attachment or stale epoch: retain the existing
   // fail-closed path and independently revalidate. A positively changed
   // captured lease must also cancel any matching older held retry, even if
   // a future native read were to observe the original device again.
   const cancelHeld=proof==='changed'&&version===membershipVersion.current&&heldConnection.current?.lease===captured;
   staleDevice();
   if(cancelHeld){++membershipVersion.current;heldConnection.current=null;setViewHold(true);discardEditor()}
   return false;
  };
  if(!quiet)setSyncing(true);
  try{
   const connection=local.connection;
   if(connection){
    const verified=await validateView(connection,version);
    if(!verified)return;
    version=verified.epoch;lease=connection.lease;
   }
   if(!navigator.onLine||heldConnection.current){
    // A brief local I/O fault may have outlasted the recovered cookie. Try the
    // same verified personal vault again before any slow network operation.
    const account=await restorePersonal();
    if(account){loadedAccount.current=account;setError('');if(!navigator.onLine)return}
   }
   lease??=await captureDevice({retryIndeterminate:true});
   if(!lease.readable){
    staleDevice(false);setError(document.documentElement.lang==='en'?'Could not check the device. Try again.':'اعتبار دستگاه بررسی نشد. دوباره تلاش کن.');return;
   }
   if(!await proveLease(lease))return
   if(version!==membershipVersion.current)return;
   const started=Date.now();
   const j=await readCalendar(()=>{local.hidePartner();setReminder(null);setPartnerCycle(null)});
   if(!await proveLease(lease))return
   if(version!==membershipVersion.current||!navigator.onLine)return;
   if(loadedAccount.current&&loadedAccount.current!==j.me){
    ++membershipVersion.current;heldConnection.current=null;setViewHold(true);discardEditor();local.hidePartner();setData(null);setReminder(null);setPartnerCycle(null);location.reload();return;
   }
   loadedAccount.current=j.me;
   await local.accept(j,started,lease);
   if(!await proveLease(lease))return
   if(version!==membershipVersion.current)return;
   heldConnection.current=null;setViewHold(false);setError('');setUnauthorized(false);
   setLastSync(new Date().toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}));
  }catch(e){
   if(e instanceof SessionEnded&&lease){
    ++membershipVersion.current;heldConnection.current=null;setViewHold(true);discardEditor();
    // A real denial belongs to the captured request, even if the cookie
    // reader cannot answer now. Redact immediately and revoke that wrapper;
    // the lease will expire a cookie only if it still identifies this device.
    local.hidePartner();setData(null);setReminder(null);setPartnerCycle(null);
    // lock detaches and fences synchronously before checking persistence.
    // Drop any already coalesced focus/online request for the denied view.
    revalidate.current=false;
    await local.lock(lease);
    revalidate.current=false;
    setUnauthorized(true);setError(e.message);return;
   }
   if(lease&&!await proveLease(lease))return
   if(version!==membershipVersion.current)return;
   local.hidePartner();setReminder(null);setPartnerCycle(null);
   if(e instanceof TypeError||e instanceof DOMException||e instanceof Unavailable){
    const account=await restorePersonal();
    if(account){loadedAccount.current=account;setError('');return}
   }
   setError(e instanceof Error?e.message:'اتصال برقرار نشد.');
  }finally{
   busy.current=false;setLoading(false);setSyncing(false);
   // Preserve a connectivity change during an in-flight read. Coalesce bursts.
   if(revalidate.current){
    revalidate.current=false;
    if(!local.status.sessionExpired)queueMicrotask(()=>{if(!local.status.sessionExpired)local.refresh?.()});
   }
  }
 },[local,validateView,discardEditor,quarantineView,restoreHeldPersonal]);
 useEffect(()=>{
  local.refresh=()=>void refresh(true);
  const guard=async()=>{
   const connection=local.connection;
   if(!connection)return true;
   const verified=await validateView(connection,membershipVersion.current);
   if(verified?.recovered)local.refresh?.();
   return !!verified;
  };
  const redact=()=>{membershipVersion.current++;local.hidePartner();setReminder(null);setPartnerCycle(null)};
  const recheck=()=>{
   redact();setData(null);
   if(local.status.sessionExpired)return;
   void guard().then(valid=>{if(valid&&!local.status.sessionExpired)void refresh(true)});
  };
  const stopListening=listenToTabs(event=>{
   if(event.data==='lock')recheck();
   else if(event.data==='privacy-hide'){redact();void refresh(true)}
   else void local.changed();
  });
  const offline=()=>{redact();void refresh(true)};
  const restorePage=(event:PageTransitionEvent)=>{if(event.persisted)recheck();else void guard()};
  const visibility=()=>{if(document.visibilityState==='hidden'&&local.live?.couple)redact()};
  window.addEventListener('offline',offline);
  window.addEventListener('pageshow',restorePage);
  document.addEventListener('visibilitychange',visibility);
  return ()=>{
   local.schedule();stopListening?.();
   window.removeEventListener('offline',offline);
   window.removeEventListener('pageshow',restorePage);
   document.removeEventListener('visibilitychange',visibility);
  };
 },[local,refresh,validateView]);
 useEffect(()=>{const sp=new URLSearchParams(location.search);const linkedPage=sp.get('page');if(linkedPage&&['calendar','board','goals'].includes(linkedPage))setPage(linkedPage);if(sp.get('page')==='settings'||sp.get('gcal')){setPage('settings');const sub=sp.get('sub');if(sp.get('gcal'))setSettingsSubpage('google-calendar');else if(sub==='my-reports'||sub==='report-bug'||sub==='feature-request')setSettingsSubpage(sub)}const gcalParam=sp.get('gcal');if(gcalParam){const msgs:Record<string,string>={ denied:'اجازهٔ دسترسی به تقویم گوگل داده نشد.',invalid_state:'وضعیت احراز هویت گوگل نامعتبر یا تکراری بود؛ دوباره تلاش کن.',expired_state:'فرصت تأیید اتصال گوگل منقضی شد؛ دوباره تلاش کن.',account_mismatch:'نشست کاربری با درخواست اتصال مطابقت نداشت.',missing_scopes:'تمام مجوزهای لازم تقویم گوگل تأیید نشد.',different_google_account:'حساب گوگل انتخاب‌شده با حساب قبلی متفاوت است؛ ابتدا اتصال قبلی را قطع کن.',missing_refresh_token:'توکن تمدید خودکار دریافت نشد؛ دکمهٔ «اتصال مجدد» را بزن.',exchange_failed:'تبادل کد امنیتی با گوگل انجام نشد؛ دوباره تلاش کن.',calendar_fetch_failed:'فهرست تقویم‌های گوگل دریافت نشد؛ دوباره تلاش کن.',redirect_mismatch:'نشانی بازگشت OAuth با تنظیمات سرور هم‌خوانی ندارد.',config_error:'تنظیمات تقویم گوگل روی سرور کامل نیست.',google_client_error:'گوگل اعتبار برنامهٔ روزاما را تأیید نکرد؛ مدیر سرویس باید تنظیمات OAuth را بررسی کند.',google_grant_invalid:'کد اتصال گوگل منقضی یا نامعتبر شد؛ دوباره اتصال را شروع کن.',google_network_error:'سرور روزاما به گوگل دسترسی ندارد؛ کمی بعد دوباره تلاش کن.',google_api_disabled:'سرویس Google Calendar API برای این برنامه فعال نیست؛ با پشتیبانی تماس بگیر.',google_policy_blocked:'سیاست حساب گوگل اجازهٔ اتصال نمی‌دهد؛ از حساب مجاز استفاده کن.',google_identity_unverified:'تقویم اصلی حساب گوگل شناسایی نشد؛ با حساب دیگری تلاش کن یا با پشتیبانی تماس بگیر.',google_connection_changed:'اتصال یا نشست در زمان تأیید تغییر کرد؛ وضعیت را بررسی کن و دوباره تلاش کن.',google_save_failed:'اطلاعات اتصال ذخیره نشد؛ دوباره تلاش کن.',oauth_error:'گوگل اتصال را تأیید نکرد؛ دوباره تلاش کن.',auth_required:'ابتدا وارد حساب روزاما شو و سپس تقویم گوگل را وصل کن.'};if(gcalParam!=='connected')toast(msgs[gcalParam]||'وضعیت اتصال تقویم گوگل بررسی شد.');sp.delete('gcal');const cleanQs=sp.toString();window.history.replaceState(null,'',location.pathname+(cleanQs?'?'+cleanQs:'')+location.hash)}void refresh();const timer=setInterval(()=>{if(document.visibilityState==='visible')void refresh(true)},60000);const focus=()=>{if(document.visibilityState==='visible')void refresh(true)};window.addEventListener('online',focus);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);try{const c=localStorage.getItem('rooz-calendar-system');if(c==='gregory')setCal(c);const old:any[]=[];if(Array.isArray(old))setLegacy(old.filter(e=>!String(e.notes||'').includes('رویداد نمونه')))}catch{}return()=>{clearInterval(timer);window.removeEventListener('online',focus);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus)}},[refresh]);
 useEffect(()=>{if(!data?.me){setGcalStatus(null);return}setGcalStatus(null);const gcalController=new AbortController();fetch('/api/google-calendar/status',{credentials:'include',cache:'no-store',signal:gcalController.signal}).then(r=>r.ok?r.json():null).then(raw=>{if(!gcalController.signal.aborted&&raw)setGcalStatus(normalizeGcalStatus(raw))}).catch(()=>{});fetch('/api/auth/status',{credentials:'include',cache:'no-store'}).then(r=>r.ok?r.json() as Promise<{user?:{email?:string}|null;accountDeletionEnabled?:boolean}>:null).then(raw=>{if(raw)setAuthMeta({email:raw.user?.email||'',accountDeletionEnabled:raw.accountDeletionEnabled===true})}).catch(()=>{});return()=>gcalController.abort()},[data?.me]);
 useEffect(()=>{const preference=data?.preferences?.[0];if(preference){applyAppearance(preference);setCal(preference.calendar)}else if(data?.me){applyAppearance(DEFAULT_APPEARANCE);setCal('persian')}},[data?.me,data?.preferences?.[0]?.theme,data?.preferences?.[0]?.calendar,data?.preferences?.[0]?.glassEnabled,data?.preferences?.[0]?.glassIntensity,data?.preferences?.[0]?.glassBlur,data?.preferences?.[0]?.reflectionIntensity,data?.preferences?.[0]?.motionEffects,data?.preferences?.[0]?.motionIntensity]);
 const cycleVersion=useRef(0);
 const reloadCycle=useCallback(async()=>{
  const version=++cycleVersion.current;
  if(!data?.me)return;
  const raw=await fetchWithTimeout<any>('/api/cycle',{credentials:'include',cache:'no-store',headers:{'X-Rooz-Account':data.me}},undefined,async r=>{if(!r.ok)throw Error('دریافت اطلاعات چرخه انجام نشد.');return await r.json()});if(version!==cycleVersion.current||loadedAccount.current!==data.me)return;setCycle({notifications:!!raw.notifications,sharing:raw.sharing,gender:raw.gender,days:raw.days,settings:{enabled:!!raw.settings.enabled,show_dots:!!raw.settings.show_dots,cycle_length:raw.settings.cycle_length,period_length:raw.settings.period_length},logs:raw.logs});setCycleError('')},[data?.me,setCycle,setCycleError]);
 useEffect(()=>{if(!data?.me){cycleVersion.current++;setCycle(null);return}if(page!=='settings'&&page!=='calendar'&&page!=='cycle')return;setCycleLoading(true);reloadCycle().catch(e=>setCycleError(e.message)).finally(()=>setCycleLoading(false))},[data?.me,page,reloadCycle]);
 const me=data?.members.find(m=>m.id===data.me),partner=data?.members.find(m=>m.id!==data.me),rows=data?.events||[],hasPartner=!!data?.couple&&!!partner;
 useEffect(()=>{if(!hasPartner){setPerson('me');setMood('');setMoodMsg('')}},[hasPartner]);
 useEffect(()=>{document.title=hasPartner?'روزاما | زمان ما':'روزاما | تقویم شخصی'},[hasPartner]);
 const [partnerCycle,setPartnerCycle]=useState<(PartnerCycleSummary&{space:string;viewer:string;epoch:number})|null>(null);
 useEffect(()=>{
  if(!hasPartner||!['partner','calendar'].includes(page))return;
  let closed=false,sequence=0,controller:AbortController|undefined;
  const epoch=status.visibilityEpoch??0;
  const refreshPartner=async()=>{
   const request=++sequence;controller?.abort();controller=new AbortController();
   if(document.visibilityState==='hidden'){setPartnerCycle(null);return}
   try{const summary=await fetchWithTimeout<PartnerCycleSummary|null>('/api/cycle?view=partner',{headers:{'X-Rooz-Account':data.me},credentials:'include',cache:'no-store',signal:controller.signal},8000,async response=>response.ok?await response.json():null);if(!closed&&request===sequence)setPartnerCycle(summary?{...summary,space:data!.couple!,viewer:data!.me,epoch}:null)}catch{if(!closed&&request===sequence)setPartnerCycle(null)}
  };
  const revalidate=()=>{void refreshPartner()};
  queueMicrotask(()=>{if(!closed){setPartnerCycle(null);void refreshPartner()}});
  const timer=setInterval(refreshPartner,10000);window.addEventListener('focus',revalidate);document.addEventListener('visibilitychange',revalidate);
  return ()=>{closed=true;controller?.abort();clearInterval(timer);window.removeEventListener('focus',revalidate);document.removeEventListener('visibilitychange',revalidate)};
 },[data?.me,data?.couple,hasPartner,page,status.visibilityEpoch]);
 const sharedCycle=!status.offline&&hasPartner&&partnerCycle?.epoch===(status.visibilityEpoch??0)&&partnerCycle?.space===data?.couple&&partnerCycle?.viewer===data?.me?partnerCycle:null;
 const moods=data?.moods||[];
 const needsName=!!me&&!me.name?.trim();
 const events=useMemo(()=>expandEvents(rows,key(add(cursor,-40)),key(add(cursor,45))),[data?.events,cursor]);
 const goalSessionEvents=useMemo<Event[]>(()=>(data?.goal_sessions||[]).map(s=>({id:'goal-session:'+s.id,goal_id:s.goal_id,is_goal_session:true,session_source:s.source,owner_id:s.owner_id,title:s.title,date:s.date,start:s.start,end:s.end,category:'learn',color:s.color||'#ACC8B0',notes:'جلسهٔ زمان‌بندی‌شدهٔ هدف',visibility:s.visibility||'details',shared:s.shared||0,revision:s.revision||1,invitation_status:'none'})),[data?.goal_sessions]);
 const calendarEvents=useMemo(()=>[...events,...goalSessionEvents],[events,goalSessionEvents]);
 // Mirror the active account when a session changes.
 // eslint-disable-next-line react-hooks/set-state-in-effect
 useEffect(()=>{if(me)setProfile({name:me.name,available_start:me.available_start,available_end:me.available_end})},[me?.id,me?.name,me?.available_start,me?.available_end]);
 const privateSheet=(!editing||editing.owner_id===data?.me&&!editing.shared)&&!draft.shared;
 // Only mount form values for their current owner and, for shared/foreign
 // data, current authorized couple and record. Closed inputs are still DOM.
 const sheetAuthorized=!!draftContext&&draftContext.owner===data?.me&&
  (!editing||!!data.events.some(e=>e.id===editing.id))&&
  (privateSheet||!!(hasPartner&&draftContext.space===data.couple));
 const visibleSheet=modal&&sheetAuthorized&&!viewHold;
 useEffect(()=>{if(draftContext&&!sheetAuthorized)discardEditor()},[draftContext,sheetAuthorized,discardEditor]);
 useDialogMotion(dialog,visibleSheet);
 useSheetViewport(dialog,visibleSheet);
 useEffect(()=>{
  if(visibleSheet)dialog.current?.querySelector<HTMLElement>('#event-heading')?.focus({preventScroll:true});
 },[visibleSheet]);
 useEffect(()=>{
  if(status.offline||!data?.me||!('serviceWorker' in navigator))return;
  const revision=data.offlineRevision;
  const url=revision&&/^[a-f0-9]{40}$/.test(revision)?'/sw.js?v='+revision:'/sw.js';
  navigator.serviceWorker.register(url,{updateViaCache:'none'}).catch(()=>{});
 },[data?.offlineRevision,data?.me,status.offline]);
 useEffect(()=>{
 if(!data||data.notificationsEnabled||status.offline||status.queue.length)return;
 const check=()=>{if(document.visibilityState!=='visible')return;try{if(localStorage.getItem('rooz-reminders')==='off')return}catch{};
 const relevant=expandEvents(data.events,key(today()),key(add(today(),1))).filter(e=>e.invitation_status!=='declined'&&(e.owner_id===data.me||e.shared&&['none','accepted'].includes(e.invitation_status||'none')));
 for(const e of relevant){if(!e.reminder_minutes)continue;const start=new Date(e.date+'T'+e.start+':00+03:30').getTime(),due=start-e.reminder_minutes*60000,now=Date.now();if(now<due||now>start)continue;const id=data.me+':'+e.id+':'+e.date+':'+e.start+':'+e.reminder_minutes;let seen=false;try{seen=!!localStorage.getItem('reminder:'+id)}catch{}if(seen)continue;try{localStorage.setItem('reminder:'+id,'1')}catch{}setReminder({id,title:e.title,time:e.start});if('Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator){navigator.serviceWorker.ready.then(r=>r.showNotification('وقت برنامه‌ات نزدیک است',{body:e.title+' · '+e.start,icon:'/icons/icon-192.png',tag:id,data:{url:'/'}})).catch(()=>{})}break}
 };check();const t=setInterval(check,15000);window.addEventListener('rooz-reminders-change',check);return()=>{clearInterval(t);window.removeEventListener('rooz-reminders-change',check)};
 },[data,status.offline,status.queue.length]);
 const pendingCreates=useRef(new Map<string,{payload:string;id:string}>());
 async function mutate(body:Record<string,unknown>){
  if(!data)throw Error('ابتدا وارد حساب شو.');
  const action=String(body.action);
  const create=['save','task_save','personal_save','milestone_save'].includes(action)&&!body.id&&!(body.event as Event|undefined)?.id&&!body.suggestion;
  const payload=JSON.stringify({...body,account:data.me,space:data.couple??null});
  let key=pendingCreates.current.get(action);
  if(create&&key?.payload!==payload){
   key={payload,id:crypto.randomUUID()};
   pendingCreates.current.set(action,key);
  }
  const result=await local.write(data,body,create?key?.id:undefined);
  if(create&&pendingCreates.current.get(action)===key)pendingCreates.current.delete(action);
  return result;
 }
 const [campaignSuggestion,setCampaignSuggestion]=useState<string|null>(null);
 function makeSuggestedDraft(card:Suggestion){
  const event=card.event!;
  const body=document.documentElement.lang==='en'?card.en:card.fa;
  return {...blank(event.date),title:body.title,notes:[body.message,event.location].filter(Boolean).join('\n'),
   start:event.start,end:event.end,all_day:event.allDay,color:event.color,reminder_minutes:event.reminder,google_sync:false};
 }
 async function acceptSuggestion(card:Suggestion){
  if(!card.event)return;
  if(hasPartner){editSuggestion(card);return}
  await mutate({action:'save',suggestion:card.id,suggestionAccount:data?.me,event:makeSuggestedDraft(card)});
  window.dispatchEvent(new window.Event('rooz-campaign-state'));await refresh();toast('رویداد به تقویم اضافه شد.');
 }
 function editSuggestion(card:Suggestion){
  if(!card.event)return;
  openEvent(undefined,card.event.date);
  const suggested=makeSuggestedDraft(card);
  setDraft({...suggested,visibility:hasPartner?'':status.offline?'busy':suggested.visibility});setCampaignSuggestion(card.id);
 }
 function openEvent(e?:Event,date=selected,range?:number[]){setCampaignSuggestion(null);if(!data){toast('ابتدا اتصال به حساب را برقرار کن.');return}const defaultReminder=data.notificationsEnabled?{reminders:{offsets:[data.defaultReminderMinutes??15],custom:''},reminder_minutes:data.defaultReminderMinutes??15}:{};const defaultGcalSync=Boolean(gcalStatus?.connected&&gcalStatus.syncEnabled&&gcalStatus.syncMode==='two_way');setQuickText('');setQuickMessage('');setDraftContext({owner:data.me,space:data.couple??null});setEditing(e||null);setDraft(e?{...blank(e.date),...e,all_day:Boolean(e.all_day),date:e.source_date||e.date,shared:!!e.shared,google_sync:e.google_sync!==undefined?Boolean(e.google_sync):!e.shared&&defaultGcalSync}:range?{...blank(date),visibility:hasPartner?'':status.offline?'busy':blank(date).visibility,...defaultReminder,start:clock(range[0]),end:clock(Math.min(range[0]+duration,range[1])),shared:false,google_sync:defaultGcalSync}:{...blank(date),visibility:hasPartner?'':status.offline?'busy':blank(date).visibility,...defaultReminder,google_sync:defaultGcalSync});setFormError('');setDeleteConfirm(false);setGoalConflictMode('block');setModal(true)}
 async function saveEvent(e:React.FormEvent){e.preventDefault();if(saving)return;setFormError('');if(!editing&&quickText.trim()){applyQuick();return}if(!String(draft.title||'').trim()){setFormError(eventTitleRequired);return}if(hasPartner&&!draft.shared&&!['busy','details'].includes(draft.visibility)){setFormError(eventVisibilityRequired);return}if(!draft.date){setFormError('تاریخ رویداد را انتخاب کن.');return}if(!draft.all_day&&(!draft.start||!draft.end||draft.end<=draft.start)){setFormError('ساعت پایان باید بعد از شروع باشد.');return}if(!editing?.recurrence_readonly&&draft.repeat_rule&&draft.repeat_rule!=='none'&&(!draft.repeat_until||draft.repeat_until<draft.date||draft.repeat_until>key(add(parse(draft.date),366)))){setFormError('پایان تکرار را از روز شروع تا یک سال بعد انتخاب کن.');return}if(goalCollisions.length&&goalConflictMode==='block'){setFormError('این ساعت با جلسهٔ زمان‌بندی‌شدهٔ هدف تداخل دارد. ساعت را تغییر بده یا نحوهٔ مدیریت تداخل را انتخاب کن.');return}setSaving(true);try{const result=await mutate({action:'save',...(campaignSuggestion?{suggestion:campaignSuggestion,suggestionAccount:data?.me}:{}),event:{...draft,reminders:data?.notificationsEnabled?draft.reminders:undefined,start:draft.all_day?'00:00':draft.start,end:draft.all_day?'23:59':draft.end,visibility:draft.shared?'details':draft.visibility||'busy'},allow_goal_conflict:goalConflictMode!=='block',reschedule_goal_sessions:goalConflictMode==='reschedule'});setModal(false);if(campaignSuggestion)window.dispatchEvent(new window.Event('rooz-campaign-state'));setSelected(draft.date);setCursor(parse(draft.date));if('local' in result)return;await refresh();toast(goalConflictMode==='reschedule'&&goalCollisions.length?'رویداد ذخیره شد و جلسهٔ متداخل برای جابه‌جایی آزاد شد.':draft.shared?'دعوت ثبت شد؛ منتظر تأیید پارتنرت هستیم.':'رویداد شخصی ذخیره شد.')}catch(e){setFormError((e as Error).message)}finally{setSaving(false)}}
 async function remove(){if(saving)return;setSaving(true);try{const result=await mutate({action:'delete',id:editing?.id,revision:editing?.revision});setModal(false);if('local' in result)return;await refresh();toast('رویداد حذف شد.')}catch(e){setFormError((e as Error).message)}finally{setSaving(false)}}
 async function saveProfile(e:React.FormEvent){e.preventDefault();if(saving)return;setSaving(true);try{await mutate({action:'profile',...profile});await refresh();toast('تنظیمات ذخیره شد.')}catch(e){toast((e as Error).message)}finally{setSaving(false)}}
 async function importOld(){setImporting(true);try{for(const e of legacy){if(data?.events.some(x=>x.id==='legacy-'+e.id))continue;await mutate({action:'save',event:{...blank(e.date),id:'legacy-'+e.id,title:e.title,start:e.start,end:e.end,notes:e.notes||'',category:categories[e.cat]?e.cat:'personal'}})}localStorage.removeItem('rooz-events-v1');setLegacy([]);await refresh();toast('برنامه‌های قبلی منتقل شدند.')}catch(e){toast((e as Error).message)}finally{setImporting(false)}}
 function exportCalendar(){
 const escape=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
 const stamp=(d:string,t:string)=>d.replaceAll('-','')+'T'+t.replace(':','')+'00';
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rooz Together//FA',...rows.filter(e=>e.invitation_status!=='declined').flatMap(e=>['BEGIN:VEVENT','UID:'+e.id+'@rooz','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,''),'DTSTART;TZID=Asia/Tehran:'+stamp(e.date,e.start),'DTEND;TZID=Asia/Tehran:'+stamp(e.date,e.end),'SUMMARY:'+escape(e.title),'DESCRIPTION:'+escape(e.notes),...(e.repeat_rule&&e.repeat_rule!=='none'?['RRULE:FREQ='+({daily:'DAILY',daily_except_friday:'WEEKLY;BYDAY=SA,SU,MO,TU,WE,TH',weekly:'WEEKLY',monthly:'MONTHLY'} as Record<string,string>)[e.repeat_rule]+';UNTIL='+e.repeat_until!.replaceAll('-','')+'T235959Z']:[]),...(e.reminder_minutes?['BEGIN:VALARM','TRIGGER:-PT'+e.reminder_minutes+'M','ACTION:DISPLAY','DESCRIPTION:'+escape(e.title),'END:VALARM']:[]),'END:VEVENT']),'END:VCALENDAR'];
 const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='rooz-together.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function act(body:Record<string,unknown>){const result=await mutate(body.action==='preferences'?{...body,revision:data?.preferences?.[0]?.revision??0}:body);if(body.action==='disconnect'){membershipVersion.current++;await local.disconnected();setPartnerCycle(null);setCycle(current=>current?{...current,sharing:false}:null);setData(current=>current?{...current,couple:null,members:current.members.filter(member=>member.id===current.me)}:null)}if(!('local' in result))await refresh();return result}
 async function sendMood(){if(moodSaving||!mood||!hasPartner)return;setMoodSaving(true);setMoodMsg('');try{await act({action:'mood',mood});setMoodMsg('حس‌وحالت با پارتنرت به اشتراک گذاشته شد.')}catch(e){setMoodMsg(e instanceof Error?e.message:'ارسال حس‌وحال انجام نشد. دوباره تلاش کن.')}finally{setMoodSaving(false)}}
 async function updateCycleSharing(enabled:boolean){if(!cycle||!data?.couple||cycleSharingSaving)return;setCycleSharingSaving(true);try{await fetchWithTimeout('/api/cycle',{method:'POST',credentials:'include',headers:{'X-Rooz-Account':data.me,'Content-Type':'application/json'},body:JSON.stringify({action:'share',enabled,space:data.couple})},undefined,async response=>{const result=await response.json() as {error?:string};if(!response.ok)throw Error(result.error||'اشتراک‌گذاری ذخیره نشد.')});setCycle(current=>current?{...current,sharing:enabled}:current);toast(enabled?'چرخه برای پارتنر قابل‌نمایش شد.':'نمایش چرخه برای پارتنر متوقف شد.')}catch(error){toast(error instanceof Error?error.message:'تغییر اشتراک‌گذاری ذخیره نشد.')}finally{setCycleSharingSaving(false)}}

 function applyQuick(){
  const result=quickParse(quickText);
  if(!result.draft){setQuickMessage(result.error||'ساعت را بررسی کن.');dialog.current?.querySelector<HTMLInputElement>('.quick-entry input')?.focus();return}
  recordUsage('quick_add');
  setDraft({...draft,...result.draft,all_day:false,repeat_until:repeatEnd(result.draft.date)});
  setQuickText('');
  setFormError('');
  setQuickMessage('تاریخ و ساعت را بررسی کن و ذخیره کن. '+result.warnings.join(' '));
 }
 function repeatEnd(date:string){
  return !editing&&draft.repeat_rule==='none'?key(add(parse(date),28)):draft.repeat_until;
 }
 function changeStart(start:string){
  const length=minutes(draft.end)-minutes(draft.start);
  const end=minutes(start)+length;
  setFormError('');
  setDraft({...draft,start,end:!editing&&length>0&&end<1440?clock(end):draft.end});
 }
 useEffect(()=>{
  if(!formError||!modal)return;
  const selector=formError===eventTitleRequired?'#event-title':formError===eventVisibilityRequired?'#event-partner-visibility':'.form-error';
  const target=dialog.current?.querySelector<HTMLElement>(selector);
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'center'});
 },[modal,formError]);

 const collisions=useMemo(()=>{
  if(!modal)return [];
  const collisionEnd=draft.repeat_rule&&draft.repeat_rule!=='none'?draft.repeat_until||draft.date:draft.date;
  const candidates=expandEvents([{...draft,id:draft.id||'new-draft',owner_id:data?.me||'',shared:Number(draft.shared),revision:draft.revision||0}],draft.date||selected,collisionEnd||selected);
  const existing=[...expandEvents(rows,draft.date||selected,collisionEnd||selected),...goalSessionEvents];
  return Array.from(new Map(candidates.flatMap(e=>conflictsFor(e,existing,data?.me||'')).map(e=>[e.id+e.date,e])).values());
 },[modal,draft,data?.events,goalSessionEvents,data?.me,selected]);
 const goalCollisions=collisions.filter(c=>c.is_goal_session);
 function chooseCal(c:string){setCal(c);localStorage.setItem('rooz-calendar-system',c)}
 const filtered=calendarEvents.filter(e=>(person==='all'||person==='me'&&(e.owner_id===data?.me||e.shared)||person==='partner'&&(e.owner_id===partner?.id||e.shared))&&(!search||(e.title+' '+e.notes).toLowerCase().includes(search.toLowerCase())));
 const onDate=(date:string)=>filtered.filter(e=>e.date===date).sort((a,b)=>a.start.localeCompare(b.start));
 const cycleMap=useMemo(()=>cycle?cycleMarks(cycle.logs,cycle.settings,key(add(cursor,-45)),key(add(cursor,90))):{marks:{},uncertain:false},[cycle,cursor]);
 const selectedCycle=(cycleMap.marks as Record<string,string[]>)[selected]||[];
 // A partial month is useful for browsing, but cannot prove that any slot is free.
 // Recheck just the selected day before suppressing an otherwise useful timeline.
 const selectedExpansion=events.incompleteRecurrence?expandEvents(rows,selected,selected):events;
 const dayBusy=selectedExpansion===events?calendarEvents:[...selectedExpansion,...goalSessionEvents];
 const availabilityUnknown=selectedExpansion.incompleteRecurrence===true;
 const dayEvents=onDate(selected),slots=availabilityUnknown?[]:freeSlots(data?.members||[],dayBusy,selected,duration);
 const sharedToday=calendarEvents.filter(e=>e.date===selected&&e.shared&&e.invitation_status!=='declined');
 const mine=calendarEvents.filter(e=>e.date===selected&&(e.owner_id===data?.me||e.shared)),theirs=calendarEvents.filter(e=>e.date===selected&&(e.owner_id===partner?.id||e.shared));
 function navigate(n:number){let d=view==='week'?add(cursor,n*7):n>0?startMonth(add(startMonth(cursor,cal),32),cal):startMonth(add(startMonth(cursor,cal),-1),cal);setCursor(d);setSelected(key(d))}
 function selectDate(d:Date){setSelected(key(d));setCursor(d)}
 function EventCard({event:e,compact=false}:{event:Event;compact?:boolean}){let owner=data?.members.find(m=>m.id===e.owner_id);return <button className={`event-card ${categories[e.category]?.className||'purple'} ${compact?'compact':''} ${e.is_goal_session?'goal-session-card':''}`} onClick={()=>e.is_goal_session?setPage('goals'):openEvent(e)}><span className="event-line" style={{background:e.color}}/><span className="event-body"><span className="event-title">{e.visibility==='busy'&&e.owner_id!==data?.me&&<LockKeyhole size={13}/>} {e.title}{e.repeat_rule&&e.repeat_rule!=='none'&&<Repeat2 size={12}/>}</span><span className="event-meta"><Clock3 size={12}/>{e.all_day?<span>تمام‌روز</span>:<bdi>{e.start} – {e.end}</bdi>}<span className="separator">·</span>{e.is_goal_session?'جلسهٔ هدف':e.shared?({pending:'دعوت در انتظار',accepted:'قرار تأییدشده',declined:'دعوت ردشده',proposed:'زمان جایگزین'} as Record<string,string>)[e.invitation_status||'']||'برنامهٔ مشترک':e.external_source==='google'&&e.owner_id===data?.me?(e.calendar_name?`گوگل · ${e.calendar_name}`:'تقویم گوگل'):e.owner_id===data?.me?'من':owner?.name||'پارتنر'}</span></span>{!compact&&<span className={'event-owner '+(e.shared?'shared':e.owner_id===data?.me?'':'partner')}>{e.is_goal_session?<Target size={16}/>:e.shared?<Users size={16}/>:e.owner_id===data?.me?<UserRound size={16}/>:<span>{owner?.name.slice(0,1)||'پ'}</span>}</span>}</button>}
 const readonly=editing&&(editing.owner_id!==data?.me||editing.read_only_remote===true);
 const currentEvent=editing?data?.events.find(e=>e.id===editing.id):null;
 const cycleEligible=data?.cycleEligible===true;
 const cycleTab={id:'cycle',label:'چرخه من',icon:CalendarHeart};
  const navItems=[{id:'today',label:'روز من',icon:Sun},{id:'calendar',label:'تقویم',icon:CalendarDays},...(featureOn('goals')?[{id:'goals',label:'هدف‌های من',icon:Target}]:[]),...(hasPartner||featureOn('couple')||featureOn('free-time')?[{id:'partner',label:hasPartner?'زمان ما':'زمان من',icon:Users}]:[]),...(featureOn('tasks')?[{id:'board',label:'کارها',icon:ListChecks}]:[]),{id:'settings',label:'تنظیمات',icon:Settings2}];
  const mobileTabs=navItems.slice(0,-1);
  const bottomItems=cycleEligible?[...mobileTabs,cycleTab]:mobileTabs;
  const desktopItems=cycleEligible?[...navItems.slice(0,-1),cycleTab,navItems[navItems.length-1]]:navItems;
 const navigateTab=(id:string)=>{setPage(id)};
 const navigateNotification=(id:string,source?:string|null)=>{navigateTab(id);if(source){
  const row=data?.events.find(event=>event.id===source);
  if(row){setSelected(row.date);setCursor(parse(row.date));openEvent(row)}
 }};
 const openContextualErrorReport=(errorCode:string)=>{setContextualFeedback({category:'bug',pageId:page,errorCode});setPage('settings');setSettingsSubpage('report-bug')};
 function openSettings(section:SettingsSubpage){
  setSettingsSubpage(section);
  setPage('settings');
 }
 const signInRequired=unauthorized||status.sessionExpired;
 const connectionError=status.sessionExpired?'نشست ورود روی این دستگاه معتبر نیست. دوباره وارد شو. کد خطا: CALENDAR_401':error;
 const gettingAction=!data?.events.length?{label:'اولین رویدادت را بساز',run:()=>openEvent()}:featureOn('tasks')&&!data?.personal_tasks?.length?{label:'اولین کارت را اضافه کن',run:()=>setPage('board')}:featureOn('goals')?{label:(data?.goal_sessions||[]).some(session=>session.owner_id===data?.me&&session.date>=key(today()))?'جلسه‌های هدفم را ببین':'هدف‌هایم را ببین',run:()=>setPage('goals')}:featureOn('couple')&&!hasPartner&&!status.offline?{label:'پارتنرت را دعوت کن',run:()=>openSettings('partner')}:featureOn('reminders')?{label:'یادآوری‌ها را تنظیم کن',run:()=>openSettings('notifications')}:{label:'تنظیمات',run:()=>openSettings(null)};
 // Draft dialogs and sync queues have component state outside data. Do not
 // mount any account surface while its active connection is unverified.
 if(viewHold)return signInRequired?<main role="alert"><p>{connectionError}</p><a href="/login" target="_top">ورود به حساب</a></main>:<main role="status" aria-busy="true">در حال بررسی دسترسی… <button type="button" onClick={()=>void refresh()}>بررسی دوباره</button></main>;
 return <PickerCalendar.Provider value={cal}><div className="app-shell"><aside className="sidebar"><a className="brand" href="/" aria-label="روزاما"><span className="brand-mark"><CalendarDays/></span><strong>روزاما<span>ROOZAMA</span></strong></a><p className="brand-caption">{hasPartner?'دو نفر. یک ریتم مشترک.':'روزت را با ریتم خودت بساز.'}</p><button className="primary" onClick={()=>openEvent()}><Plus size={18}/>رویداد جدید</button><nav>{desktopItems.map(n=><button key={n.id} aria-current={page===n.id?'page':undefined} className={page===n.id?'active':''} onClick={()=>setPage(n.id)}><n.icon size={19}/>{n.label}</button>)}</nav>{hasPartner&&<div className="sidebar-note"><Users size={25}/><h3>کنار هم، حتی در روزهای شلوغ.</h3><p>برای زمان‌های مشترکتان جا باز کنید.</p><span className="tiny-avatars"><i><UserRound size={16}/></i><i><UserRound size={16}/></i></span></div>}<div className="sidebar-profile"><span className="avatar me"><UserRound size={19}/></span><div>{me?.name||'حساب من'}<small><ShieldCheck size={11}/>{hasPartner?'خصوصی · فضای دونفره':'خصوصی · فضای شخصی'}</small></div></div></aside>
 <main><header className="topbar has-mobile-settings"><div className="mobile-brand"><span className="brand-mark"><CalendarDays size={19}/></span><strong>روزاما</strong><span className="together-tag">{hasPartner?'دونفره':'شخصی'}</span></div><div className="breadcrumb">فضای شخصی <ChevronLeft size={12}/> {desktopItems.find(n=>n.id===page)?.label}</div><div className="top-actions">{data?.me&&!status.offline&&<NotificationCenter key={JSON.stringify([data.me,data.couple])} account={data.me} navigate={navigateNotification}>{data.campaignsEnabled&&<CampaignCards account={data.me} accept={acceptSuggestion} edit={editSuggestion}/>}</NotificationCenter>}<button className="icon-button" aria-label="جستجوی برنامه‌ها" onClick={()=>{setSearchOpen(!searchOpen);setPage('calendar');setView('agenda')}}><Search size={19}/></button><button className="icon-button" aria-label="همگام‌سازی" onClick={()=>refresh()}><RefreshCw size={17} className={syncing?'spin':''}/></button>{<button type="button" className="icon-button header-settings" aria-label="تنظیمات" aria-current={page==='settings'?'page':undefined} title="تنظیمات" onClick={()=>navigateTab('settings')}><Settings2 size={20}/><span className="header-settings-label">تنظیمات</span></button>}</div></header>
 <section className="intro" hidden={page==='cycle'}><div><span className="eyebrow">{fmt(today(),{weekday:'long',day:'numeric',month:'long'})}<i/><bdi dir="ltr">{fmt(today(),{day:'numeric',month:'short',year:'numeric'},'gregory')}</bdi></span><h1>{page==='partner'?(hasPartner?'برای با هم بودن، وقت داریم.':'زمانی برای خودت.'):page==='board'?'کارها و روزهای خاص':page==='goals'?'هدف‌های من، قدم‌به‌قدم.':page==='cycle'?'چرخه من':page==='settings'?'تنظیمات':page==='calendar'?(hasPartner?'روزهای پیش روی ما.':'روزهای پیش روی تو.'):(hasPartner?'روزهای بهتر، کنار هم.':'روزت را با ریتم خودت بساز.')}</h1><p>{page==='board'?'کارهایت را پیگیری کن و تاریخ‌های مهم را به خاطر بسپار.':page==='partner'?(hasPartner?'برنامه‌ها را ببینید و یک زمان مشترک پیدا کنید.':'برنامه‌ها و وضعیت زمان خودت را ببین.'):page==='settings'?'حساب، ساعت‌های آزاد و ترجیح‌های تقویم.':(hasPartner?'کمی نظم برای کارها، کمی وقت برای همدیگر.':'برنامه‌ها، کارها و روزهای مهم خودت را یک‌جا ببین.')}</p></div><button className="primary desktop-add" onClick={()=>openEvent()}><Plus size={17}/>رویداد جدید</button></section>
 <SyncStatus status={status} local={local}/>
 {connectionError&&<div className="connection-error" role="alert"><AlertCircle size={18}/><span>{connectionError}{data&&' آخرین اطلاعات دریافت‌شده نمایش داده می‌شود.'}</span><div className="connection-error-actions">{signInRequired?<a href="/login" target="_top"><LogIn size={16}/> ورود به حساب</a>:<button type="button" onClick={()=>refresh()}>تلاش مجدد</button>}{!signInRequired&&<button type="button" className="outline-button compact-btn" onClick={()=>openContextualErrorReport('SYNC_CONNECTION_ERROR')}>گزارش مشکل</button>}</div></div>}
 {loading&&<div className="loading"><LoaderCircle className="spin"/>در حال دریافت برنامه‌ها…</div>}
 {!loading&&needsName&&<form className="settings-card profile-completion" onSubmit={saveProfile}><h2>اسمت را چه بنویسیم؟</h2><label>نام نمایشی<input required maxLength={40} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})}/></label><button type="submit" className="primary" disabled={saving}>تکمیل پروفایل</button></form>}
 {!loading&&!!data&&!needsName&&<>
 {page==='today'&&<>{data?.showGettingStarted&&!guideDismissed&&<section className="getting-started"><div><span>✦ شروعی برای روزهای تو</span><h2>اولین قدم، با ریتم خودت.</h2><p>هر وقت آماده‌ای، از همین‌جا شروع کن.</p></div><div><button className="primary" onClick={gettingAction.run}>{gettingAction.label}</button><button className="outline-button" onClick={()=>{try{localStorage.setItem('rooz-guide-dismissed:'+data.me,'1')}catch{}setGuideDismissed(true)}} aria-label="بستن راهنمای شروع">بعداً</button></div></section>}<InstallApp compact/>{hasPartner&&<Invitations rows={rows} me={data?.me||''} onOpen={openEvent}/>}
 <div className="section-heading"><h2>برنامهٔ روز</h2><button className="text-button" onClick={()=>{setPage('calendar');setView('month')}}>دیدن تقویم<ChevronLeft size={15}/></button></div><WeekStrip cursor={cursor} selected={selected} cal={cal} onSelect={selectDate} events={calendarEvents} onMove={n=>selectDate(add(cursor,n*7))}/><div className="day-availability"><MembersFilter person={person} hasPartner={hasPartner} partnerName={partner?.name} onChange={setPerson}/><DayTimeline hasPartner={hasPartner} key={selected} date={selected} members={(data?.members||[]).filter(m=>person==='all'||(person==='me'?m.id===data?.me:m.id!==data?.me))} events={dayBusy} availabilityUnknown={availabilityUnknown}/></div><div className="list-heading"><span className="muted-label">{fa(dayEvents.length)} رویداد</span></div><div className="event-list">{dayEvents.length?dayEvents.map(e=><EventCard key={e.id} event={e}/>):<Empty/>}</div>{data&&featureOn('goals')&&<TodayGoals local={local} status={status} couple={data.couple??null} key={JSON.stringify([data.me,data.couple])} account={data.me} open={()=>setPage('goals')}/>}{hasPartner&&<section className="together-card"><div className="together-top"><span className="pill"><span className="status-dot"/>فضای مشترک شما</span><span className="muted-label"><LockKeyhole size={12}/>فقط برای دو نفر</span></div><div className="couple-row"><div className="couple-person"><span className="large-avatar me"><UserRound size={28} strokeWidth={1.4}/></span><strong>{me?.name||'من'}</strong><small>{fa(mine.length)} برنامه در این روز</small></div><div className="couple-middle"><span className="connect-line"/><span className="connection-symbol"><Users size={22}/></span><span className="connect-line"/></div><div className="couple-person"><span className={'large-avatar partner '+(!hasPartner?'waiting':'')}><UserRound size={28} strokeWidth={1.4}/></span><strong>{partner?.name||'پارتنر تو'}</strong><small>{hasPartner?fa(theirs.length)+' برنامه در این روز':'در انتظار پیوستن'}</small></div></div><div className="together-bottom"><div><span className="soft-icon"><Clock3 size={18}/></span><div><strong>{hasPartner?availabilityUnknown?'زمان آزاد این روز قابل بررسی نیست':slots.length?'بازهٔ بدون برنامهٔ ثبت‌شده پیدا شد':'بازهٔ بدون برنامهٔ کافی پیدا نشد':'یک تقویم، برای هر دوی شما'}</strong><small>{hasPartner?availabilityUnknown?'الگوی بعضی برنامه‌های تکراری مشخص نیست.':slots.length?`${clock(slots[0][0])} تا ${clock(slots[0][1])} · اولین بازهٔ آزاد`:'بازهٔ آزاد یا روز انتخاب‌شده را تغییر بدهید.':'برنامه‌های پارتنرت بعد از ورود او اینجا دیده می‌شود.'}</small></div></div><button onClick={()=>setPage('partner')} aria-label="مشاهده زمان مشترک"><ArrowUpLeft size={21}/></button></div></section>}</>}
 {page==='calendar'&&<section className="calendar-panel"><PeriodNavigation cursor={cursor} cal={cal} mode={view==='week'?'week':'month'} onMove={navigate} onToday={()=>selectDate(today())}/><div className="calendar-options"><div className="segments">{[['month','ماه'],['week','هفته'],['agenda','برنامه‌ها']].map(([v,label])=><button key={v} className={view===v?'active':''} onClick={()=>setView(v)}>{label}</button>)}</div><select className="calendar-system" aria-label="نوع تقویم" value={cal} onChange={e=>chooseCal(e.target.value)}><option value="persian">شمسی</option><option value="gregory">میلادی</option></select></div>{searchOpen&&<div className="searchbox"><Search size={17}/><input placeholder="عنوان یا توضیحات رویداد…" value={search} onChange={e=>setSearch(e.target.value)}/><button aria-label="بستن جستجو" onClick={()=>{setSearch('');setSearchOpen(false)}}><X size={16}/></button></div>}<MembersFilter person={person} hasPartner={hasPartner} partnerName={partner?.name} onChange={setPerson}/>
 {view==='month'&&<><div className="month-weekdays">{weekDays.map(d=><span key={d}>{d}</span>)}</div><div className="month-grid">{(()=>{let first=startMonth(cursor,cal),next=startMonth(add(first,32),cal),begin=startWeek(first),n=Math.ceil(Math.round((+next-+begin)/86400000)/7)*7;return Array.from({length:n},(_,i)=>{let d=add(begin,i),k=key(d),items=onDate(k);return <button key={k} aria-pressed={k===selected} aria-current={k===key(today())?'date':undefined} className={`month-day ${parts(d,cal).month!==parts(cursor,cal).month?'outside':''} ${k===selected?'selected':''} ${k===key(today())?'is-today':''}`} onClick={()=>selectDate(d)}><i style={visuallyHiddenDate}>{monthDateName(d,cal,marksEn)}</i><span aria-hidden="true">{cal==='persian'?fa(parts(d,cal).day):parts(d,cal).day}</span><small aria-hidden="true">{cal==='persian'?d.getDate():fa(parts(d).day)}</small><DayBadges marks={dayMarks.days[k]} en={marksEn}/><div className="day-dots">{items.slice(0,3).map(e=><i key={e.id} className={e.shared?'shared':e.owner_id===data?.me?'':'partner'}/>)}</div>{cycle?.settings.enabled&&cycle.settings.show_dots&&<span className="cycle-dots" aria-label={((cycleMap.marks as Record<string,string[]>)[k]||[]).map(m=>cycleLabels[m]).join("، ")}>{((cycleMap.marks as Record<string,string[]>)[k]||[]).map(m=><i key={m} className={"cycle-dot "+m}/>)}</span>}{person!=='me'&&sharedCycle?.marks[k]?.length&&<span className="cycle-dots partner-cycle-dots" aria-label={'چرخه پارتنر · '+sharedCycle.marks[k].map(m=>cycleLabels[m]).join('، ')}>{sharedCycle.marks[k].map(m=><i key={m} className={'cycle-dot '+m}/>)}</span>}<div className="desktop-events">{items.slice(0,2).map(e=><span key={e.id} className={categories[e.category]?.className||'purple'}>{e.title}</span>)}</div></button>})})()}</div></>}
 {view==='week'&&<WeekStrip marks={dayMarks.days} en={marksEn} cursor={cursor} selected={selected} cal={cal} onSelect={selectDate} events={calendarEvents}/>}
 <div className="selected-date-title"><h3>{view==='agenda'?fmt(cursor,{month:'long',year:'numeric'},cal):fmt(parse(selected),{weekday:'long',month:'long',day:'numeric'},cal)}</h3><button className="icon-button" aria-label="افزودن رویداد به روز انتخاب‌شده" onClick={()=>openEvent()}><Plus size={18}/></button></div>{markAccount&&<MarkDetails key={markAccount+selected} marks={dayMarks.days[selected]} failed={dayMarks.failed} account={markAccount} en={marksEn}/>}{person!=='me'&&sharedCycle?.marks[selected]&&<p>چرخه پارتنر · {sharedCycle.marks[selected].map(m=>cycleLabels[m]).join('، ')}</p>}{selectedCycle.length>0&&view!=='agenda'&&<div className="cycle-day-detail"><strong>چرخه من</strong>{selectedCycle.map(m=><span key={m}><i className={"cycle-dot "+m}/>{cycleLabels[m]}</span>)}{cycleMap.uncertain&&<small>داده‌ها کم یا چرخه‌ها نامنظم‌اند؛ تاریخ‌های احتمالی عدم قطعیت بیشتری دارند.</small>}</div>}<div className="event-list">{view==='agenda'?(()=>{let s=key(startMonth(cursor,cal)),end=key(startMonth(add(startMonth(cursor,cal),32),cal)),list=filtered.filter(e=>e.date>=s&&e.date<end).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));return list.length?list.map((e,i)=><div key={e.id+e.date}>{(i===0||list[i-1].date!==e.date)&&<p className="agenda-date">{fmt(parse(e.date),{day:'numeric',month:'long',weekday:'long'},cal)}</p>}<EventCard event={e}/></div>):<Empty text="برای این ماه رویدادی پیدا نشد."/>})():dayEvents.length?dayEvents.map(e=><EventCard key={e.id} event={e}/>):<Empty/>}</div></section>}
 {page==='partner'&&!hasPartner&&status.offline&&<p role="status">برای دیدن برنامه‌های مشترک و اطلاعات پارتنر به اینترنت وصل شو.</p>}
 {page==='partner'&&!hasPartner&&!status.offline&&<><WeekStrip cursor={cursor} selected={selected} cal={cal} onSelect={selectDate} events={calendarEvents} onMove={n=>selectDate(add(cursor,n*7))}/><DayTimeline date={selected} members={me?[me]:[]} events={dayBusy} availabilityUnknown={availabilityUnknown}/><div className="section-heading"><h2>برنامه‌های من</h2></div><div className="event-list">{mine.length?mine.map(e=><EventCard key={e.id} event={e}/>):<Empty/>}</div></>}
 {page==='partner'&&hasPartner&&<><Invitations rows={rows} me={data.me} onOpen={openEvent}/><div className="date-picker-row"><h3>انتخاب روز</h3><DatePicker aria-label="روز زمان آزاد مشترک" value={selected} onChange={value=>{if(value)selectDate(parse(value))}}/><button className="icon-button slot-add" aria-label="رویداد جدید" onClick={()=>openEvent()}><Plus size={20}/></button></div><section aria-labelledby="couple-today-title"><div className="section-heading"><h2 id="couple-today-title">برنامه‌های مشترک</h2></div><div className="event-list">{sharedToday.length?sharedToday.map(e=><EventCard event={e} key={e.id}/>):<Empty text="برای این روز برنامهٔ مشترکی ثبت نشده."/>}</div></section><FreeNow members={data.members} me={data.me} act={act} toast={toast}/>{featureOn('couple')&&<section className="feature-card mood-card"><h3>حس‌وحال ما</h3><p className="helper">حس امروزت را انتخاب کن و برای پارتنرت بفرست.</p><div className="mood-received">{moods.find(row=>row.user_id===partner?.id)?.mood?<>حس‌وحال پارتنرت: <strong>{moods.find(row=>row.user_id===partner?.id)?.mood}</strong></>:"پارتنرت هنوز حس‌وحالش را نفرستاده است."}</div><div className="mood-grid">{moodOptions.map(([emoji,label])=><button type="button" key={label} className={mood===label?"active":""} aria-pressed={mood===label} onClick={()=>setMood(label)} disabled={moodSaving}><span aria-hidden="true">{emoji}</span><small>{label}</small></button>)}</div><button type="button" className="primary mood-send" disabled={!mood||moodSaving} onClick={()=>void sendMood()}>{moodSaving?"در حال ارسال…":"ارسال حس‌وحال"}</button>{moodMsg&&<p role="status" className="helper">{moodMsg}</p>}</section>}<section className="free-panel"><div className="section-heading"><h2><Clock3 size={19}/>وقت آزاد مشترک</h2><select aria-label="حداقل مدت زمان مشترک" value={duration} onChange={e=>setDuration(Number(e.target.value))}><option value={30}>۳۰ دقیقه</option><option value={60}>۱ ساعت</option><option value={120}>۲ ساعت</option></select></div>{slots.length?<div className="free-slots">{slots.map((slot,i)=><button key={i} onClick={()=>openEvent(undefined,selected,slot)}><bdi>{clock(slot[0])} — {clock(slot[1])}</bdi><small>{fa(slot[1]-slot[0])} دقیقه بدون برنامهٔ ثبت‌شده</small></button>)}</div>:<div className="free-empty"><CalendarDays size={24}/><span>{availabilityUnknown?'الگوی بعضی برنامه‌های تکراری این روز کامل نیست. فعلاً نمی‌توانیم زمان آزاد مشترک را مشخص کنیم.':'بازه‌ای با این مدت پیدا نشد. روز یا مدت را تغییر بده.'}</span></div>}</section><WeekStrip cursor={cursor} selected={selected} cal={cal} onSelect={selectDate} events={calendarEvents} onMove={n=>selectDate(add(cursor,n*7))}/>
 <SmartPlanner members={data.members} rows={[...rows,...goalSessionEvents]} onChoose={(date,range)=>{openEvent(undefined,date,range);setDraft((draft:ReturnType<typeof blank>)=>({...draft,shared:true,google_sync:false,title:'قرار دونفره'}))}}/><div className="partner-top"><span className="large-avatar partner"><UserRound size={26}/></span><div><h2>{partner?.name||'پارتنر تو'}</h2><p>برنامه‌های شما به‌صورت خودکار همگام می‌شوند.</p></div><span className="connection-tag"><span className="status-dot"/>متصل</span></div><DayTimeline date={selected} members={data.members} events={dayBusy} availabilityUnknown={availabilityUnknown} hasPartner/><div className="section-heading"><h2>برنامه‌های {partner?.name||'پارتنر'}</h2><span className="muted-label">{fa(theirs.filter(e=>!e.shared).length)} رویداد</span></div><div className="event-list">{theirs.filter(e=>!e.shared).length?theirs.filter(e=>!e.shared).map(e=><EventCard event={e} key={e.id}/>):<Empty text="رویدادی برای پارتنرت ثبت نشده."/>}</div>{sharedCycle&&<PartnerCycleCard value={sharedCycle}/>}</>}
 {page==='board'&&<PlannerBoard onSharedTasks={()=>recordUsage('shared_tasks')} key={data?.couple||'solo'} hasPartner={hasPartner} personal={<PersonalTasks tasks={data?.personal_tasks||[]} act={act} toast={toast}/>} tasks={data?.tasks||[]} milestones={data?.milestones||[]} members={data?.members||[]} me={data?.me||''} act={act} toast={toast}/>}
 {page==='goals'&&data&&<Goals local={local} status={status} key={JSON.stringify([data.me,data.couple])} me={data.me} couple={data.couple||null} hasPartner={hasPartner} calendar={cal} onChanged={()=>void refresh(true)}/>}
 {page==='cycle'&&cycleEligible&&<article className="cycle-page"><h1>چرخه من</h1><PeriodTracker account={data?.me??''} data={cycle} loading={cycleLoading} error={cycleError} reload={reloadCycle} paired={hasPartner?data?.couple:null} onOpenSharing={()=>openSettings('cycle')} onBack={()=>setPage('today')}/></article>}
 {page==='settings'&&<SettingsHub account={data?.me??''}
  deviceLease={local.connection?.account===data?.me?local.connection?.lease:undefined}
  activeSubpage={settingsSubpage}
  onSelectSubpage={setSettingsSubpage}
  contextualFeedback={contextualFeedback}
  onClearContextualFeedback={()=>setContextualFeedback(null)}
  userEmail={authMeta.email}
  accountDeletionEnabled={authMeta.accountDeletionEnabled}
  analytics={analytics}

  me={me}
  partner={hasPartner?partner:undefined}
  hasPartner={hasPartner}
  offline={status.offline}
  ready={!!data}
  members={data?.members||[]}
  theme={theme}
  glassEnabled={glassEnabled}
  glassIntensity={glassIntensity}
  glassBlur={glassBlur}
  reflectionIntensity={reflectionIntensity}
  motionEffects={motionEffects}
  motionIntensity={motionIntensity}
  cal={cal}
  appearanceSaving={appearanceSaving}
  applyAppearance={applyAppearance}
  selectTheme={selectTheme}
  chooseCal={chooseCal}
  saveAppearance={async()=>{if(appearanceSaving)return;setAppearanceSaving(true);try{await act({action:'preferences',theme,calendar:cal,glassEnabled,glassIntensity,glassBlur,reflectionIntensity,motionEffects,motionIntensity});toast('تنظیمات ذخیره شد.')}catch(e){toast((e as Error).message)}finally{setAppearanceSaving(false)}}}
  resetAppearance={async()=>{const defaults={...DEFAULT_APPEARANCE};applyAppearance(defaults);setAppearanceSaving(true);try{await act({action:'preferences',...defaults,calendar:cal});toast('تنظیمات ظاهر بازنشانی شد.')}catch(e){toast((e as Error).message)}finally{setAppearanceSaving(false)}}}
  featureOn={featureOn}
  featureSaving={featureSaving}
  setFeature={setFeature}
  cycleEligible={cycleEligible}
  cycleGender={data?.cycleGender}
  cycle={cycle}
  cycleSharingSaving={cycleSharingSaving}
  setCycleOptIn={setCycleOptIn}
  updateCycleSharing={updateCycleSharing}
  onOpenCycle={()=>setPage('cycle')}
  onCycleGenderChange={async(gender)=>{const r=await fetchWithTimeout('/api/cycle',{method:'POST',headers:{'X-Rooz-Account':data?.me??'','Content-Type':'application/json'},body:JSON.stringify({action:'gender',gender})});if(r.ok)await Promise.all([reloadCycle(),refresh()]);else toast('تغییر جنسیت ذخیره نشد.')}}
  onCycleErased={async()=>{cycleVersion.current++;setCycle(null);setPartnerCycle(null);await Promise.allSettled([reloadCycle(),refresh()])}}
  profileName={profile.name}
  onProfileNameChange={name=>setProfile({...profile,name})}
  profileSaving={saving}
  onSaveProfile={saveProfile}
  lastSync={lastSync}
  onRefresh={()=>refresh()}
  onExportCalendar={exportCalendar}
  legacyCount={legacy.length}
  importingLegacy={importing}
  onImportLegacy={importOld}
  onGcalStatusLoaded={setGcalStatus}
  act={act}
  toast={toast}
  fa={fa}
 />}
 </>}
 <footer className="sync-footer"><Cloud size={13}/><span>{error||status.offline||status.queue.length?'همگام‌سازی متوقف شده':lastSync?'آخرین همگام‌سازی '+lastSync:'در انتظار اتصال'}</span><i/><span>به وقت تهران</span></footer>{data?.campaignsEnabled&&!status.offline&&page==='today'&&<CampaignCards key={data.me} dashboard account={data.me} accept={acceptSuggestion} edit={editSuggestion}/>}</main>
 <nav className="bottom-nav" aria-label="ناوبری اصلی">{bottomItems.map(n=><button type="button" key={n.id} className={page===n.id?'active':''} aria-current={page===n.id?'page':undefined} onClick={()=>navigateTab(n.id)}><n.icon size={22} strokeWidth={page===n.id?2:1.6}/><span>{n.label}</span>{page===n.id&&<i/>}</button>)}</nav>
 {page!=='cycle'&&page!=='settings'&&page!=='board'&&page!=='goals'&&!(page==='partner'&&hasPartner)&&<button type="button" className="fab" aria-label="رویداد جدید" onClick={()=>openEvent()}><Plus size={26}/></button>}
 <dialog className="event-sheet" aria-labelledby="event-heading" ref={dialog} onCancel={e=>{e.preventDefault();if(!saving)setModal(false)}} onClick={e=>{if(e.target===dialog.current){let r=dialog.current.getBoundingClientRect();if(!saving&&!draft.title&&!quickText&&!draft.notes&&!editing&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))setModal(false)}}}>{sheetAuthorized&&<><div className="sheet-handle" aria-hidden="true"/>
 <div className="modal-head"><div className="modal-icon"><CalendarDays size={21}/></div><h2 id="event-heading" tabIndex={-1}>{readonly?'جزئیات برنامه':editing?'ویرایش رویداد':'رویداد جدید'}</h2><button disabled={saving} className="cancel-event" onClick={()=>setModal(false)} aria-label="انصراف از رویداد"><X size={17}/><span>انصراف</span></button>
 {!readonly&&<button className="primary event-save" form="event-editor" disabled={saving} type="submit" aria-label={!editing&&quickText.trim()?'بررسی جمله':'ذخیره رویداد'}>{saving?<LoaderCircle className="spin" size={17}/>:<Check size={17}/>}{!editing&&quickText.trim()?'بررسی':'ذخیره'}</button>}
 </div>
 <div className="event-content" key={String(modal)}>
 {!editing&&<div className="quick-entry">
 <h3><Sparkles size={17} aria-hidden="true"/>ثبت سریع با یک جمله</h3>
 <div className="inline-form"><input aria-label="جملهٔ رویداد" placeholder="فردا ساعت ۱۸ تا ۲۰ پیاده‌روی" value={quickText} enterKeyHint="next" onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();applyQuick()}}} onChange={e=>{setQuickText(e.target.value);setQuickMessage("")}}/><button type="button" className="outline-button" disabled={!quickText.trim()} onClick={applyQuick}>پرکردن فرم</button></div>{quickMessage&&<p className="helper" role="status">{quickMessage}</p>}</div>}
 <form id="event-editor" noValidate onSubmit={e=>{saveEvent(e).catch(err=>setFormError(err instanceof Error?err.message:'ذخیره رویداد انجام نشد.'))}}>
 {hasPartner&&!readonly&&<section className="event-sharing-panel" aria-label="شرکت در رویداد">
 <p id="event-participation-label">چه کسی شرکت می‌کند؟</p>
 <div className="participation" role="group" aria-labelledby="event-participation-label" aria-describedby="event-participation-hint">
 <button type="button" aria-pressed={!draft.shared} className={!draft.shared?'selected':''} onClick={()=>{if(formError===eventVisibilityRequired)setFormError('');setDraft({...draft,shared:false})}}><UserRound size={17}/>تنها</button>
 <button type="button" aria-pressed={!!draft.shared} className={draft.shared?'selected':''} onClick={()=>{if(formError===eventVisibilityRequired)setFormError('');setDraft({...draft,shared:true,google_sync:editing?draft.google_sync:false})}}><Users size={17}/>دونفره · با دعوت</button>
 </div>
 <p id="event-participation-hint">{draft.shared?'جزئیات رویداد همراه با دعوت برای پارتنرت نمایش داده می‌شود.':'در حالت «تنها»، پایین فرم انتخاب کن پارتنرت چه چیزی ببیند.'}</p>
 </section>}
 <label className="event-title-field">عنوان رویداد<input id="event-title" aria-label="عنوان رویداد" aria-invalid={formError===eventTitleRequired||undefined} aria-describedby={formError===eventTitleRequired?'event-title-error':undefined} required maxLength={100} disabled={!!readonly} value={draft.title} onChange={e=>{if(formError===eventTitleRequired)setFormError('');setDraft({...draft,title:e.target.value})}} placeholder="چه برنامه‌ای داریم؟"/></label>
 {formError===eventTitleRequired&&<p id="event-title-error" className="form-error event-field-error" role="alert">{formError}</p>}
 <section className="event-when" aria-label="زمان رویداد">
 <label>تاریخ<DatePicker required disabled={!!readonly} aria-label="تاریخ رویداد" value={draft.date} onChange={value=>setDraft({...draft,date:value,repeat_until:repeatEnd(value)})}/><small className="date-hint">{draft.date&&`${fmt(parse(draft.date),{weekday:'long'},cal)}، ${fmt(parse(draft.date),{day:'numeric',month:'long',year:'numeric'},cal)}`}</small></label>
 <label className="cycle-check modal-inline-check"><input type="checkbox" disabled={!!readonly} checked={!!draft.all_day} onChange={e=>setDraft({...draft,all_day:e.target.checked,...(draft.start==='00:00'&&draft.end==='23:59'&&!e.target.checked?{start:'09:00',end:'10:00'}:{})})}/>رویداد تمام‌روز</label>
 {!draft.all_day&&<div className="form-row"><label>شروع<TimePicker required disabled={!!readonly} aria-label="ساعت شروع" value={draft.start} onChange={changeStart}/></label><label>پایان<TimePicker required disabled={!!readonly} aria-label="ساعت پایان" value={draft.end} onChange={value=>setDraft({...draft,end:value})}/></label></div>}
 </section>
 <section className="event-options" aria-labelledby="event-options-title">
 <h3 id="event-options-title">دسته‌بندی، رنگ و یادداشت</h3>
 <label>دسته‌بندی<select disabled={!!readonly} value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v.name}</option>)}</select></label><fieldset className="event-palette"><legend>رنگ رویداد</legend><div>{eventPalette.map(([name,color])=><button key={color} type="button" disabled={!!readonly} aria-label={name} title={name} aria-pressed={(draft.color||'#baa6da').toLowerCase()===color.toLowerCase()} style={{backgroundColor:color}} onClick={()=>setDraft({...draft,color})}>{(draft.color||'#baa6da').toLowerCase()===color.toLowerCase()&&<Check size={18}/>}</button>)}</div></fieldset>
 <label>یادداشت<textarea maxLength={3000} rows={2} disabled={!!readonly} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="جزئیات، آدرس یا یک یادداشت…"/></label>
 </section>
 <div className="event-schedule">
 <label className="event-repeat">تکرار<select disabled={!!readonly||!!editing?.recurrence_readonly} value={editing?.recurrence_readonly?'none':draft.repeat_rule||'none'} onChange={e=>setDraft({...draft,repeat_rule:e.target.value,repeat_until:draft.repeat_until||key(add(parse(draft.date),28))})}><option value="none">{editing?.recurrence_readonly?'تکرار سفارشی گوگل (حفظ‌شده)':'بدون تکرار'}</option><option value="daily">روزانه</option><option value="daily_except_friday">هر روز به‌جز جمعه‌ها</option><option value="weekly">هفتگی</option><option value="monthly">ماهانه (میلادی)</option></select></label>
 {data?.notificationsEnabled?<EventReminderFields disabled={!!readonly} date={draft.date} legacy={draft.reminder_minutes} value={draft.reminders} onChange={reminders=>setDraft({...draft,reminders,reminder_minutes:reminders.offsets.find(n=>n>0)??0})}/>:<label>یادآوری<select disabled={!!readonly} value={draft.reminder_minutes??15} onChange={e=>setDraft({...draft,reminder_minutes:Number(e.target.value)})}><option value={0}>خاموش</option><option value={5}>۵ دقیقه قبل</option><option value={15}>۱۵ دقیقه قبل</option><option value={30}>۳۰ دقیقه قبل</option><option value={60}>۱ ساعت قبل</option><option value={1440}>۱ روز قبل</option></select></label>}
 </div>
 {editing?.recurrence_readonly&&<small className="date-hint">الگوی تکرار پیشرفتهٔ تقویم گوگل بدون تغییر حفظ می‌شود؛ برای تغییر قانون تکرار سری از تقویم گوگل اقدام کن.</small>}{draft.repeat_rule!=='none'&&!editing?.recurrence_readonly&&<label>تکرار تا تاریخ<DatePicker required disabled={!!readonly} min={draft.date} max={key(add(parse(draft.date||selected),366))} value={draft.repeat_until} onChange={value=>setDraft({...draft,repeat_until:value})}/><small className="date-hint">ویرایش و حذف برای کل سری است. ماهانه در روز یکسان میلادی؛ ماه‌های فاقد آن روز رد می‌شوند.</small></label>}
 {!draft.external_source&&gcalStatus?.connected&&gcalStatus.syncEnabled&&gcalStatus.syncMode!=='import_only'&&<label className="cycle-check modal-inline-check"><input type="checkbox" disabled={!!readonly} checked={!!draft.google_sync} onChange={e=>setDraft({...draft,google_sync:e.target.checked})}/>ارسال این رویداد به تقویم گوگل</label>}{!!collisions.length&&!readonly&&<div className="conflict-warning" role="alert"><AlertCircle size={17}/><div><strong>با {fa(collisions.length)} {goalCollisions.length?'برنامه یا جلسهٔ هدف':'برنامه'} تداخل دارد</strong><p>{collisions.map(e=>(e.is_goal_session?'[جلسه هدف] ':'')+e.title+' ('+e.start+'–'+e.end+')').join('، ')}</p>{goalCollisions.length?<div className="goal-conflict-choices"><small>برای جلوگیری از رزرو هم‌زمان، ساعت را تغییر بده یا یکی از گزینه‌ها را انتخاب کن:</small><label className="goal-conflict-option"><input type="radio" name="goalConflict" checked={goalConflictMode==='reschedule'} onChange={()=>setGoalConflictMode('reschedule')}/>ذخیره و آزادکردن جلسهٔ هدف برای جابه‌جایی</label><label className="goal-conflict-option"><input type="radio" name="goalConflict" checked={goalConflictMode==='keep'} onChange={()=>setGoalConflictMode('keep')}/>ذخیره با حفظ هر دو (تداخل مشخص می‌ماند)</label></div>:<small>می‌توانی ساعت را تغییر بدهی یا با همین تداخل ذخیره کنی.</small>}</div></div>}
 {hasPartner&&!readonly&&!draft.shared&&<div className="event-visibility-picker">
 <label htmlFor="event-partner-visibility"><Eye aria-hidden="true" size={17}/>پارتنرم چه چیزی می‌بیند؟</label>
 <select id="event-partner-visibility" required value={draft.visibility} aria-invalid={formError===eventVisibilityRequired||undefined} aria-describedby={'event-visibility-hint'+(formError===eventVisibilityRequired?' event-visibility-error':'')} onChange={e=>{if(formError===eventVisibilityRequired)setFormError('');setDraft({...draft,visibility:e.target.value})}}>
 <option value="" disabled>انتخاب کن</option>
 <option value="busy">فقط زمان مشغول‌بودن</option>
 <option value="details">عنوان، زمان و یادداشت</option>
 </select>
 <p id="event-visibility-hint">{draft.visibility==='busy'?'پارتنرت زمان رویداد را می‌بیند، نه عنوان و یادداشت.':draft.visibility==='details'?'پارتنرت عنوان، زمان و یادداشت رویداد را می‌بیند.':'برای پنهان‌کردن عنوان و یادداشت، فقط زمان را نمایش بده.'}</p>
 {formError===eventVisibilityRequired&&<p id="event-visibility-error" className="form-error event-field-error" role="alert">{formError}</p>}
 </div>}
 <p className="helper"><Clock3 size={12}/>ساعت‌ها به وقت تهران هستند.</p>
 {formError&&formError!==eventTitleRequired&&formError!==eventVisibilityRequired&&<p className="form-error" tabIndex={-1} role="alert">{formError}</p>}{readonly?<div className="readonly-note"><LockKeyhole size={16}/>{editing?.read_only_remote?'این رویداد از تقویم فقط‌خواندنی گوگل وارد شده و قابل‌ویرایش نیست.':'ویرایش این برنامه فقط با سازندهٔ آن است.'}</div>:editing&&<div className="modal-actions"><button type="button" disabled={saving} className={"danger-button delete-event "+(deleteConfirm?"armed":"")} aria-label={deleteConfirm?"تأیید حذف رویداد":"حذف رویداد"} onClick={()=>{if(deleteConfirm){remove().catch(err=>setFormError(err instanceof Error?err.message:'حذف رویداد انجام نشد.'))}else setDeleteConfirm(true)}}><Trash2 size={17}/><span>{deleteConfirm?"دوباره بزن؛ حذف شود":"حذف"}</span></button></div>}</form>{hasPartner&&currentEvent&&<EventDiscussion key={currentEvent.id} event={currentEvent} comments={data?.comments||[]} members={data?.members||[]} me={data?.me||''} act={act} toast={toast} onUpdated={()=>setModal(false)}/>}</div></>}</dialog>{data&&!status.offline&&reminder&&<div className="reminder-banner" role="alert"><Bell size={20}/><div><strong>{reminder.title}</strong><p>شروع برنامه: {reminder.time}</p></div><button aria-label="بستن یادآوری" onClick={()=>setReminder(null)}><X size={18}/></button></div>}{notice&&<div className="toast" role="status"><CheckCheck size={18}/>{notice}</div>}</div></PickerCalendar.Provider>
}
function WeekStrip({cursor,selected,cal,onSelect,events,onMove,marks,en=false}:{marks?:MarksByDate;en?:boolean;cursor:Date;selected:string;cal:string;onSelect:(d:Date)=>void;events:Event[];onMove?:(n:number)=>void}){let first=startWeek(cursor);return <>{onMove&&<PeriodNavigation cursor={cursor} cal={cal} mode="week" onMove={onMove} onToday={()=>onSelect(today())}/>}<div className="week-strip">{Array.from({length:7},(_,i)=>{let d=add(first,i),k=key(d);return <button key={k} className={`${selected===k?'selected':''} ${key(today())===k?'today':''}`} onClick={()=>onSelect(d)}><span>{weekDays[i]}</span><strong>{cal==='persian'?fa(parts(d).day):d.getDate()}</strong><small>{cal==='persian'?d.getDate():fa(parts(d).day)}</small><DayBadges marks={marks?.[k]} en={en}/><i className={events.some(e=>e.date===k)?'has-event':''}/></button>})}</div></>}

function PeriodNavigation({cursor,cal,mode,onMove,onToday}:{cursor:Date;cal:string;mode:'week'|'month';onMove:(n:number)=>void;onToday:()=>void}){
 const first=mode==='week'?startWeek(cursor):startMonth(cursor,cal),last=add(first,6);
 const label=mode==='week'?'هفته':'ماه';
 const range=(calendar:string)=>{
  if(mode==='month')return <bdi dir={calendar==='persian'?'rtl':'ltr'}>{fmt(cursor,{month:'long',year:'numeric'},calendar)}</bdi>;
  const a=parts(first,calendar),b=parts(last,calendar);
  const left=fmt(first,{day:'numeric',...(a.month!==b.month||a.year!==b.year?{month:'long' as const}:{}),...(a.year!==b.year?{year:'numeric' as const}:{})},calendar);
  const right=fmt(last,{day:'numeric',month:'long',year:'numeric'},calendar);
  return calendar==='persian'?<><bdi>{left}</bdi>{' تا '}<bdi>{right}</bdi></>:<><bdi dir="ltr">{left}</bdi>{' – '}<bdi dir="ltr">{right}</bdi></>;
 };
 return <div className="period-navigation" aria-label={`جابه‌جایی ${label}`}>
  <div className="period-heading" aria-live="polite" aria-atomic="true"><span className="period-kind">{mode==='week'?'هفتهٔ انتخاب‌شده':'ماه انتخاب‌شده'}</span><h2 dir={cal==='persian'?'rtl':'ltr'}>{range(cal)}</h2><small dir={cal==='persian'?'ltr':'rtl'}>{range(cal==='persian'?'gregory':'persian')}</small></div>
  <div className="period-actions"><button className="period-step" onClick={()=>onMove(-1)} aria-label={`${label} قبل`}><ChevronRight size={20}/><span>{label} قبل</span></button><button className="period-today" onClick={onToday}>امروز</button><button className="period-step" onClick={()=>onMove(1)} aria-label={`${label} بعد`}><span>{label} بعد</span><ChevronLeft size={20}/></button></div>
 </div>
}
