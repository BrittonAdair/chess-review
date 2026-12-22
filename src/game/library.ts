import { fetchArchiveUrls, loadGames } from './chesscom';
import { fetchLichessGames } from './lichess';
import type { GameMeta } from './types';

export type Site = 'chesscom' | 'lichess';
export const SITE_NAME: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };

export interface Account {
  site: Site;
  name: string;
}

/** Games loaded so far for one account, and how to get the next older batch. */
export interface Feed {
  account: Account;
  games: GameMeta[];
  older?: () => Promise<Feed>;
  error?: string;
}

/** Loads an account's recent games. Never throws: a failed site shows its error next to the others. */
export async function openFeed(account: Account): Promise<Feed> {
  try {
    if (account.site === 'lichess') return await lichessFeed(account, []);
    const urls = await fetchArchiveUrls(account.name);
    return await chessComFeed(account, urls, urls.length - 1, [], { minGames: 20, maxMonths: 3 });
  } catch (e) {
    return { account, games: [], error: (e as Error).message };
  }
}

async function chessComFeed(
  account: Account,
  urls: string[],
  from: number,
  have: GameMeta[],
  size: { minGames: number; maxMonths: number },
): Promise<Feed> {
  const r = await loadGames(urls, from, account.name, size);
  const games = [...have, ...r.games];
  return {
    account,
    games,
    ...(r.nextIndex >= 0 ? { older: () => chessComFeed(account, urls, r.nextIndex, games, { minGames: 1, maxMonths: 1 }) } : {}),
  };
}

async function lichessFeed(account: Account, have: GameMeta[], until?: number): Promise<Feed> {
  const r = await fetchLichessGames(account.name, { until });
  const games = [...have, ...r.games];
  return { account, games, ...(r.older !== undefined ? { older: () => lichessFeed(account, games, r.older) } : {}) };
}

/** Every feed's games in one list, newest first. */
export function mergeFeeds(feeds: Feed[]): GameMeta[] {
  return feeds.flatMap((f) => f.games).sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
}
