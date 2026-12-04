import {useEffect} from 'react';

const surfaceSelector='.settings-card,.feature-card,.calendar-panel,.event-card,.day-timeline,.together-card,.period-navigation,.partner-top,.free-panel,.milestone-card,.task-card,.install-card,.quick-entry,.cycle-onboarding,.partner-cycle-card,dialog,.primary,.outline-button,.period-step,.fab,.week-strip>button.selected,.bottom-nav button.active';

// Decorative light runs only on visible surfaces. No input or scroll listeners affect it.
export function useGlassMotion(glassEnabled:boolean,enabled:boolean,intensity:number,page:string,view:string,cursor:number,reflectionIntensity:number){
 useEffect(()=>{
  const root=document.documentElement;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const active=glassEnabled&&enabled&&intensity>0&&root.dataset.glassLite!=='true';
  const syncReduced=()=>{root.dataset.glassMotion=active&&!reduced.matches&&document.visibilityState==='visible'?'on':'off'};
  syncReduced();
  root.style.setProperty('--glass-motion-time',`${Math.round(160+intensity*1.8)}ms`);
  root.style.setProperty('--glass-light-duration',`${Math.round(27000-intensity*120)}ms`);
  root.style.setProperty('--glass-light-opacity',String((.04+reflectionIntensity*.003).toFixed(3)));
  if(!active)return;
  reduced.addEventListener('change',syncReduced);document.addEventListener('visibilitychange',syncReduced);
  const visible=new IntersectionObserver(entries=>{for(const entry of entries)(entry.target as HTMLElement).dataset.glassVisible=entry.isIntersecting?'true':'false'},{rootMargin:'48px'});
  const observed=new Set<HTMLElement>();
  const shell=document.querySelector('.app-shell');
  const scan=()=>{shell?.querySelectorAll<HTMLElement>(surfaceSelector).forEach((surface)=>{if(observed.has(surface))return;surface.style.setProperty('--glass-delay',`-${(observed.size*3.7)%22}s`);observed.add(surface);visible.observe(surface)})};
  scan();
  const changes=new MutationObserver(scan);
  if(shell)changes.observe(shell,{childList:true,subtree:true});
  return()=>{reduced.removeEventListener('change',syncReduced);document.removeEventListener('visibilitychange',syncReduced);changes.disconnect();visible.disconnect();for(const surface of observed){delete surface.dataset.glassVisible;surface.style.removeProperty('--glass-delay')}};
 },[glassEnabled,enabled,intensity,reflectionIntensity,page,view,cursor]);

 useEffect(()=>{
  if(!glassEnabled||!enabled||document.documentElement.dataset.glassMotion!=='on')return;
  const nav=document.querySelector<HTMLElement>('.bottom-nav');
  if(!nav)return;
  let frame=0;
  const position=()=>{
   const selected=nav.querySelector<HTMLElement>('button.active');
   if(!selected)return;
   const left=selected.getBoundingClientRect().left-nav.getBoundingClientRect().left+selected.offsetWidth/2-10;
   nav.style.setProperty('--glass-nav-x',`${left}px`);
   nav.dataset.glassIndicator='ready';
  };
  frame=requestAnimationFrame(position);
  window.addEventListener('resize',position,{passive:true});
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',position)};
 },[glassEnabled,enabled,page]);

 useEffect(()=>{
  if(!glassEnabled||!enabled||document.documentElement.dataset.glassMotion!=='on'||document.visibilityState!=='visible')return;
  const grid=document.querySelector<HTMLElement>(page==='calendar'?(view==='month'?'.month-grid':'.calendar-panel .week-strip'):'.week-strip');
  if(!grid||!grid.animate)return;
  const animation=grid.animate([{opacity:.78,transform:'translate3d(0,5px,0)'},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:Math.round(150+intensity*1.1),easing:'cubic-bezier(.2,.8,.2,1)'});
  return()=>animation.cancel();
 },[glassEnabled,enabled,intensity,page,view,cursor]);
}
