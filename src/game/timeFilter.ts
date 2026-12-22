import type { GameMeta } from './types';

export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';

export const SPEEDS: { id: Speed; name: string }[] = [
  { id: 'bullet', name: 'Bullet' },
  { id: 'blitz', name: 'Blitz' },
  { id: 'rapid', name: 'Rapid' },
  { id: 'classical', name: 'Classical' },
  { id: 'daily', name: 'Daily' },
];

/** Lichess names a few speeds differently from Chess.com. */
const ALIAS: Record<string, Speed> = { ultraBullet: 'bullet', correspondence: 'daily' };

/** A whole speed ("blitz") or one time control within it ("blitz|5 min"); null for any. */
export type TimeFilter = string | null;

export function speedOf(g: Pick<GameMeta, 'timeClass'>): Speed | undefined {
  const t = g.timeClass;
  return t === undefined ? undefined : (ALIAS[t] ?? SPEEDS.find((s) => s.id === t)?.id);
}

export function matchesTime(g: Pick<GameMeta, 'timeClass' | 'timeControl'>, f: TimeFilter): boolean {
  if (f === null) return true;
  const [speed, control] = f.split('|');
  return speedOf(g) === speed && (control === undefined || g.timeControl === control);
}

export interface TimeOption {
  speed: Speed;
  name: string;
  count: number;
  /** Time controls within this speed, most played first. */
  controls: { value: string; name: string; count: number }[];
}

/** The speeds and time controls that occur in `games`, fastest speed first. */
export function timeOptions(games: Pick<GameMeta, 'timeClass' | 'timeControl'>[]): TimeOption[] {
  return SPEEDS.flatMap(({ id, name }) => {
    const mine = games.filter((g) => speedOf(g) === id);
    if (!mine.length) return [];
    const by = new Map<string, number>();
    for (const g of mine) if (g.timeControl) by.set(g.timeControl, (by.get(g.timeControl) ?? 0) + 1);
    const controls = [...by].map(([c, count]) => ({ value: `${id}|${c}`, name: c, count })).sort((a, b) => b.count - a.count);
    return [{ speed: id, name, count: mine.length, controls }];
  });
}
