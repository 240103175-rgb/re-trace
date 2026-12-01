import { useEffect, useRef } from 'react';

/** True when the user is typing: shortcuts must not fire then. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/**
 * Global keyboard shortcut. `combo` examples: "/", "n", "?", "mod+k", "g c" (sequence), "Escape".
 * "mod" is Ctrl on Windows/Linux and ⌘ on macOS. Plain-key shortcuts are ignored while typing.
 */
export function useHotkey(combo: string, handler: (e: KeyboardEvent) => void, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (!enabled) return;
    const steps = combo.split(' ');
    let index = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const matches = (e: KeyboardEvent, step: string) => {
      const parts = step.toLowerCase().split('+');
      const key = parts.pop()!;
      const mod = parts.includes('mod');
      if (mod !== (e.ctrlKey || e.metaKey)) return false;
      if (!mod && (e.altKey || e.ctrlKey || e.metaKey)) return false;
      return e.key.toLowerCase() === key || (key === 'escape' && e.key === 'Escape');
    };

    const onKey = (e: KeyboardEvent) => {
      const step = steps[index]!;
      const hasMod = step.includes('mod+');
      if (!hasMod && step.toLowerCase() !== 'escape' && isTyping(e.target)) return;
      if (matches(e, step)) {
        if (index === steps.length - 1) {
          index = 0;
          clearTimeout(timer);
          e.preventDefault();
          ref.current(e);
        } else {
          index += 1;
          clearTimeout(timer);
          timer = setTimeout(() => (index = 0), 1200);
        }
      } else if (!['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) {
        index = 0;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, [combo, enabled]);
}

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = () => (isMac() ? '⌘' : 'Ctrl');
