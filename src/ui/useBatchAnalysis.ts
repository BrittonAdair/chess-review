import { useCallback, useEffect, useRef, useState } from 'react';
import { PASS1_DEPTH, runPass1 } from '../analysis/pass1';
import { PASS2_DEPTH, runPass2, selectDeepTargets, selectFullTargets } from '../analysis/pass2';
import { loadOpeningBook } from '../analysis/openings';
import { reviewGame } from '../analysis/review';
import { getEngine, isAbortError } from '../engine/stockfish';
import { parseGame } from '../game/parse';
import type { GameMeta } from '../game/types';
import { loadAnalysis, loadDeep, saveAnalysis, saveDeep } from '../storage/analysisCache';

export interface BatchState {
  status: 'idle' | 'running' | 'done' | 'cancelled';
  /** 1-based game being analyzed, and how many games are in the batch. */
  game: number;
  total: number;
  /** Positions done in the current game. */
  move: number;
  moves: number;
  /** Whether the current game is being looked at the second time, deeper. */
  checking: boolean;
  /** Games newly finished in this batch (done ones are skipped). */
  analyzed: number;
}

/**
 * Analyzes several games one after another at the review's depths, so the results are reused
 * everywhere: every position first, then a deeper check around your costly moves, which the coach
 * needs before it counts them. What's already done is skipped. Stops when cancelled or when leaving.
 */
export function useBatchAnalysis(onGameDone: () => void) {
  const [state, setState] = useState<BatchState>({ status: 'idle', game: 0, total: 0, move: 0, moves: 0, checking: false, analyzed: 0 });
  const controller = useRef<AbortController | null>(null);
  const done = useRef(onGameDone);
  done.current = onGameDone;

  const start = useCallback(async (metas: GameMeta[]) => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    let analyzed = 0;
    setState({ status: 'running', game: 0, total: metas.length, move: 0, moves: 0, checking: false, analyzed: 0 });
    try {
      const book = await loadOpeningBook().catch(() => ({ has: () => false, name: () => undefined }));
      for (const [i, meta] of metas.entries()) {
        if (ac.signal.aborted) break;
        setState((s) => ({ ...s, game: i + 1, move: 0, moves: 0, checking: false }));
        let game;
        try {
          game = parseGame(meta);
        } catch {
          continue;
        }
        const saved = await loadAnalysis(meta.id, PASS1_DEPTH);
        if (!saved) setState((s) => ({ ...s, moves: game.plies.length + 1 }));
        const positions = saved?.positions ?? await runPass1(game, getEngine(), {
          depth: PASS1_DEPTH,
          signal: ac.signal,
          onProgress: (_i, _r, d) => setState((s) => ({ ...s, move: d })),
        });
        if (!saved) await saveAnalysis(meta, PASS1_DEPTH, positions);

        const review = reviewGame(game, positions, book);
        const targets = selectDeepTargets(review, meta.myColor, true);
        const existing = await loadDeep(meta.id);
        const left = targets.filter((t) => !existing[t]).length;
        if (saved && !left) continue;
        if (left) {
          setState((s) => ({ ...s, move: 0, moves: targets.length, checking: true }));
          const results = { ...existing };
          await runPass2(game, getEngine(), targets, {
            search: { depth: PASS2_DEPTH },
            full: selectFullTargets(review, meta.myColor),
            existing,
            signal: ac.signal,
            onProgress: (t, r, d) => {
              results[t] = r;
              void saveDeep(meta.id, results);
              setState((s) => ({ ...s, move: d }));
            },
          });
          await saveDeep(meta.id, results);
        }
        analyzed++;
        setState((s) => ({ ...s, analyzed }));
        done.current();
      }
      if (!ac.signal.aborted) setState((s) => ({ ...s, status: 'done' }));
    } catch (e) {
      if (isAbortError(e)) setState((s) => ({ ...s, status: 'cancelled' }));
      else throw e;
    }
  }, []);

  const cancel = useCallback(() => controller.current?.abort(), []);
  useEffect(() => () => controller.current?.abort(), []);

  return { ...state, start, cancel };
}
