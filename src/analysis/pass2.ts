import type { Engine } from '../engine/stockfish';
import { abortError } from '../engine/stockfish';
import type { Color, ParsedGame } from '../game/types';
import type { Classification } from './classify';
import { Chess } from 'chess.js';
import { lineGain } from './coach/tactics';
import { terminalEval } from './pass1';
import type { GameReview } from './review';
import type { PositionEval } from './score';

export const PASS2_MULTIPV = 3;
export const PASS2_DEPTH = 20;
/** The lighter deep search: the position after a costly move, and both sides of the opponent's. */
export const CHECK_DEPTH = 18;

/**
 * Results at index i + TEST are for the position after the best move at i: a fresh search for the
 * other side's way out, which is how the coach tries to disprove what it's about to say.
 */
export const TEST = 0.25;

/** Raise this when what counts as a claim changes, so "nothing to test here" is decided again. */
const CLAIM_RULES = 2;

/** Saved results without the skips decided under older rules. */
export function dropOldSkips(saved: Record<number, PositionEval>): Record<number, PositionEval> {
  return Object.fromEntries(Object.entries(saved).filter(([, r]) => r.lines.length > 0 || r.depth === -CLAIM_RULES));
}

const FLAGGED: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];

/**
 * Positions (index of the position *before* the move) that deserve the full deep look:
 * my moves rated Inaccuracy or worse, plus the turning points of either side.
 */
export function selectFullTargets(review: GameReview, myColor: Color): number[] {
  const mine = myColor === 'white' ? 'w' : 'b';
  const targets = new Set<number>();
  for (const m of review.moves) {
    if (m && m.mover === mine && FLAGGED.includes(m.label)) targets.add(m.ply - 1);
  }
  for (const ply of review.turningPoints) targets.add(ply - 1);
  return [...targets].sort((a, b) => a - b);
}

/**
 * Everything to look at again, in order: around my costly moves first, then the opponent's
 * (skipped with `mineOnly`, for batches). The coach explains nothing without both sides of a move.
 */
export function selectDeepTargets(review: GameReview, myColor: Color, mineOnly = false): number[] {
  const mine = myColor === 'white' ? 'w' : 'b';
  const costly = review.moves.filter((m) => m && FLAGGED.includes(m.label)).map((m) => m!);
  const around = (side: boolean) => costly.filter((m) => (m.mover === mine) === side).flatMap((m) => [m.ply - 1, m.ply - 1 + TEST, m.ply, m.ply + TEST]);
  return [...new Set([...around(true), ...(mineOnly ? [] : [...selectFullTargets(review, myColor), ...around(false)])])];
}

export type DeepSearch = { depth: number } | { movetime: number };

export interface Pass2Options {
  search: DeepSearch;
  /** Positions that get the full search; the rest get one line at CHECK_DEPTH. All of them if left out. */
  full?: number[];
  existing?: Record<number, PositionEval>;
  onProgress?: (index: number, result: PositionEval, done: number, total: number) => void;
  signal?: AbortSignal;
}

function afterMove(fen: string, uci: string): string {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c.fen();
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
    const at = Math.floor(i);
    let fen = at === 0 ? game.startFen : game.plies[at - 1]?.fenAfter;
    let over: PositionEval | null = null;
    if (fen && i !== at) {
      const line = results[at]?.lines[0];
      // Nothing to disprove unless the line claims a mate or a win of material.
      if (line?.pv[0] && (line.score.kind === 'mate' || lineGain(fen, line.pv) >= 1)) fen = afterMove(fen, line.pv[0]);
      else over = { fen, depth: -CLAIM_RULES, lines: [] };
    }
    if (!fen) continue;
    over ??= terminalEval(fen);
    const how = !opts.full || opts.full.includes(i) ? { ...opts.search, multiPV: PASS2_MULTIPV } : { depth: CHECK_DEPTH, multiPV: 1 };
    const r = over ?? (await engine.search(fen, how, opts.signal));
    const result: PositionEval = { fen, depth: r.depth, lines: r.lines };
    results[i] = result;
    done++;
    opts.onProgress?.(i, result, done, targets.length);
  }
  return results;
}
