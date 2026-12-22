import { useEffect, useRef } from 'react';

interface Handlers {
  prev: () => void;
  next: () => void;
  first: () => void;
  last: () => void;
  /** Space: play the engine's best move. */
  bestMove?: () => void;
  /** Esc: leave explore mode. */
  escape?: () => void;
}

/**
 * Keyboard controls for the review board: arrows, Home/End, Space, Esc.
 */
export function useBoardNavigation(handlers: Handlers) {
  const h = useRef(handlers);
  h.current = handlers;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Leave keys alone while a dialog (e.g. Settings) is open.
      if (document.querySelector('[aria-modal="true"]')) return;
      const map: Record<string, (() => void) | undefined> = {
        ArrowLeft: h.current.prev,
        ArrowRight: h.current.next,
        Home: h.current.first,
        End: h.current.last,
        ' ': h.current.bestMove,
        Escape: h.current.escape,
      };
      const action = map[e.key];
      if (!action) return;
      e.preventDefault(); // also stops Space from scrolling or pressing a focused button
      action();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
