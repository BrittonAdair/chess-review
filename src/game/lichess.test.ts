import { describe, expect, it } from 'vitest';
import { fetchLichessGames, toLichessMeta, type LichessGame } from './lichess';
import { parseGame } from './parse';

const PGN =
  '[Event "rated bullet game"]\n[White "Me"]\n[Black "Foe"]\n[Result "0-1"]\n[TimeControl "60+0"]\n\n1. e4 { [%clk 0:01:00] } 1... d5 { [%clk 0:00:58] } 0-1\n';
const g = (o: Partial<LichessGame> = {}): LichessGame => ({
  id: 'abcd1234',
  variant: 'standard',
  speed: 'bullet',
  source: 'pool',
  createdAt: 1000,
  lastMoveAt: 2000,
  status: 'mate',
  winner: 'black',
  players: { white: { user: { name: 'Me' }, rating: 1217 }, black: { user: { name: 'Foe' }, rating: 1273 } },
  clock: { initial: 60, increment: 0 },
  pgn: PGN,
  ...o,
});

describe('toLichessMeta', () => {
  it('maps a game, and its clocks parse', () => {
    const m = toLichessMeta(g(), 'me')!;
    expect(m).toMatchObject({ id: 'lichess-abcd1234', source: 'lichess', result: '0-1', resultDetail: 'checkmated', timeControl: '1 min', myColor: 'white', date: 2000 });
    expect(parseGame(m).plies[1]!.clock).toBe(58);
  });
  it('knows draws and my color', () => {
    expect(toLichessMeta(g({ winner: undefined, status: 'stalemate' }), 'foe')).toMatchObject({ result: '1/2-1/2', myColor: 'black' });
  });
  it('skips variants and computer games', () => {
    expect(toLichessMeta(g({ variant: 'atomic' }), 'me')).toBeNull();
    expect(toLichessMeta(g({ players: { white: { user: { name: 'Me' } }, black: { aiLevel: 3 } } }), 'me')).toBeNull();
  });
});

describe('fetchLichessGames', () => {
  const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  it('reads NDJSON and says where older games start', async () => {
    const r = await fetchLichessGames('me', { max: 2, fetchFn: reply(`${JSON.stringify(g())}\n${JSON.stringify(g({ id: 'x', createdAt: 500 }))}\n`) });
    expect(r.games).toHaveLength(2);
    expect(r.older).toBe(499);
  });
  it('has no older page when the list ran out', async () => {
    expect((await fetchLichessGames('me', { max: 5, fetchFn: reply(JSON.stringify(g())) })).older).toBeUndefined();
  });
  it('explains a missing user', async () => {
    await expect(fetchLichessGames('nobody', { fetchFn: reply('', 404) })).rejects.toThrow('not found');
  });
});
