import type { Engine } from '../engine/stockfish';
import { abortError } from '../engine/stockfish';
import type { Color, ParsedGame } from '../game/types';
import type { Classification } from './classify';
import type { GameReview } from './review';
import type { PositionEval } from './score';

export const PASS2_MULTIPV = 3;
export const PASS2_DEPTH = 20;

const FLAGGED: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];

/**
 * Positions (index of the position *before* the move) that deserve a deep look:
 * my moves rated Inaccuracy or worse, plus the turning points of either side.
 */
export function selectDeepTargets(review: GameReview, myColor: Color): number[] {
  const mine = myColor === 'white' ? 'w' : 'b';
  const targets = new Set<number>();
  for (const m of review.moves) {
    if (m && m.mover === mine && FLAGGED.includes(m.label)) targets.add(m.ply - 1);
  }
  for (const ply of review.turningPoints) targets.add(ply - 1);
  return [...targets].sort((a, b) => a - b);
}

export type DeepSearch = { depth: number } | { movetime: number };

export interface Pass2Options {
  search: DeepSearch;
  existing?: Record<number, PositionEval>;
  onProgress?: (index: number, result: PositionEval, done: number, total: number) => void;
  signal?: AbortSignal;
}

/** Pass 2: deep MultiPV 3 search of each target position, keeping full PV lines. */
export async function runPass2(
  game: ParsedGame,
  engine: Engine,
  targets: number[],
  opts: Pass2Options,
): Promise<Record<number, PositionEval>> {
  const results: Record<number, PositionEval> = { ...opts.existing };
  let done = targets.filter((i) => results[i]).length;

  for (const i of targets) {
    if (results[i]) continue;
    if (opts.signal?.aborted) throw abortError();
    const fen = i === 0 ? game.startFen : game.plies[i - 1]?.fenAfter;
    if (!fen) continue;
    const r = await engine.search(fen, { ...opts.search, multiPV: PASS2_MULTIPV }, opts.signal);
    const result: PositionEval = { fen, depth: r.depth, lines: r.lines };
    results[i] = result;
    done++;
    opts.onProgress?.(i, result, done, targets.length);
  }
  return results;
}
