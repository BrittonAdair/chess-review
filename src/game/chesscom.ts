import type { GameMeta, GameResult } from './types';

const API_BASE = 'https://api.chess.com/pub/player';

/** Subset of the Chess.com published-data game object that we use. */
export interface ChessComPlayer {
  username: string;
  rating: number;
  result: string;
}

export interface ChessComGame {
  url: string;
  uuid?: string;
  pgn?: string;
  time_control: string;
  time_class?: string;
  end_time: number;
  rated?: boolean;
  rules: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
}

export class ChessComError extends Error {}

type FetchFn = typeof fetch;

const DRAW_CODES = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

async function getJson<T>(url: string, fetchFn: FetchFn): Promise<T> {
  let res: Response;
  try {
    res = await fetchFn(url);
  } catch {
    throw new ChessComError('Could not reach Chess.com. Check your internet connection.');
  }
  if (res.status === 404) throw new ChessComError('Chess.com user not found.');
  if (res.status === 429) throw new ChessComError('Chess.com is rate-limiting requests. Wait a moment and try again.');
  if (!res.ok) throw new ChessComError(`Chess.com returned an error (HTTP ${res.status}).`);
  return (await res.json()) as T;
}

/** Monthly archive URLs for a player, oldest first. */
export async function fetchArchiveUrls(username: string, fetchFn: FetchFn = fetch): Promise<string[]> {
  const name = username.trim().toLowerCase();
  if (!name) throw new ChessComError('Enter a Chess.com username.');
  const data = await getJson<{ archives?: string[] }>(
    `${API_BASE}/${encodeURIComponent(name)}/games/archives`,
    fetchFn,
  );
  return data.archives ?? [];
}

export async function fetchMonth(archiveUrl: string, fetchFn: FetchFn = fetch): Promise<ChessComGame[]> {
  const data = await getJson<{ games?: ChessComGame[] }>(archiveUrl, fetchFn);
  return data.games ?? [];
}

export interface LoadResult {
  games: GameMeta[];
  /** Index of the next (older) archive to load, or -1 when there are none left. */
  nextIndex: number;
}

/**
 * Walks backwards through the archive list starting at `fromIndex`, loading
 * whole months until at least `minGames` standard games are collected
 * (or `maxMonths` months have been fetched).
 */
export async function loadGames(
  archives: string[],
  fromIndex: number,
  username: string,
  { minGames = 20, maxMonths = 3, fetchFn = fetch }: { minGames?: number; maxMonths?: number; fetchFn?: FetchFn } = {},
): Promise<LoadResult> {
  const games: GameMeta[] = [];
  let i = fromIndex;
  let months = 0;
  while (i >= 0 && months < maxMonths && games.length < minGames) {
    const url = archives[i];
    if (url === undefined) break;
    const month = await fetchMonth(url, fetchFn);
    for (const g of month) {
      const meta = toGameMeta(g, username);
      if (meta) games.push(meta);
    }
    i--;
    months++;
  }
  games.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  return { games, nextIndex: i };
}

/** Converts a Chess.com game into our metadata. Returns null for variants or games without a PGN. */
export function toGameMeta(g: ChessComGame, username: string): GameMeta | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const me = username.trim().toLowerCase();
  const myColor = g.black.username.toLowerCase() === me ? 'black' : 'white';
  const { result, detail } = resultOf(g);
  return {
    id: g.uuid ?? g.url,
    source: 'chesscom',
    white: { name: g.white.username, rating: g.white.rating },
    black: { name: g.black.username, rating: g.black.rating },
    result,
    resultDetail: detail,
    timeControl: formatTimeControl(g.time_control),
    timeClass: g.time_class,
    date: g.end_time * 1000,
    myColor,
    url: g.url,
    pgn: g.pgn,
  };
}

export function resultOf(g: Pick<ChessComGame, 'white' | 'black'>): { result: GameResult; detail?: string } {
  if (g.white.result === 'win') return { result: '1-0', detail: g.black.result };
  if (g.black.result === 'win') return { result: '0-1', detail: g.white.result };
  if (DRAW_CODES.has(g.white.result)) return { result: '1/2-1/2', detail: g.white.result };
  return { result: '*' };
}

/** "600" -> "10 min", "180+2" -> "3+2", "1/259200" -> "3 days/move". */
export function formatTimeControl(tc: string): string {
  if (tc.includes('/')) {
    const secs = Number(tc.split('/')[1]);
    const days = Math.round(secs / 86400);
    return Number.isFinite(days) && days > 0 ? `${days} day${days === 1 ? '' : 's'}/move` : 'Daily';
  }
  const [baseStr, incStr] = tc.split('+');
  const base = Number(baseStr);
  if (!Number.isFinite(base)) return tc;
  const minutes = base / 60;
  const baseLabel = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1).replace(/\.0$/, '');
  if (incStr !== undefined && Number(incStr) > 0) return `${baseLabel}+${incStr}`;
  return `${baseLabel} min`;
}
