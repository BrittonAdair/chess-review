import { useEffect, useState } from 'react';
import type { SearchResult } from '../engine/stockfish';
import { cachedResult, withSearchCache } from '../engine/searchCache';
import { getLiveEngine, isAbortError } from '../engine/stockfish';

export const LIVE_DEPTH = 18;

export interface LiveEval {
  fen: string;
  result?: SearchResult;
  done: boolean;
  error?: string;
}

/**
 * Analyzes whatever position is shown (explore mode, playback) on the live engine,
 * updating as each depth completes. A new position cancels the previous search.
 */
export function useLiveEval(fen: string | null): LiveEval | null {
  const [state, setState] = useState<LiveEval | null>(null);

  useEffect(() => {
    if (!fen) {
      setState(null);
      return;
    }
    // Just checked (e.g. a chat mini board that was opened): show that exact result.
    const known = cachedResult(fen, LIVE_DEPTH);
    if (known) {
      setState({ fen, result: known, done: true });
      return;
    }
    const ac = new AbortController();
    setState({ fen, done: false });
    withSearchCache(getLiveEngine())
      .search(fen, { depth: LIVE_DEPTH, multiPV: 1, onProgress: (result) => !ac.signal.aborted && setState({ fen, result, done: false }) }, ac.signal)
      .then(
        (result) => !ac.signal.aborted && setState({ fen, result, done: true }),
        (e: unknown) => {
          if (!isAbortError(e) && !ac.signal.aborted) setState({ fen, done: true, error: (e as Error).message });
        },
      );
    return () => ac.abort();
  }, [fen]);

  // Never show a result that belongs to a different position.
  return state && state.fen === fen ? state : null;
}
