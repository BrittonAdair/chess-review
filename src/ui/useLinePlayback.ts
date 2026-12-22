import { useCallback, useEffect, useRef, useState } from 'react';
import type { Line } from '../analysis/line';

const STEP_MS = 1000;
const HOLD_AT_END_MS = 1500;

export interface Playback {
  line: Line;
  /** 0 = start position, k = after k line moves. */
  step: number;
}

/** Animates a line forward one move at a time, then returns to the real game. */
export function useLinePlayback() {
  const [playback, setPlayback] = useState<Playback | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    setPlayback(null);
  }, []);

  const play = useCallback((line: Line) => {
    window.clearTimeout(timer.current);
    if (line.moves.length === 0) return;
    setPlayback({ line, step: 0 });
  }, []);

  useEffect(() => {
    if (!playback) return;
    const atEnd = playback.step >= playback.line.moves.length;
    timer.current = window.setTimeout(
      () => setPlayback(atEnd ? null : { ...playback, step: playback.step + 1 }),
      atEnd ? HOLD_AT_END_MS : STEP_MS,
    );
    return () => window.clearTimeout(timer.current);
  }, [playback]);

  return { playback, play, stop };
}
