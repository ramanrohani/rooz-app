import {useEffect} from 'react';

const surfaceSelector='.settings-card,.feature-card,.calendar-panel,.event-card,.day-timeline,.together-card,.period-navigation,.partner-top,.free-panel,.milestone-card,.task-card,.install-card,.quick-entry,.cycle-onboarding,.partner-cycle-card,dialog,.bottom-nav';

// One passive, delegated listener per event; no work is done for other themes.
export function useGlassMotion(theme:string,enabled:boolean,intensity:number,page:string,view:string,cursor:number){
 useEffect(()=>{
  const root=document.documentElement;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const coarse=matchMedia('(pointer: coarse)');
  const active=theme==='liquid-glass'&&enabled&&intensity>0&&root.dataset.glassLite!=='true';
  const syncReduced=()=>{root.dataset.glassMotion=active&&!reduced.matches?'on':'off';if(reduced.matches)document.querySelectorAll('.glass-touch-ripple').forEach(ripple=>ripple.remove())};
  syncReduced();
  root.style.setProperty('--glass-motion-scale',String(Math.max(0,Math.min(100,intensity))/100));
  root.style.setProperty('--glass-motion-time',`${Math.round(160+intensity*1.8)}ms`);
  root.style.setProperty('--glass-ripple-scale',String(5+intensity*.09));
  if(!active)return;
  reduced.addEventListener('change',syncReduced);
  let pointerFrame=0,scrollFrame=0;
  let pointer:{surface:HTMLElement;x:number;y:number}|null=null;
  const light=(surface:HTMLElement,x:number,y:number)=>{
   const bounds=surface.getBoundingClientRect();
   surface.style.setProperty('--glass-x',`${Math.round((x-bounds.left)/bounds.width*100)}%`);
   surface.style.setProperty('--glass-y',`${Math.round((y-bounds.top)/bounds.height*100)}%`);
  };
  const move=(event:PointerEvent)=>{
   if(coarse.matches||event.pointerType==='touch'||reduced.matches||document.visibilityState!=='visible')return;
   const surface=(event.target as Element).closest<HTMLElement>(surfaceSelector);
   if(!surface)return;
   pointer={surface,x:event.clientX,y:event.clientY};
   if(!pointerFrame)pointerFrame=requestAnimationFrame(()=>{pointerFrame=0;if(pointer)light(pointer.surface,pointer.x,pointer.y)});
  };
  const press=(event:PointerEvent)=>{
   if(reduced.matches)return;
   const target=event.target as Element;
   const surface=target.closest<HTMLElement>(surfaceSelector);
   if(surface)light(surface,event.clientX,event.clientY);
   const button=target.closest<HTMLButtonElement>('button:not(:disabled)');
   if(!button)return;
   const bounds=button.getBoundingClientRect();
   const ripple=document.createElement('span');
   ripple.className='glass-touch-ripple';ripple.setAttribute('aria-hidden','true');
   ripple.style.left=`${event.clientX-bounds.left}px`;ripple.style.top=`${event.clientY-bounds.top}px`;
   button.appendChild(ripple);
   ripple.addEventListener('animationend',()=>ripple.remove(),{once:true});
   // Animation-end may be skipped when a tab is hidden or the theme changes.
   setTimeout(()=>ripple.remove(),800);
  };
  const scroll=()=>{
   if(scrollFrame||reduced.matches||document.visibilityState!=='visible')return;
   scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;root.style.setProperty('--glass-scroll',`${Math.round(Math.sin(window.scrollY/240)*10)}px`)});
  };
  document.addEventListener('pointermove',move,{passive:true});
  document.addEventListener('pointerdown',press,{passive:true});
  window.addEventListener('scroll',scroll,{passive:true});
  return()=>{reduced.removeEventListener('change',syncReduced);document.removeEventListener('pointermove',move);document.removeEventListener('pointerdown',press);window.removeEventListener('scroll',scroll);cancelAnimationFrame(pointerFrame);cancelAnimationFrame(scrollFrame);document.querySelectorAll('.glass-touch-ripple').forEach(ripple=>ripple.remove());pointer=null};
 },[theme,enabled,intensity]);

 useEffect(()=>{
  if(theme!=='liquid-glass'||!enabled||document.documentElement.dataset.glassMotion!=='on')return;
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
 },[theme,enabled,page]);

 useEffect(()=>{
  if(theme!=='liquid-glass'||!enabled||document.documentElement.dataset.glassMotion!=='on'||document.visibilityState!=='visible')return;
  const grid=document.querySelector<HTMLElement>(page==='calendar'?(view==='month'?'.month-grid':'.calendar-panel .week-strip'):'.week-strip');
  if(!grid||!grid.animate)return;
  const animation=grid.animate([{opacity:.78,transform:'translate3d(0,5px,0)'},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:Math.round(150+intensity*1.1),easing:'cubic-bezier(.2,.8,.2,1)'});
  return()=>animation.cancel();
 },[theme,enabled,intensity,page,view,cursor]);
}
