import {useEffect, type RefObject} from 'react';

const controls = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

export function useGuidedInteraction(target: HTMLElement | null, active: boolean,
  panel: RefObject<HTMLElement | null>, onDismiss: () => void) {
  useEffect(() => {
    if (!active || !target?.isConnected) return;
    // A newly opened modal takes ownership of focus before the guide is hidden.
    const modalOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');
    const allowed = (node: EventTarget | null) => node instanceof Node && (target.contains(node) || panel.current?.contains(node)
      || node instanceof Element && !!node.closest('[data-guide-back]'));
    const focusable = () => [...new Set([
      ...(target.matches(controls) ? [target] : []),
      ...target.querySelectorAll<HTMLElement>(controls),
      ...Array.from(document.querySelectorAll<HTMLElement>('[data-guide-back]')).flatMap(element => [
        ...(element.matches(controls) ? [element] : []), ...element.querySelectorAll<HTMLElement>(controls),
      ]),
      ...(panel.current?.querySelectorAll<HTMLElement>(controls) || []),
    ])].filter(element => !element.matches(':disabled') && element.getBoundingClientRect().width > 0);
    const focusTarget = () => (focusable()[0] || panel.current)?.focus({preventScroll: true});
    const blockOutside = (event: Event) => {
      if (modalOpen() || allowed(event.target)) return;
      event.preventDefault();event.stopImmediatePropagation();
      focusTarget();
    };
    const keepFocus = (event: FocusEvent) => {if (!modalOpen() && !allowed(event.target)) focusTarget();};
    const keyboard = (event: KeyboardEvent) => {
      if (modalOpen()) return;
      if (event.key === 'Escape') {event.preventDefault();onDismiss();return;}
      if (event.key !== 'Tab') return;
      const elements = focusable();
      const current = elements.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? current <= 0 ? elements.length - 1 : current - 1 : (current + 1) % elements.length;
      event.preventDefault();elements[next]?.focus();
    };
    document.addEventListener('pointerdown', blockOutside, true);
    document.addEventListener('click', blockOutside, true);
    document.addEventListener('focusin', keepFocus);
    document.addEventListener('keydown', keyboard, true);
    if (!modalOpen() && !allowed(document.activeElement)) focusTarget();
    return () => {
      document.removeEventListener('pointerdown', blockOutside, true);
      document.removeEventListener('click', blockOutside, true);
      document.removeEventListener('focusin', keepFocus);
      document.removeEventListener('keydown', keyboard, true);
    };
  }, [target, active, panel, onDismiss]);
}
