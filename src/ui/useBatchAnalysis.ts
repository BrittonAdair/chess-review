import { useCallback, useEffect, useRef, useState } from 'react';
import { PASS1_DEPTH, runPass1 } from '../analysis/pass1';
import { getEngine, isAbortError } from '../engine/stockfish';
import { parseGame } from '../game/parse';
import type { GameMeta } from '../game/types';
import { loadAnalysis, saveAnalysis } from '../storage/analysisCache';

export interface BatchState {
  status: 'idle' | 'running' | 'done' | 'cancelled';
  /** 1-based game being analyzed, and how many games are in the batch. */
  game: number;
  total: number;
  /** Positions done in the current game. */
  move: number;
  moves: number;
  /** Games newly analyzed in this batch (cached ones are skipped). */
  analyzed: number;
}

/**
 * Analyzes several games one after another (pass 1, same depth as the review, so the results are
 * reused everywhere). Games already analyzed are skipped. Stops when cancelled or when leaving.
 */
export function useBatchAnalysis(onGameDone: () => void) {
  const [state, setState] = useState<BatchState>({ status: 'idle', game: 0, total: 0, move: 0, moves: 0, analyzed: 0 });
  const controller = useRef<AbortController | null>(null);
  const done = useRef(onGameDone);
  done.current = onGameDone;

  const start = useCallback(async (metas: GameMeta[]) => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    let analyzed = 0;
    setState({ status: 'running', game: 0, total: metas.length, move: 0, moves: 0, analyzed: 0 });
    try {
      for (const [i, meta] of metas.entries()) {
        if (ac.signal.aborted) break;
        setState((s) => ({ ...s, game: i + 1, move: 0, moves: 0 }));
        if (await loadAnalysis(meta.id, PASS1_DEPTH)) continue;
        let game;
        try {
          game = parseGame(meta);
        } catch {
          continue;
        }
        setState((s) => ({ ...s, moves: game.plies.length + 1 }));
        const positions = await runPass1(game, getEngine(), {
          depth: PASS1_DEPTH,
          signal: ac.signal,
          onProgress: (_i, _r, d) => setState((s) => ({ ...s, move: d })),
        });
        await saveAnalysis(meta, PASS1_DEPTH, positions);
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
