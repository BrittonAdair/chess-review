import { Chess } from 'chess.js';
import type { Engine } from '../engine/stockfish';
import { abortError } from '../engine/stockfish';
import { fenAt } from '../game/parse';
import type { ParsedGame } from '../game/types';
import type { PositionEval } from './score';

export const PASS1_MULTIPV = 2;
export const PASS1_DEPTH = 14;

export interface Pass1Options {
  depth: number;
  /** Results already computed (e.g. from a cancelled run); those positions are skipped. */
  existing?: (PositionEval | undefined)[];
  onProgress?: (index: number, result: PositionEval, done: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * Pass 1: evaluate every position of the game (start position through final position)
 * at a fixed depth with MultiPV 2. Game-over positions are scored directly without the engine.
 */
export async function runPass1(game: ParsedGame, engine: Engine, opts: Pass1Options): Promise<PositionEval[]> {
  const total = game.plies.length + 1;
  const results: (PositionEval | undefined)[] = Array.from({ length: total }, (_, i) => opts.existing?.[i]);
  let done = results.filter(Boolean).length;
  engine.newGame();

  for (let i = 0; i < total; i++) {
    if (results[i]) continue;
    if (opts.signal?.aborted) throw abortError();
    const fen = fenAt(game, i);
    const result = terminalEval(fen) ?? (await searchPosition(engine, fen, opts.depth, opts.signal));
    results[i] = result;
    done++;
    opts.onProgress?.(i, result, done, total);
  }
  return results as PositionEval[];
}

async function searchPosition(engine: Engine, fen: string, depth: number, signal?: AbortSignal): Promise<PositionEval> {
  const r = await engine.search(fen, { depth, multiPV: PASS1_MULTIPV }, signal);
  return { fen, depth: r.depth, lines: r.lines };
}

/** Checkmate, stalemate and dead positions need no search. */
export function terminalEval(fen: string): PositionEval | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'b' : 'w';
    return { fen, depth: 0, lines: [{ score: { kind: 'mate', moves: 0, winner }, pv: [] }] };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return { fen, depth: 0, lines: [{ score: { kind: 'cp', cp: 0 }, pv: [] }] };
  }
  return null;
}
