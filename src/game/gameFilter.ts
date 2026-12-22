import type { OpeningTag } from '../analysis/openingTag';
import { matchesTime, type TimeFilter } from './timeFilter';
import { outcomeFor, type Color, type GameMeta } from './types';

export interface GameFilter {
  /** Opening family, or null for any. "Other" collects games with no named opening. */
  family: string | null;
  /** A specific line within the family (full opening name), or null for all its lines. */
  variation: string | null;
  color: Color | null;
  result: 'win' | 'loss' | 'draw' | null;
  time: TimeFilter;
}

export const NO_FILTER: GameFilter = { family: null, variation: null, color: null, result: null, time: null };
export const OTHER_OPENING = 'Other';

export const familyOf = (tag: OpeningTag | null | undefined) => tag?.family ?? OTHER_OPENING;

/** Whether a game passes the filter; filters named in `ignore` are skipped (e.g. to count alternatives). */
export function matches(
  g: GameMeta,
  tag: OpeningTag | null | undefined,
  f: GameFilter,
  ignore: (keyof GameFilter)[] = [],
): boolean {
  const on = (k: keyof GameFilter) => !ignore.includes(k) && f[k] !== null;
  if (on('family') && familyOf(tag) !== f.family) return false;
  if (on('variation') && tag?.name !== f.variation) return false;
  if (on('color') && g.myColor !== f.color) return false;
  if (on('result') && outcomeFor(g.result, g.myColor) !== f.result) return false;
  if (on('time') && !matchesTime(g, f.time)) return false;
  return true;
}

/** Opening families with game counts (under the other filters), most played first. */
export function familyCounts(games: GameMeta[], tags: Map<string, OpeningTag | null>, f: GameFilter) {
  const counts = new Map<string, number>();
  for (const g of games) {
    if (!matches(g, tags.get(g.id), f, ['family', 'variation'])) continue;
    const fam = familyOf(tags.get(g.id));
    counts.set(fam, (counts.get(fam) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => (a[0] === OTHER_OPENING ? 1 : b[0] === OTHER_OPENING ? -1 : b[1] - a[1] || a[0].localeCompare(b[0])))
    .map(([family, count]) => ({ family, count }));
}

/** "12 games · 7-1-4 · 62%" numbers for a set of games (score = points per game for you). */
export function record(games: GameMeta[]) {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  for (const g of games) {
    const o = outcomeFor(g.result, g.myColor);
    if (o === 'win') wins++;
    else if (o === 'draw') draws++;
    else if (o === 'loss') losses++;
  }
  const decided = wins + draws + losses;
  return { games: games.length, wins, draws, losses, score: decided ? (wins + draws / 2) / decided : undefined };
}
