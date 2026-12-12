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
  if (panel && !panel.contains(document.activeElement)) {
   panel.focus();
  }
  const onKeyDown = (event: KeyboardEvent) => {
   if (event.key === 'Escape') {
    event.stopPropagation();
    closeRef.current();
   }
  };
  document.addEventListener('keydown', onKeyDown);
  return () => {
   document.removeEventListener('keydown', onKeyDown);
   if (previous?.isConnected) previous.focus();
  };
 }, []);

 return (
  <div ref={backdrop} className="goal-dialog-backdrop">
   <button
    type="button"
    className="goal-dialog-scrim"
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
