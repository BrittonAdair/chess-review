import { expectedPoints, type Score, type Side } from './score';

export type Classification =
  | 'brilliant'
  | 'critical'
  | 'best'
  | 'excellent'
  | 'okay'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'theory'
  | 'forced';

/** Board facts about a move, computed from the position (see moveFacts.ts). */
export interface MoveFacts {
  /** Takes back in an even trade: the only good move, but an obvious one. */
  isEvenRecapture?: boolean;
  mover: Side;
  legalMoves: number;
  isTheory: boolean;
  deliversMate: boolean;
  /** The move equals the engine's top move in the position before it. */
  isEngineTop: boolean;
  inCheckBefore: boolean;
  isQueenPromotion: boolean;
  /** The move captured a piece that nothing defended. */
  capturedUndefended: boolean;
  /** The move leaves a piece en prise on purpose (see sacrifice.ts). */
  isSacrifice?: boolean;
}

/** Engine evaluations around a move, all from White's perspective. */
export interface MoveEvals {
  /** Best line in the position before the move (= value of the position before). */
  best: Score;
  /** Second-best line in the position before the move, if there was one. */
  second?: Score;
  /** Evaluation of the position after the move. */
  after: Score;
}

export interface ClassifiedMove {
  label: Classification;
  /** max(0, EP before - EP after), mover's perspective. */
  pointLoss: number;
  /** Mover's expected points before and after the move. */
  epBefore: number;
  epAfter: number;
}

/**
 * Win chance used for move ratings. Chess.com's evals grow faster than Stockfish's once a side is
 * clearly ahead (about 9 where ours says 6), so a slip while winning big costs less there. Leads are
 * stretched up to 1.75x by 5 pawns. Checked move by move on 4 of my games (273 moves): agreement on
 * fine-or-problem went from 248 to 255, and on the exact rating from 163 to 180, and no game got worse.
 */
const STRETCH = { extra: 0.75, full: 500 };

export function ratingPoints(score: Score, side: Side): number {
  if (score.kind === 'mate') return expectedPoints(score, side);
  const cp = score.cp * (1 + STRETCH.extra * Math.min(1, Math.abs(score.cp) / STRETCH.full));
  return expectedPoints({ kind: 'cp', cp }, side);
}

/**
 * Point-loss thresholds (upper bounds, exclusive). Chess.com's published ones, except the blunder
 * line: they say 0.20, but on 13 of my reviewed games that called far more moves blunders than
 * they did. 0.25 (with the rules below) gives 26 to their 27, and matches their labels as often.
 */
export const LOSS_THRESHOLDS: [number, Classification][] = [
  [0.002, 'best'], // same strength as the top move, give or take rounding
  [0.02, 'excellent'],
  [0.05, 'okay'],
  [0.1, 'inaccuracy'],
  [0.25, 'mistake'],
];

/** Below this chance of winning, getting mated is no longer a fresh blunder. */
const ALREADY_LOST = 0.2;

/** About 1.2 pawns down. */
const SLIGHTLY_BEHIND = 0.4;

export const CRITICAL_MIN_GAP = 0.1;
const CRITICAL_ALREADY_WINNING_CP = 700;

export function gradeByPointLoss(loss: number): Classification {
  for (const [limit, label] of LOSS_THRESHOLDS) if (loss < limit) return label;
  return 'blunder';
}

/** Mate info from the mover's point of view, or null for a centipawn score. */
function mateFor(score: Score, side: Side): { winning: boolean; moves: number } | null {
  return score.kind === 'mate' ? { winning: score.winner === side, moves: score.moves } : null;
}

/** Mate distance signed like UCI from White's side: +N White mates in N, -N Black mates in N. */
function signedMate(score: Score): number {
  if (score.kind !== 'mate') return 0;
  return score.winner === 'w' ? score.moves : -score.moves;
}

/** Centipawns from the mover's point of view (undefined for mate scores). */
function cpFor(score: Score, side: Side): number | undefined {
  if (score.kind !== 'cp') return undefined;
  return side === 'w' ? score.cp : -score.cp;
}

/** True if the score is bad for `side` (negative cp or getting mated). */
function isLosing(score: Score, side: Side): boolean {
  const m = mateFor(score, side);
  if (m) return !m.winning;
  return (cpFor(score, side) ?? 0) < 0;
}

/**
 * Classifies one move. Decision order (first match wins):
 * Forced, Theory, delivers mate (Best), engine top move (Best), else mate rules / point-loss table.
 * A top move may then be upgraded to Critical; a sacrifice that's the best move, or nearly, to Brilliant.
 */
export function classifyMove(facts: MoveFacts, evals: MoveEvals): ClassifiedMove {
  const { mover } = facts;
  const epBefore = ratingPoints(evals.best, mover);
  const epAfter = ratingPoints(evals.after, mover);
  const pointLoss = Math.max(0, epBefore - epAfter);
  const result = (label: Classification): ClassifiedMove => ({ label, pointLoss, epBefore, epAfter });

  if (facts.legalMoves === 1) return result('forced');
  if (facts.isTheory) return result('theory');
  if (facts.deliversMate) return result('best');
  const label: Classification = facts.isEngineTop
    ? isCritical(facts, evals)
      ? 'critical'
      : 'best'
    : gradeWithMateRules(mover, evals, pointLoss);
  if ((label === 'best' || label === 'critical' || label === 'excellent') && facts.isSacrifice && sacrificeCounts(facts, evals)) {
    return result('brilliant');
  }
  return result(label);
}

/**
 * Chess.com's two conditions on a sacrifice: it doesn't leave you in a bad position, and you weren't
 * completely winning without it. A queen given up for a forced mate counts if nothing else won as clearly.
 */
function sacrificeCounts(facts: MoveFacts, evals: MoveEvals): boolean {
  const { mover } = facts;
  if (facts.inCheckBefore || facts.isQueenPromotion || isLosing(evals.after, mover)) return false;
  const without = facts.isEngineTop && evals.second ? evals.second : evals.best;
  return mateFor(without, mover)?.winning !== true && (cpFor(without, mover) ?? -Infinity) < CRITICAL_ALREADY_WINNING_CP;
}

function gradeWithMateRules(mover: Side, evals: MoveEvals, pointLoss: number): Classification {
  const before = mateFor(evals.best, mover);
  const after = mateFor(evals.after, mover);

  // Had a forced mate...
  if (before?.winning) {
    // ...and now gets mated instead.
    if (after && !after.winning) return after.moves > 3 ? 'mistake' : 'blunder';
    // ...and now only has a centipawn advantage.
    const cp = cpFor(evals.after, mover);
    if (cp !== undefined) {
      if (cp >= 800) return 'excellent';
      if (cp >= 400) return 'okay';
      if (cp >= 200) return 'inaccuracy';
      if (cp >= 0) return 'mistake';
      return 'blunder';
    }
  }

  // Mate before and after: grade by how many moves the mate got longer (not in the spec;
  // same idea as WintrChess, which the spec is based on). Speeding up a winning mate or
  // keeping a losing mate as long as possible is Best.
  if (before && after) {
    const sign = mover === 'w' ? 1 : -1;
    const mateLoss = (signedMate(evals.after) - signedMate(evals.best)) * sign;
    if (mateLoss < 0 || (mateLoss === 0 && !after.winning)) return 'best';
    if (mateLoss < 2) return 'excellent';
    if (mateLoss < 7) return 'okay';
    return 'inaccuracy';
  }

  // Walked into a forced mate from a non-mate position. If the game was already lost, that changes
  // little, so the point loss decides instead.
  if (!before && after && !after.winning) {
    const was = expectedPoints(evals.best, mover); // unstretched: a mate is worse than any stretched lead says
    if (was < ALREADY_LOST) return gradeByPointLoss(was);
    if (after.moves <= 2) return 'blunder';
    if (after.moves <= 5) return 'mistake';
    return 'inaccuracy';
  }

  return gradeByPointLoss(pointLoss);
}

/**
 * A top move is Critical when the second-best move would have lost at least 0.10 EP,
 * unless the position was already decided or the move was obvious.
 */
export function isCritical(facts: MoveFacts, evals: MoveEvals): boolean {
  const { mover } = facts;
  if (!evals.second) return false;
  const gap = ratingPoints(evals.best, mover) - ratingPoints(evals.second, mover);
  if (gap < CRITICAL_MIN_GAP) return false;

  // Chess.com gives a Great for the only good answer to a check, or when a little behind
  // (my Dec 9 game, 8...Be7), so neither rules it out.
  const behind = expectedPoints(evals.best, mover) < SLIGHTLY_BEHIND;
  return !behind && !facts.isEvenRecapture && !isDisqualified({ ...facts, inCheckBefore: false }, evals);
}

/**
 * What rules out a Great: already winning by 700+ even with the second-best move, in check (unless
 * the caller waives it), queen promotion, capturing a free piece, or already mating.
 */
export function isDisqualified(facts: MoveFacts, evals: MoveEvals): boolean {
  const { mover } = facts;
  const secondMate = evals.second ? mateFor(evals.second, mover) : null;
  const secondCp = evals.second ? cpFor(evals.second, mover) : undefined;
  const alreadyWinning = secondMate?.winning === true || (secondCp !== undefined && secondCp >= CRITICAL_ALREADY_WINNING_CP);
  const hasForcedMate = mateFor(evals.best, mover)?.winning === true;
  return (
    alreadyWinning ||
    facts.inCheckBefore ||
    facts.isQueenPromotion ||
    facts.capturedUndefended ||
    hasForcedMate
  );
}

/**
 * Accuracy. Slope, k, and cap were fitted to the scores Chess.com saved for 57 of my reviewed games
 * (114 sides, 2026). That fit also mixed in 25% harmonic mean, but on four games reviewed in Dec 2026
 * it ran low for all 8 players (6.9 points on average). The plain mean misses those by 2.0, so it's
 * used now. TODO: recheck the plain mean on the 57 older games, which it hasn't been scored on.
 * It uses a flatter win curve than the labels, with evals capped at 15 pawns.
 */
const ACC = { slope: 0.002, k: 12, cap: 1500 };

function accuracyPoints(score: Score, side: Side): number {
  const raw = score.kind === 'mate' ? (score.winner === 'w' ? ACC.cap : -ACC.cap) : score.cp;
  const cp = Math.max(-ACC.cap, Math.min(ACC.cap, raw)) * (side === 'w' ? 1 : -1);
  return 1 / (1 + Math.exp(-ACC.slope * cp));
}

/** One move's accuracy (0..100) from the evals before (best play) and after it. */
export function moveAccuracy(best: Score, after: Score, mover: Side): number {
  const loss = Math.max(0, accuracyPoints(best, mover) - accuracyPoints(after, mover));
  return Math.min(100, Math.max(0, 103.16 * Math.exp(-ACC.k * loss) - 3.17));
}

/** A side's game accuracy: the mean of its moves. */
export function gameAccuracy(moves: number[]): number | undefined {
  if (!moves.length) return undefined;
  return moves.reduce((a, b) => a + b, 0) / moves.length;
}

/** Letting a forced mate this short slip counts as a Miss even if you are still winning. */
const MISS_MATE_IN = 3;

/**
 * Miss: they slipped, and you gave the advantage back. Learned from Chess.com's own labels on nine of my
 * games: it applies when their last move was a Mistake or Blunder (not itself a Miss), you stood
 * better, and your reply lost 0.10 or more, however bad things got afterwards. Without this,
 * thrown-away wins were all being called blunders.
 */
export function isMiss(m: ClassifiedMove, evals: MoveEvals, mover: Side, opponentLabel: Classification | undefined): boolean {
  const { best, after } = evals;
  if (m.label === 'forced' || m.label === 'theory') return false;
  if (best.kind === 'mate' && best.winner === mover && best.moves > 0 && best.moves <= MISS_MATE_IN && after.kind === 'cp') return true;
  return (
    (m.label === 'mistake' || m.label === 'blunder') &&
    (opponentLabel === 'mistake' || opponentLabel === 'blunder') &&
    m.epBefore > 0.5
  );
}
