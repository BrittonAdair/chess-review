import { inTimeTrouble } from '../game/clock';
import type { Color, ParsedGame } from '../game/types';
import { outcomeFor, type Outcome } from '../game/types';
import type { Classification } from './classify';
import { gamePhase, type GamePhase } from './phase';
import type { GameReview } from './review';
import { isRushed } from './timeStats';

const ERRORS: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];

/** What one analyzed game contributes to your trends. */
export interface GameTrend {
  gameId: string;
  date?: number;
  youPlay: Color;
  outcome: Outcome;
  accuracy?: number;
  opening?: string;
  timeClass?: string;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  /** Your Inaccuracy-or-worse moves by game phase. */
  errorsByPhase: Record<GamePhase, number>;
  errorsInTimeTrouble: number;
  errorsRushed: number;
  /** Errors whose clock data is known (for time percentages). */
  errorsWithClock: number;
}

/** The opening family: "Sicilian Defense: Najdorf Variation" -> "Sicilian Defense". */
export function openingFamily(name: string | undefined): string | undefined {
  return name?.split(':')[0]?.trim() || undefined;
}

export function gameTrend(game: ParsedGame, review: GameReview): GameTrend {
  const mine = game.meta.myColor === 'white' ? 'w' : 'b';
  const errorsByPhase: Record<GamePhase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const count: Partial<Record<Classification, number>> = {};
  let trouble = 0;
  let rushed = 0;
  let withClock = 0;
  for (const m of review.moves) {
    if (!m || m.mover !== mine || !ERRORS.includes(m.label)) continue;
    count[m.label] = (count[m.label] ?? 0) + 1;
    const p = game.plies[m.ply - 1]!;
    errorsByPhase[gamePhase(p.fenBefore)]++;
    if (game.timeControl && p.clock !== undefined && p.timeSpent !== undefined) {
      withClock++;
      if (inTimeTrouble(p.clock + p.timeSpent, game.timeControl)) trouble++;
      else if (isRushed(p)) rushed++;
    }
  }
  return {
    gameId: game.meta.id,
    ...(game.meta.date !== undefined ? { date: game.meta.date } : {}),
    youPlay: game.meta.myColor,
    outcome: outcomeFor(game.meta.result, game.meta.myColor),
    ...(review.accuracy[mine] !== undefined ? { accuracy: review.accuracy[mine] } : {}),
    ...(openingFamily(review.openingName) ? { opening: openingFamily(review.openingName) } : {}),
    ...(game.meta.timeClass ? { timeClass: game.meta.timeClass } : {}),
    blunders: count.blunder ?? 0,
    mistakes: (count.mistake ?? 0) + (count.miss ?? 0),
    inaccuracies: count.inaccuracy ?? 0,
    errorsByPhase,
    errorsInTimeTrouble: trouble,
    errorsRushed: rushed,
    errorsWithClock: withClock,
  };
}

export interface OpeningStat {
  opening: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Points per game for you (win 1, draw 0.5). */
  score: number;
  averageAccuracy?: number;
}

export interface Trends {
  games: number;
  averageAccuracy?: number;
  blundersPerGame: number;
  mistakesPerGame: number;
  /** Your errors per game in each phase. */
  errorsPerGameByPhase: Record<GamePhase, number>;
  /** Share (0-1) of errors with clock data made in time trouble / in under 3 seconds. */
  timeTroubleShare?: number;
  rushedShare?: number;
  record: { wins: number; draws: number; losses: number };
  openings: OpeningStat[];
  /** Oldest first, for the accuracy chart. */
  timeline: GameTrend[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

export function aggregateTrends(rows: GameTrend[]): Trends {
  const n = rows.length;
  const per = (f: (r: GameTrend) => number) => (n ? rows.reduce((a, r) => a + f(r), 0) / n : 0);
  const withClock = rows.reduce((a, r) => a + r.errorsWithClock, 0);
  const record = {
    wins: rows.filter((r) => r.outcome === 'win').length,
    draws: rows.filter((r) => r.outcome === 'draw').length,
    losses: rows.filter((r) => r.outcome === 'loss').length,
  };

  const byOpening = new Map<string, GameTrend[]>();
  for (const r of rows) {
    const key = r.opening ?? 'Unknown opening';
    byOpening.set(key, [...(byOpening.get(key) ?? []), r]);
  }
  const openings = [...byOpening.entries()]
    .map(([opening, games]): OpeningStat => {
      const wins = games.filter((g) => g.outcome === 'win').length;
      const draws = games.filter((g) => g.outcome === 'draw').length;
      const losses = games.filter((g) => g.outcome === 'loss').length;
      const acc = mean(games.flatMap((g) => (g.accuracy !== undefined ? [g.accuracy] : [])));
      return {
        opening,
        games: games.length,
        wins,
        draws,
        losses,
        score: games.length ? (wins + draws / 2) / games.length : 0,
        ...(acc !== undefined ? { averageAccuracy: acc } : {}),
      };
    })
    .sort((a, b) => b.games - a.games || a.opening.localeCompare(b.opening));

  const acc = mean(rows.flatMap((r) => (r.accuracy !== undefined ? [r.accuracy] : [])));
  return {
    games: n,
    ...(acc !== undefined ? { averageAccuracy: acc } : {}),
    blundersPerGame: per((r) => r.blunders),
    mistakesPerGame: per((r) => r.mistakes),
    errorsPerGameByPhase: {
      opening: per((r) => r.errorsByPhase.opening),
      middlegame: per((r) => r.errorsByPhase.middlegame),
      endgame: per((r) => r.errorsByPhase.endgame),
    },
    ...(withClock
      ? {
          timeTroubleShare: rows.reduce((a, r) => a + r.errorsInTimeTrouble, 0) / withClock,
          rushedShare: rows.reduce((a, r) => a + r.errorsRushed, 0) / withClock,
        }
      : {}),
    record,
    openings,
    timeline: [...rows].sort((a, b) => (a.date ?? 0) - (b.date ?? 0)),
  };
}
