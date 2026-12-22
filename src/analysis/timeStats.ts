import { inTimeTrouble } from '../game/clock';
import type { Color, ParsedGame, Ply } from '../game/types';
import type { GameReview } from './review';

const MISTAKES = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
/** Mistakes played this fast (and not in time trouble) count as "rushed". */
export const RUSHED_SECONDS = 3;

export interface TimeStats {
  /** Average seconds per move for each side. */
  averageSpent: Record<Color, number>;
  /** The player's Inaccuracy-or-worse moves, and how many were in time trouble or rushed. */
  yourMistakes: number;
  inTimeTrouble: number;
  rushed: number;
}

export function isRushed(p: Ply): boolean {
  return p.timeSpent !== undefined && p.timeSpent < RUSHED_SECONDS;
}

/** Clock summary for a game, or null when the PGN has no clock data. */
export function timeStats(game: ParsedGame, review: GameReview | undefined): TimeStats | null {
  const tc = game.timeControl;
  if (!tc || !game.plies.some((p) => p.timeSpent !== undefined)) return null;
  const avg = (color: 'w' | 'b') => {
    const xs = game.plies.filter((p) => p.color === color && p.timeSpent !== undefined).map((p) => p.timeSpent!);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  };
  const mine = game.meta.myColor === 'white' ? 'w' : 'b';
  let yourMistakes = 0;
  let trouble = 0;
  let rushed = 0;
  for (const p of game.plies) {
    const r = review?.moves[p.ply - 1];
    if (p.color !== mine || !r || !MISTAKES.has(r.label)) continue;
    yourMistakes++;
    if (p.clock !== undefined && inTimeTrouble(p.clock + (p.timeSpent ?? 0), tc)) trouble++;
    else if (isRushed(p)) rushed++;
  }
  return { averageSpent: { white: avg('w'), black: avg('b') }, yourMistakes, inTimeTrouble: trouble, rushed };
}
