import type { MoveEvaluation } from './evaluateMove';
import { uciToSan } from '../game/notation';
import type { Color, GameMeta, ParsedGame } from '../game/types';
import type { PuzzleProgress } from '../storage/analysisCache';
import type { Classification } from './classify';
import type { GameReview } from './review';
import type { PositionEval } from './score';

/** Your own errors that become training puzzles. */
const PUZZLE_LABELS: Classification[] = ['mistake', 'miss', 'blunder'];
/** Moves that count as solving a puzzle. */
const SOLVED: Classification[] = ['brilliant', 'critical', 'best', 'excellent'];

export interface Puzzle {
  /** "<gameId>:<ply>". */
  id: string;
  gameId: string;
  /** The ply of your mistake; the puzzle is the position before it. */
  ply: number;
  fen: string;
  youPlay: Color;
  played: { san: string; label: Classification };
  /** The engine's move and line (deep analysis when available). */
  best: { uci: string; san: string; pv: string[] };
  opponent: string;
  date?: number;
}

/** Which side one of `names` played in a game (case-insensitive), or undefined if neither. */
export function colorOf(meta: GameMeta, names: string[]): Color | undefined {
  const mine = names.map((n) => n.trim().toLowerCase());
  if (mine.includes(meta.white.name.toLowerCase())) return 'white';
  if (mine.includes(meta.black.name.toLowerCase())) return 'black';
  return undefined;
}

/** How many of your most recent games 🎯 Train draws puzzles from. */
export type TrainScope = 20 | 50 | 'all';

/** Your games only (other players' analyzed games are skipped), newest first, limited by `scope`. */
export function selectTrainingGames<T extends { game: ParsedGame }>(games: T[], names: string[], scope: TrainScope): T[] {
  const mine = games
    .filter((g) => colorOf(g.game.meta, names))
    .sort((a, b) => (b.game.meta.date ?? 0) - (a.game.meta.date ?? 0));
  return scope === 'all' ? mine : mine.slice(0, scope);
}

/**
 * Turns one reviewed game into puzzles: the position before each of your Mistakes and Blunders.
 * `you` is the side you played (defaults to the side of whoever's games were loaded).
 */
export function puzzlesFromGame(
  game: ParsedGame,
  review: GameReview,
  evals: (PositionEval | undefined)[],
  deep: Record<number, PositionEval>,
  you: Color = game.meta.myColor,
): Puzzle[] {
  const mine = you === 'white' ? 'w' : 'b';
  const opponent = you === 'white' ? game.meta.black.name : game.meta.white.name;
  const out: Puzzle[] = [];
  for (const m of review.moves) {
    if (!m || m.mover !== mine || !PUZZLE_LABELS.includes(m.label)) continue;
    const p = game.plies[m.ply - 1]!;
    const line = (deep[m.ply - 1] ?? evals[m.ply - 1])?.lines[0];
    const uci = line?.pv[0];
    const san = uci ? uciToSan(p.fenBefore, uci) : undefined;
    if (!line || !uci || !san) continue;
    out.push({
      id: `${game.meta.id}:${m.ply}`,
      gameId: game.meta.id,
      ply: m.ply,
      fen: p.fenBefore,
      youPlay: you,
      played: { san: p.san, label: m.label },
      best: { uci, san, pv: line.pv },
      opponent,
      ...(game.meta.date !== undefined ? { date: game.meta.date } : {}),
    });
  }
  return out;
}

/**
 * Training order: puzzles never solved first (unseen before ones you've missed; newest games
 * first), then solved ones for review, least recently seen first.
 */
export function orderPuzzles(puzzles: Puzzle[], progress: Record<string, PuzzleProgress>): Puzzle[] {
  const rank = (p: Puzzle) => {
    const pr = progress[p.id];
    if (!pr) return 0;
    return pr.solved ? 2 : 1;
  };
  return [...puzzles].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (rank(a) === 2) return (progress[a.id]!.lastSeen ?? 0) - (progress[b.id]!.lastSeen ?? 0);
    return (b.date ?? 0) - (a.date ?? 0) || a.ply - b.ply;
  });
}

export type AttemptResult = 'solved' | 'close' | 'wrong' | 'illegal';

/** Grades an attempt with Stockfish's verdict: Excellent or better solves it; Okay is close. */
export function gradeAttempt(e: MoveEvaluation): AttemptResult {
  if (!e.legal) return 'illegal';
  if (SOLVED.includes(e.classification)) return 'solved';
  return e.classification === 'okay' ? 'close' : 'wrong';
}

export function recordAttempt(
  progress: Record<string, PuzzleProgress>,
  id: string,
  result: AttemptResult,
  now = Date.now(),
): Record<string, PuzzleProgress> {
  const prev = progress[id] ?? { attempts: 0, solved: false, lastSeen: 0 };
  return { ...progress, [id]: { attempts: prev.attempts + 1, solved: prev.solved || result === 'solved', lastSeen: now } };
}
