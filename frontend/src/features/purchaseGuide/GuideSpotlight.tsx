import React, {useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight, MousePointerClick, X} from 'lucide-react';
import type {GuideStep} from './steps';
import {useGuidedInteraction} from './useGuidedInteraction';

export const GuideSpotlight: React.FC<{target: HTMLElement | null; step: GuideStep; index: number; total: number;
  canNext: boolean; onPrevious: () => void; onNext: () => void; onDismiss: () => void; login?: () => void; register?: () => void}> =
  ({target, step, index, total, canNext, onNext, onDismiss, login, register}) => {
     const [geometry, setGeometry] = useState<{target: HTMLElement | null; rect: DOMRect | null} | null>(null);
     const rect = geometry?.target === target ? geometry.rect : null;
     const panel = useRef<HTMLElement>(null);
     const [panelHeight, setPanelHeight] = useState(200);
     const required = step.mode === 'action' && !login;
     const choiceHost = step.mode === 'choice' && !login ? target : null;
     useLayoutEffect(() => {
       const main = required ? target?.closest('main') : null;
       const previousPadding = main?.style.paddingBottom || '';
       const previousMarginTop = target?.style.scrollMarginTop || '';
       const previousMarginBottom = target?.style.scrollMarginBottom || '';
       if (required && target) {
         if (main) main.style.paddingBottom = `${parseFloat(getComputedStyle(main).paddingBottom) + panelHeight + 24}px`;
         target.style.scrollMarginTop = '80px';
         target.style.scrollMarginBottom = `${panelHeight + 24}px`;
       }
       const update = () => setGeometry({target, rect: target?.isConnected ? target.getBoundingClientRect() : null});
       if (required) target?.scrollIntoView?.({block: target.getBoundingClientRect().height > window.innerHeight - panelHeight - 104 ? 'end' : 'center', behavior: 'instant'});
       else if (choiceHost) target?.scrollIntoView?.({block: 'nearest', behavior: 'instant'});
       update();window.addEventListener('resize', update);window.addEventListener('scroll', update, true);
       window.visualViewport?.addEventListener('resize', update);
       window.visualViewport?.addEventListener('scroll', update);
       document.addEventListener('animationend', update, true);
       const observer = typeof ResizeObserver !== 'undefined' && target ? new ResizeObserver(update) : null;
       if (target) observer?.observe(target);
       return () => {
         window.removeEventListener('resize', update);window.removeEventListener('scroll', update, true);document.removeEventListener('animationend', update, true);observer?.disconnect();
         window.visualViewport?.removeEventListener('resize', update);
         window.visualViewport?.removeEventListener('scroll', update);
         if (main) main.style.paddingBottom = previousPadding;
         if (target) {target.style.scrollMarginTop = previousMarginTop;target.style.scrollMarginBottom = previousMarginBottom;}
       };
     }, [target, required, choiceHost, panelHeight]);
     useLayoutEffect(() => {
       const update = () => {if (panel.current) setPanelHeight(panel.current.getBoundingClientRect().height);};
       update();
       const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
       if (panel.current) observer?.observe(panel.current);
       return () => observer?.disconnect();
     }, [choiceHost]);
     const visible = !!rect && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
     useGuidedInteraction(target, required, panel, onDismiss);
     let position: React.CSSProperties | undefined;
     if (required && rect && visible) {
       if (window.innerWidth >= 1024 && window.innerWidth - rect.right >= 360) {
         position = {left: 'auto', right: 24, bottom: 'auto', top: Math.max(12, Math.min(rect.top, window.innerHeight - panelHeight - 12))};
       } else if (rect.top >= panelHeight + 24) {
         position = {bottom: 'auto', top: rect.top - panelHeight - 12};
       } else position = {bottom: 'calc(0.75rem + env(safe-area-inset-bottom))'};
     }
     return createPortal(<>
       {required && visible && rect && <div data-testid="purchase-guide-mask" aria-hidden="true" className="pointer-events-none fixed z-[60] overflow-hidden"
         style={{top: window.visualViewport?.offsetTop || 0, left: window.visualViewport?.offsetLeft || 0, width: window.innerWidth, height: window.innerHeight}}>
         <div data-testid="purchase-guide-spotlight" data-guide-target={step.anchor} className="absolute rounded-2xl border-2 border-amber-300 ring-4 ring-amber-400/50"
           style={{top: Math.max(0, rect.top - 6), left: Math.max(0, rect.left - 6),
             width: Math.max(0, Math.min(window.innerWidth, rect.right + 6) - Math.max(0, rect.left - 6)),
             height: Math.max(0, Math.min(window.innerHeight, rect.bottom + 6) - Math.max(0, rect.top - 6)),
             boxShadow: '0 0 0 9999px rgb(15 23 42 / 65%), 0 0 28px 7px rgb(251 191 36 / 70%)'}} />
       </div>}
       <aside ref={panel} tabIndex={-1} aria-label="Bước hướng dẫn mua" style={position} className={`${choiceHost ? 'relative w-full' : 'fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-3 right-3 z-[70] shadow-xl sm:left-auto sm:right-6 sm:w-80 md:bottom-6'} flex ${required ? 'max-h-[32dvh] p-3 sm:max-h-[45dvh] sm:p-4' : 'max-h-[45dvh] p-4'} flex-col overflow-hidden rounded-3xl border border-amber-300/70 bg-white outline-none dark:border-amber-800 dark:bg-zinc-900`}>
         <div className="flex shrink-0 items-center justify-between gap-3"><span className="text-[11px] font-extrabold uppercase tracking-widest text-amber-700 dark:text-amber-400">Tinh linh · Bước {index + 1}/{total}</span><button type="button" onClick={onDismiss} aria-label="Thu gọn hướng dẫn" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800"><X className="h-4 w-4"/></button></div>
         <div className="min-h-0 overflow-y-auto overscroll-contain">
         <h2 className="mt-1 text-base font-extrabold text-zinc-900 dark:text-white">{step.title}</h2>
         <p aria-live="polite" className="mt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{step.body}</p>
         {required && visible && <p className="mt-3 hidden items-center gap-2 rounded-xl bg-amber-50 p-2 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200 sm:flex"><MousePointerClick className="h-4 w-4 shrink-0"/>Nhấn vào vùng sáng để tiếp tục</p>}
         {required && !visible && <button type="button" onClick={() => target?.scrollIntoView?.({block: 'center', behavior: 'instant'})} className="mt-2 min-h-11 text-xs font-bold text-amber-700 dark:text-amber-300">{target ? 'Đưa thao tác vào màn hình' : 'Đang chờ phần thao tác sẵn sàng'}</button>}
         {login ? <button type="button" onClick={login} className="mt-3 min-h-11 rounded-xl bg-amber-500 px-4 text-xs font-extrabold text-zinc-950">Đăng nhập để mua gói</button> : !required && step.mode !== 'choice' && canNext && <button type="button" onClick={onNext} className="mt-3 inline-flex min-h-11 items-center gap-1 rounded-xl bg-amber-500 px-4 text-xs font-extrabold text-zinc-950">{index === total - 1 ? 'Hoàn tất hướng dẫn' : 'Tiếp'}<ArrowRight className="h-3.5 w-3.5"/></button>}
         {register && <button type="button" onClick={register} aria-label="Đăng ký tài khoản" className="mt-2 min-h-11 w-full rounded-xl border border-amber-300 px-3 text-xs font-bold text-amber-800 dark:border-amber-700 dark:text-amber-200">Chưa có tài khoản? Đăng ký</button>}
         <button type="button" onClick={onDismiss} className={`mt-1 min-h-11 w-full text-xs text-zinc-500 ${required ? 'hidden sm:block' : ''}`}>Bỏ qua hướng dẫn</button>
         </div>
       </aside>
     </>, choiceHost || document.body);
   };
