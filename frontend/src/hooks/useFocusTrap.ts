import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

function availableForFocus(element: HTMLElement, container: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || node.hasAttribute('inert') || node.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if (node.tagName === 'DETAILS' && !(node as HTMLDetailsElement).open) {
      const summary = Array.from(node.children).find(child => child.tagName === 'SUMMARY');
      if (!summary?.contains(element)) return false;
    }
    if (node === container) break;
  }
  return true;
}

/** Traps keyboard and programmatic focus inside the active (top-most) dialog. */
export function useFocusTrap<T extends HTMLElement>(active: boolean, open = active): RefObject<T | null> {
  const containerRef = useRef<T>(null);
  const generation = useRef(0);

  // Suspending a parent trap for a child dialog must not restore the parent's opener.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const ticket = ++generation.current;
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      // Let nested trap listeners clean up before restoring the original trigger.
      queueMicrotask(() => {
        if (generation.current === ticket && opener && document.contains(opener)) opener.focus();
      });
    };
  }, [open]);

  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container || typeof document === 'undefined') return;

    const getFocusable = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) =>
          !element.hasAttribute('disabled') &&
          (element.tabIndex !== -1 || element.tagName === 'SUMMARY' && !element.hasAttribute('tabindex')) &&
          availableForFocus(element, container)
      );

    const initialTarget =
      container.querySelector<HTMLElement>('[data-autofocus="true"]') ||
      getFocusable()[0] ||
      container;
    if (!container.contains(document.activeElement)) initialTarget.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (!first || !last) {
        event.preventDefault();
        container.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!container.contains(event.target as Node)) (getFocusable()[0] || container).focus();
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [active]);

  return containerRef;
}
