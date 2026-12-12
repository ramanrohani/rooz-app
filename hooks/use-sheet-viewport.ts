import {useEffect, type RefObject} from 'react';

// On iOS the keyboard can shrink the visible viewport without resizing the layout.
export function useSheetViewport(ref:RefObject<HTMLElement|null>,active=true){
 useEffect(()=>{
  const sheet=ref.current;
  const viewport=window.visualViewport;
  if(!active||!sheet||!viewport)return;
  function reset(){
   sheet?.style.removeProperty('--sheet-height');
   sheet?.style.removeProperty('--sheet-inset');
  }
  const update=()=>{
   if(viewport.scale!==1||window.innerHeight-viewport.height<80){
    reset();
    return;
   }
   sheet.style.setProperty('--sheet-height',viewport.height+'px');
   sheet.style.setProperty('--sheet-inset',Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop)+'px');
  };
  update();
  viewport.addEventListener('resize',update);
  viewport.addEventListener('scroll',update);
  return ()=>{
   viewport.removeEventListener('resize',update);
   viewport.removeEventListener('scroll',update);
   reset();
  };
 },[ref,active]);
}
