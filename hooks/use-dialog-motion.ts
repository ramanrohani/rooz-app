import {useEffect,useRef,type RefObject} from 'react';

// Retain the native top layer, focus trap and existing body lock through exit.
export function useDialogMotion(ref:RefObject<HTMLDialogElement|null>,open:boolean){
 const unlock=useRef<(()=>void)|null>(null);
 useEffect(()=>{
  const dialog=ref.current;if(!dialog){unlock.current?.();return}
  let frame=0,entryFrame=0,timer:ReturnType<typeof setTimeout>|undefined;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(open){
   if(!dialog.open){dialog.dataset.motion='closed';dialog.showModal();dialog.scrollTop=0;}
   if(!unlock.current){const y=window.scrollY,style=document.body.style,previous={position:style.position,top:style.top,width:style.width};style.position='fixed';style.top=`-${y}px`;style.width='100%';unlock.current=()=>{Object.assign(style,previous);window.scrollTo(0,y);unlock.current=null}}
   void dialog.offsetHeight;
   frame=requestAnimationFrame(()=>{entryFrame=requestAnimationFrame(()=>{dialog.dataset.motion='open'})});
  }else if(dialog.open){
   const close=()=>{dialog.close();delete dialog.dataset.motion;unlock.current?.()};
   dialog.dataset.motion='closed';
   const end=(event:TransitionEvent)=>{if(event.target===dialog&&event.propertyName==='opacity')close()};
   if(reduced)close();else{dialog.addEventListener('transitionend',end);timer=setTimeout(close,340)}
   return()=>{if(timer)clearTimeout(timer);dialog.removeEventListener('transitionend',end)};
  }
  return()=>{cancelAnimationFrame(frame);cancelAnimationFrame(entryFrame);if(!dialog.isConnected)unlock.current?.()};
 },[open,ref]);
 useEffect(()=>()=>unlock.current?.(),[]);
}
