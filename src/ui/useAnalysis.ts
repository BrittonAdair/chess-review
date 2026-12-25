import { useCallback, useEffect, useRef, useState } from 'react';
import { PASS1_DEPTH, runPass1 } from '../analysis/pass1';
import type { PositionEval } from '../analysis/score';
import { getEngine, isAbortError } from '../engine/stockfish';
import type { ParsedGame } from '../game/types';
import { clearDeep, loadAnalysis, saveAnalysis } from '../storage/analysisCache';

export type AnalysisStatus = 'checking-cache' | 'running' | 'done' | 'cancelled' | 'paused' | 'error';

export interface AnalysisState {
  status: AnalysisStatus;
  /** One entry per position (index 0 = start). Undefined until analyzed. */
  evals: (PositionEval | undefined)[];
  done: number;
  total: number;
  depth: number;
  fromCache: boolean;
  error?: string;
}

/**
 * Loads a game's pass-1 analysis from cache, or runs it (automatically) in the engine worker.
 * While `paused` (explore mode), a running analysis stops and picks up again afterwards.
 */
export function useAnalysis(game: ParsedGame, paused = false) {
  const depth = PASS1_DEPTH;
  const total = game.plies.length + 1;
  const [state, setState] = useState<AnalysisState>(() => ({
    status: 'checking-cache',
    evals: new Array(total).fill(undefined),
    done: 0,
    total,
    depth,
    fromCache: false,
  }));
  const controller = useRef<AbortController | null>(null);
  const evalsRef = useRef(state.evals);
  const pausedRef = useRef(paused);
  const statusRef = useRef(state.status);
  statusRef.current = state.status;

  const start = useCallback(async () => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setState((s) => ({ ...s, status: 'running', error: undefined }));
    try {
      const positions = await runPass1(game, getEngine(), {
        depth,
        existing: evalsRef.current,
        signal: ac.signal,
        onProgress: (i, result, done) => {
          if (ac.signal.aborted) return;
          const next = evalsRef.current.slice();
          next[i] = result;
          evalsRef.current = next;
          setState((s) => ({ ...s, evals: next, done }));
        },
      });
      if (ac.signal.aborted) return;
      await saveAnalysis(game.meta, depth, positions);
      setState((s) => ({ ...s, status: 'done' }));
    } catch (e) {
      if (isAbortError(e)) {
        if (controller.current === ac) setState((s) => ({ ...s, status: pausedRef.current ? 'paused' : 'cancelled' }));
        return;
      }
      setState((s) => ({ ...s, status: 'error', error: (e as Error).message }));
    }
  }, [game, depth]);

  /** Throws out this game's results and analyzes it again. The saved copy stays until the new one is done. */
  const redo = useCallback(async () => {
    await clearDeep(game.meta.id);
    const evals = new Array<PositionEval | undefined>(total).fill(undefined);
    evalsRef.current = evals;
    setState((s) => ({ ...s, evals, done: 0, depth, fromCache: false }));
    await start();
  }, [game, total, depth, start]);

  const cancel = useCallback(() => {
    controller.current?.abort();
  }, []);

  useEffect(() => {
    let alive = true;
    void loadAnalysis(game.meta.id, depth).then((cached) => {
      if (!alive) return;
      if (cached && cached.positions.length === total) {
        evalsRef.current = cached.positions;
        setState((s) => ({
          ...s,
          status: 'done',
          evals: cached.positions,
          done: total,
          depth: cached.pass1Depth,
          fromCache: true,
        }));
      } else if (pausedRef.current) {
        setState((s) => ({ ...s, status: 'paused' }));
      } else {
        void start();
      }
    });
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, [game, depth, total, start]);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      if (statusRef.current === 'running') controller.current?.abort();
    } else if (statusRef.current === 'paused') {
      void start();
    }
  }, [paused, start]);

  return { ...state, start, redo, cancel };
}
