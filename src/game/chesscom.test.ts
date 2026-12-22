import { describe, expect, it, vi } from 'vitest';
import {
  ChessComError,
  fetchArchiveUrls,
  formatTimeControl,
  loadGames,
  toGameMeta,
  type ChessComGame,
} from './chesscom';

function game(overrides: Partial<ChessComGame> = {}): ChessComGame {
  return {
    url: 'https://www.chess.com/game/live/1',
    uuid: 'uuid-1',
    pgn: '[Event "Live Chess"]\n\n1. e4 e5 *',
    time_control: '180+2',
    time_class: 'blitz',
    end_time: 1_700_000_000,
    rules: 'chess',
    white: { username: 'Alice', rating: 1500, result: 'win' },
    black: { username: 'Bob', rating: 1480, result: 'resigned' },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('formatTimeControl', () => {
  it.each([
    ['600', '10 min'],
    ['180+2', '3+2'],
    ['60', '1 min'],
    ['30', '0.5 min'],
    ['900+10', '15+10'],
    ['1/86400', '1 day/move'],
    ['1/259200', '3 days/move'],
  ])('%s -> %s', (input, expected) => {
    expect(formatTimeControl(input)).toBe(expected);
  });
});

describe('toGameMeta', () => {
  it('detects my color case-insensitively and maps a win for white', () => {
    const meta = toGameMeta(game(), 'BOB')!;
    expect(meta.myColor).toBe('black');
    expect(meta.result).toBe('1-0');
    expect(meta.resultDetail).toBe('resigned');
    expect(meta.timeControl).toBe('3+2');
    expect(meta.date).toBe(1_700_000_000_000);
  });

  it('maps draws', () => {
    const meta = toGameMeta(
      game({
        white: { username: 'Alice', rating: 1500, result: 'repetition' },
        black: { username: 'Bob', rating: 1480, result: 'repetition' },
      }),
      'alice',
    )!;
    expect(meta.result).toBe('1/2-1/2');
    expect(meta.resultDetail).toBe('repetition');
    expect(meta.myColor).toBe('white');
  });

  it('skips variants and games without PGN', () => {
    expect(toGameMeta(game({ rules: 'chess960' }), 'alice')).toBeNull();
    expect(toGameMeta(game({ pgn: undefined }), 'alice')).toBeNull();
  });
});

describe('fetchArchiveUrls', () => {
  it('lowercases the username in the URL', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ archives: ['a', 'b'] }));
    const urls = await fetchArchiveUrls('  HikaRu ', fetchFn as unknown as typeof fetch);
    expect(urls).toEqual(['a', 'b']);
    expect(fetchFn).toHaveBeenCalledWith('https://api.chess.com/pub/player/hikaru/games/archives');
  });

  it('gives a friendly error for unknown users', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ message: 'not found' }, 404));
    await expect(fetchArchiveUrls('nobody', fetchFn as unknown as typeof fetch)).rejects.toThrow(
      new ChessComError('Chess.com user not found.'),
    );
  });
});

describe('loadGames', () => {
  it('walks back through months until enough games are loaded, newest first', async () => {
    const months: Record<string, ChessComGame[]> = {
      m1: [game({ uuid: 'old', end_time: 100 })],
      m2: [game({ uuid: 'mid', end_time: 200 })],
      m3: [game({ uuid: 'new1', end_time: 300 }), game({ uuid: 'new2', end_time: 400 })],
    };
    const fetchFn = vi.fn(async (url: string) => jsonResponse({ games: months[url] }));
    const res = await loadGames(['m1', 'm2', 'm3'], 2, 'alice', {
      minGames: 3,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(res.games.map((g) => g.id)).toEqual(['new2', 'new1', 'mid']);
    expect(res.nextIndex).toBe(0);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
