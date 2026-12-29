'use client';
import {useSheetViewport} from '../hooks/use-sheet-viewport';
import { useEffect, useRef, type ReactNode } from 'react';

type ModalDialogProps = {
 role?: 'dialog' | 'alertdialog';
 label: string;
 className?: string;
 onClose: () => void;
 children: ReactNode;
};

// A custom sheet can be nested in a long page. Shield only sibling branches,
// never an ancestor of the panel; preserve pre-existing inert state and stacks.
const shields=new WeakMap<HTMLElement,{uses:number;prior:boolean}>();
function shieldBackground(root:HTMLElement){
 const touched:HTMLElement[]=[];
 for(let branch:HTMLElement|null=root;branch?.parentElement&&branch!==document.body;branch=branch.parentElement){
  for(const el of branch.parentElement.children){
   if(el===branch||!(el instanceof HTMLElement)||el.matches('script,style,link,meta,template'))continue;
   const shield=shields.get(el)??{uses:0,prior:el.inert};
   shield.uses++;shields.set(el,shield);el.inert=true;touched.push(el);
  }
 }
 return ()=>{for(const el of touched){const shield=shields.get(el);if(shield&&--shield.uses===0){el.inert=shield.prior;shields.delete(el)}}};
}
function focusStops(panel:HTMLElement){
 return Array.from(panel.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex],[contenteditable="true"]')).filter(el=>
  el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[hidden],[inert]')&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden');
}

export default function ModalDialog({
 role = 'dialog',
 label,
 className,
 onClose,
 children,
}: Readonly<ModalDialogProps>) {
 const backdrop=useRef<HTMLDivElement>(null);
 useSheetViewport(backdrop);
 const panelRef = useRef<HTMLDivElement>(null);
 const closeRef = useRef(onClose);

 useEffect(() => {
  closeRef.current = onClose;
 }, [onClose]);

 useEffect(() => {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const panel = panelRef.current;
  const root=backdrop.current;
  if(!panel||!root)return;
  const release=shieldBackground(root);
  const ownsFocus=()=>!root.closest('[inert]')&&!Array.from(document.querySelectorAll('dialog[open]')).some(native=>!native.contains(panel));
  const focusPanel=()=>panel.focus({preventScroll:true});
  if(!panel.contains(document.activeElement))focusPanel();
  const onFocusIn=(e:FocusEvent)=>{if(ownsFocus()&&e.target instanceof Node&&!panel.contains(e.target))focusPanel()};
  const onKeyDown = (event: KeyboardEvent) => {
   if(event.defaultPrevented||event.isComposing||!ownsFocus())return;
   if(event.key==='Escape'){
    event.preventDefault();event.stopPropagation();closeRef.current();return;
   }
   if(event.key!=='Tab')return;
   const stops=focusStops(panel),first=stops[0],last=stops[stops.length-1],active=document.activeElement;
   if(!first){event.preventDefault();focusPanel();return}
   if(!panel.contains(active)||active===panel||(event.shiftKey?active===first:active===last)){
    event.preventDefault();(event.shiftKey?last:first).focus({preventScroll:true});
   }
  };
  document.addEventListener('focusin',onFocusIn);
  document.addEventListener('keydown',onKeyDown);
  return ()=>{
   document.removeEventListener('focusin',onFocusIn);
   document.removeEventListener('keydown',onKeyDown);
   release();
   if(previous?.isConnected&&!previous.closest('[inert]'))previous.focus({preventScroll:true});
  };
 }, []);

 return (
  <div ref={backdrop} className="goal-dialog-backdrop">
   <button
    type="button"
    className="goal-dialog-scrim"
    tabIndex={-1}
    aria-label="بستن پنجره"
    onClick={() => closeRef.current()}
   />
   <div
    ref={panelRef}
    tabIndex={-1}
    className={className ? `goal-dialog ${className}` : 'goal-dialog'}
    role={role}
    aria-modal="true"
    aria-label={label}
   >
    {children}
   </div>
  </div>
 );
}
