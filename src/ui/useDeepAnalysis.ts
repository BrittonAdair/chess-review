import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PASS2_DEPTH, runPass2, selectDeepTargets, selectFullTargets, type DeepSearch } from '../analysis/pass2';
import type { GameReview } from '../analysis/review';
import type { PositionEval } from '../analysis/score';
import { getEngine, isAbortError } from '../engine/stockfish';
import type { ParsedGame } from '../game/types';
import { loadDeep, saveDeep } from '../storage/analysisCache';

export type DeepStatus = 'waiting' | 'running' | 'done' | 'cancelled' | 'paused' | 'error';

export interface DeepState {
  status: DeepStatus;
  /** Deep results keyed by the index of the position before the move. */
  results: Record<number, PositionEval>;
  done: number;
  total: number;
  error?: string;
}

/**
 * Pass 2: once pass 1 and the review are complete, looks again, deeper, at both sides of every
 * costly move, so the coach can check itself before it explains anything. Results are saved after every position, so it resumes where it left off.
 */
export function useDeepAnalysis(game: ParsedGame, review: GameReview | undefined, pass1Done: boolean, paused = false) {
  const [state, setState] = useState<DeepState>({ status: 'waiting', results: {}, done: 0, total: 0 });
  const controller = useRef<AbortController | null>(null);
  const resultsRef = useRef<Record<number, PositionEval>>({});
  const pausedRef = useRef(paused);
  const statusRef = useRef(state.status);
  statusRef.current = state.status;
  const search: DeepSearch = useMemo(() => ({ depth: PASS2_DEPTH }), []);

  const ready = pass1Done && review?.complete === true;
  const targetsKey = ready ? selectDeepTargets(review, game.meta.myColor).join(',') : null;
  const targets = useMemo(() => (targetsKey ? targetsKey.split(',').map(Number) : []), [targetsKey]);

  const start = useCallback(async () => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setState((s) => ({ ...s, status: 'running', error: undefined, total: targets.length }));
    try {
      const results = await runPass2(game, getEngine(), targets, {
        search,
        full: review ? selectFullTargets(review, game.meta.myColor) : [],
        existing: resultsRef.current,
        signal: ac.signal,
        onProgress: (i, result, done) => {
          if (ac.signal.aborted) return;
          resultsRef.current = { ...resultsRef.current, [i]: result };
          setState((s) => ({ ...s, results: resultsRef.current, done }));
          void saveDeep(game.meta.id, resultsRef.current);
        },
      });
      if (ac.signal.aborted) return;
      resultsRef.current = results;
      setState((s) => ({ ...s, status: 'done', results, done: targets.length }));
    } catch (e) {
      if (isAbortError(e)) {
        if (controller.current === ac) setState((s) => ({ ...s, status: pausedRef.current ? 'paused' : 'cancelled' }));
        return;
      }
      setState((s) => ({ ...s, status: 'error', error: (e as Error).message }));
    }
    // `targets` already changes whenever the review does.
  }, [game, targets, search]);

  const cancel = useCallback(() => controller.current?.abort(), []);

  useEffect(() => {
    if (targetsKey === null) return;
    let alive = true;
    void loadDeep(game.meta.id).then((cached) => {
      if (!alive) return;
      resultsRef.current = cached;
      const done = targets.filter((i) => cached[i]).length;
      const complete = done === targets.length;
      setState({
        status: complete ? 'done' : pausedRef.current ? 'paused' : 'waiting',
        results: cached,
        done,
        total: targets.length,
      });
      if (!complete && !pausedRef.current) void start();
    });
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, [game, targetsKey, targets, start]);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      if (statusRef.current === 'running') controller.current?.abort();
    } else if (statusRef.current === 'paused') {
      void start();
    }
  }, [paused, start]);

  return { ...state, targets, start, cancel };
}
