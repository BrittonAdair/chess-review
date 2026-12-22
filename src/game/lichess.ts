import { formatTimeControl } from './chesscom';
import type { GameMeta, GameResult } from './types';

const API = 'https://lichess.org/api/games/user';

export class LichessError extends Error {}

interface LichessPlayer {
  user?: { name: string };
  rating?: number;
  aiLevel?: number;
}

/** Subset of a Lichess game export (NDJSON) that we use. */
export interface LichessGame {
  id: string;
  variant: string;
  speed?: string;
  source?: string;
  createdAt: number;
  lastMoveAt?: number;
  status: string;
  winner?: 'white' | 'black';
  players: { white: LichessPlayer; black: LichessPlayer };
  clock?: { initial: number; increment: number };
  pgn?: string;
}

export interface LichessPage {
  games: GameMeta[];
  /** Pass as `until` to get older games; undefined when there are none left. */
  older?: number;
}

/** How the loser's (or both players') game ended, in the words Chess.com uses. */
const DETAIL: Record<string, string> = {
  mate: 'checkmated',
  resign: 'resigned',
  outoftime: 'timeout',
  timeout: 'abandoned',
  stalemate: 'stalemate',
  draw: 'draw',
  cheat: 'cheat detected',
  variantEnd: 'variant end',
};

/** One page of a player's games, newest first. Variants and games against the computer are skipped. */
export async function fetchLichessGames(
  username: string,
  { max = 60, until, fetchFn = fetch }: { max?: number; until?: number; fetchFn?: typeof fetch } = {},
): Promise<LichessPage> {
  const name = username.trim();
  if (!name) throw new LichessError('Enter a Lichess username.');
  const q = new URLSearchParams({ max: String(max), pgnInJson: 'true', clocks: 'true', ...(until ? { until: String(until) } : {}) });
  let res: Response;
  try {
    res = await fetchFn(`${API}/${encodeURIComponent(name)}?${q}`, { headers: { Accept: 'application/x-ndjson' } });
  } catch {
    throw new LichessError('Could not reach Lichess. Check your internet connection.');
  }
  if (res.status === 404) throw new LichessError('Lichess user not found.');
  if (res.status === 429) throw new LichessError('Lichess is rate-limiting requests. Wait a minute and try again.');
  if (!res.ok) throw new LichessError(`Lichess returned an error (HTTP ${res.status}).`);
  const raw = parseNdjson(await res.text());
  const last = raw[raw.length - 1];
  return {
    games: raw.flatMap((g) => toLichessMeta(g, name) ?? []),
    ...(raw.length === max && last ? { older: last.createdAt - 1 } : {}),
  };
}

export function parseNdjson(text: string): LichessGame[] {
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as LichessGame);
}

/** Converts a Lichess game. Returns null for variants, computer games, and games without moves. */
export function toLichessMeta(g: LichessGame, username: string): GameMeta | null {
  if (g.variant !== 'standard' || !g.pgn || g.source === 'ai') return null;
  if (g.players.white.aiLevel || g.players.black.aiLevel) return null;
  if (!/\n1\. /.test(g.pgn)) return null;
  const player = (p: LichessPlayer) => ({ name: p.user?.name ?? 'Anonymous', ...(p.rating !== undefined ? { rating: p.rating } : {}) });
  const white = player(g.players.white);
  const black = player(g.players.black);
  const over = !['created', 'started', 'aborted', 'noStart'].includes(g.status);
  const result: GameResult = g.winner ? (g.winner === 'white' ? '1-0' : '0-1') : over ? '1/2-1/2' : '*';
  return {
    id: `lichess-${g.id}`,
    source: 'lichess',
    white,
    black,
    result,
    resultDetail: DETAIL[g.status] ?? g.status,
    ...(g.clock ? { timeControl: formatTimeControl(`${g.clock.initial}+${g.clock.increment}`) } : {}),
    ...(g.speed ? { timeClass: g.speed } : {}),
    date: g.lastMoveAt ?? g.createdAt,
    myColor: black.name.toLowerCase() === username.toLowerCase() ? 'black' : 'white',
    url: `https://lichess.org/${g.id}`,
    pgn: g.pgn,
  };
}
