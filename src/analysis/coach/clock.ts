import { formatClock, formatSpent, inTimeTrouble } from '../../game/clock';
import type { ParsedGame } from '../../game/types';

/** What the clock says about one of your costly moves, or null when it says nothing useful. */
export function clockNote(game: ParsedGame, n: number): string | null {
  const tc = game.timeControl;
  const p = game.plies[n - 1];
  if (!tc || p?.timeSpent === undefined || p.clock === undefined) return null;
  const mine = game.plies.filter((q) => q.color === p.color && q.timeSpent !== undefined);
  const had = p.clock + p.timeSpent; // on the clock when the move started
  const avg = mine.reduce((s, q) => s + q.timeSpent!, 0) / mine.length;

  if (inTimeTrouble(had, tc)) {
    const long = mine.filter((q) => q.ply < p.ply).sort((a, b) => b.timeSpent! - a.timeSpent!)[0];
    const why = long && long.timeSpent! >= tc.base * 0.12 ? ` Your longest think was ${formatSpent(long.timeSpent!)} on move ${long.moveNumber}, so that's where the time went.` : '';
    return `You had only ${formatClock(had)} left here.${why}`;
  }
  // In bullet, every move is fast; it says nothing about this one.
  if (tc.base < 120) return null;
  if (p.timeSpent < 3 && p.timeSpent < avg * 0.6 && had > tc.base * 0.3) {
    return `You played this in ${formatSpent(p.timeSpent)} with ${formatClock(had)} left, so you had time to look longer.`;
  }
  if (p.timeSpent >= 15 && p.timeSpent > avg * 2) {
    return `You thought for ${formatSpent(p.timeSpent)}, so this wasn't rushing.`;
  }
  return null;
}
