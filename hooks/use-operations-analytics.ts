import { useCallback, useEffect, useRef, useState } from 'react';

type Feature='visit'|'calendar'|'personal_tasks'|'shared_tasks'|'smart_goals'|'quick_add'|'themes'|'pwa';
type Preferences={enabled:boolean;available:boolean};

function signalBlocked() {
 return navigator.doNotTrack==='1'||(navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl===true;
}
const path='/api/analytics/preferences';
function payload(data:unknown):RequestInit {
 return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
}

export function useOperationsAnalytics(userId:string|undefined) {
 const [loaded,setLoaded]=useState<{userId:string;value:Preferences}|null>(null);
 const preferences=loaded?.userId===userId?loaded?.value??null:null;
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState(false);
 const seen=useRef(new Set<string>());
 const day=useRef('');
 useEffect(()=>{
  seen.current.clear();
  if (!userId) return;
  const controller=new AbortController();
  fetch(path,{cache:'no-store',signal:controller.signal}).then(async response=>{
   if (!response.ok) return;
   const value:Preferences=await response.json();
   if (!controller.signal.aborted) setLoaded({userId,value});
  }).catch(()=>{});
  return ()=>controller.abort();
 },[userId]);
 const enabled=Boolean(userId&&preferences?.enabled&&preferences.available);
 const record=useCallback((feature:Feature)=>{
  if (!enabled||signalBlocked()) return;
  const current=new Date().toISOString().slice(0,10);
  if (day.current!==current) {day.current=current;seen.current.clear();}
  if (seen.current.has(feature)) return;
  seen.current.add(feature);
  fetch('/api/analytics/activity',payload({feature})).then(response=>{
   if (!response.ok) seen.current.delete(feature);
  }).catch(()=>seen.current.delete(feature));
 },[enabled]);
 useEffect(()=>{
  if (!enabled) return;
  const visit=()=>{if(document.visibilityState==='visible')record('visit');};
  const installation=()=>record('pwa');
  visit();
  if (matchMedia('(display-mode: standalone)').matches||
      (navigator as Navigator&{standalone?:boolean}).standalone===true) installation();
  window.addEventListener('appinstalled',installation);
  document.addEventListener('visibilitychange',visit);
  return ()=>{
   window.removeEventListener('appinstalled',installation);
   document.removeEventListener('visibilitychange',visit);
  };
 },[enabled,record]);

 async function change(next:boolean) {
  if (!userId || busy || (next&&signalBlocked())) return;
  setBusy(true);
  setError(false);
  try {
   const response=await fetch(path,payload({enabled:next}));
   if (!response.ok) throw Error('Preference update failed');
   setLoaded({userId,value:await response.json()});
   if (!next) seen.current.clear();
  } catch { setError(true); }
  finally { setBusy(false); }
 }
 return {preferences,busy,error,change,record};
}
export type OperationsAnalytics=ReturnType<typeof useOperationsAnalytics>;
