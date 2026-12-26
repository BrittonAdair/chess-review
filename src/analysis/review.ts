import type { ParsedGame } from '../game/types';
import { classifyMove, gameAccuracy, isMiss, moveAccuracy, type Classification, type ClassifiedMove } from './classify';
import { moveFacts } from './moveFacts';
import type { OpeningBook } from './openings';
import { whiteExpectedPoints, type PositionEval, type Side } from './score';

export interface MoveReview extends ClassifiedMove {
  ply: number;
  mover: Side;
  accuracy: number;
  /** Engine's top move in the position before (UCI), for arrows later. */
  bestMove?: string;
  /** Absolute change in White's expected points caused by this move. */
  swing: number;
}

export interface GameReview {
  /** Indexed by ply - 1. Undefined until both surrounding positions are analyzed. */
  moves: (MoveReview | undefined)[];
  /** Accuracy per side (see gameAccuracy); undefined if that side has no reviewed moves. */
  accuracy: Record<Side, number | undefined>;
  counts: Record<Side, Record<Classification, number>>;
  /** Ply numbers of the biggest swings (max 5), in game order. */
  turningPoints: number[];
  /** Name of the last book position reached. */
  openingName?: string;
  complete: boolean;
}

export const MAX_TURNING_POINTS = 5;
/** Swings smaller than this are never turning points, so quiet games don't get noise markers. */
export const MIN_TURNING_SWING = 0.1;

export const CLASSIFICATIONS: Classification[] = [
  'brilliant',
  'critical',
  'best',
  'excellent',
  'okay',
  'theory',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function emptyCounts(): Record<Classification, number> {
  return Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as Record<Classification, number>;
}

/** Classifies every move whose before/after positions are analyzed and summarizes the game. */
export function reviewGame(game: ParsedGame, evals: (PositionEval | undefined)[], book: OpeningBook): GameReview {
  const moves: (MoveReview | undefined)[] = [];
  const counts = { w: emptyCounts(), b: emptyCounts() };
  const acc: Record<Side, number[]> = { w: [], b: [] };
  let openingName: string | undefined;

  for (const ply of game.plies) {
    const before = evals[ply.ply - 1];
    const after = evals[ply.ply];
    const best = before?.lines[0];
    const afterScore = after?.lines[0]?.score;
    if (!before || !best || !afterScore) {
      moves.push(undefined);
      continue;
    }
    const facts = moveFacts(ply, before, book, game.plies[ply.ply - 2]);
    const around = { best: best.score, second: before.lines[1]?.score, after: afterScore };
    const classified = classifyMove(facts, around);
    if (!facts.isEngineTop && isMiss(classified, around, ply.color, moves[moves.length - 1]?.label)) classified.label = 'miss';
    // The engine's own move (or a mate) counts as zero loss for accuracy; any eval dip
    // after it is depth noise, not a mistake. The label still uses the measured loss.
    const accuracy = moveAccuracy(best.score, facts.isEngineTop || facts.deliversMate ? best.score : afterScore, ply.color);
    moves.push({
      ...classified,
      ply: ply.ply,
      mover: ply.color,
      accuracy,
      bestMove: best.pv[0],
      swing: Math.abs(whiteExpectedPoints(afterScore) - whiteExpectedPoints(best.score)),
    });
    counts[ply.color][classified.label]++;
    acc[ply.color].push(accuracy);
    if (facts.isTheory) openingName = book.name(ply.fenAfter) || openingName;
  }

  return {
    moves,
    accuracy: {
      w: gameAccuracy(acc.w),
      b: gameAccuracy(acc.b),
    },
    counts,
    turningPoints: turningPoints(moves),
    openingName,
    complete: moves.every(Boolean),
  };
}

export function turningPoints(moves: (MoveReview | undefined)[]): number[] {
  return moves
    .filter((m): m is MoveReview => m !== undefined && m.swing >= MIN_TURNING_SWING)
    .sort((a, b) => b.swing - a.swing)
    .slice(0, MAX_TURNING_POINTS)
    .map((m) => m.ply)
    .sort((a, b) => a - b);
}
