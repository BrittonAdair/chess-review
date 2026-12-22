import { describe, expect, it } from 'vitest';
import type { OpeningTag } from '../analysis/openingTag';
import { NO_FILTER, familyCounts, matches, record } from './gameFilter';
import type { GameMeta } from './types';

const game = (id: string, myColor: 'white' | 'black', result: GameMeta['result']): GameMeta =>
  ({ id, myColor, result, white: { name: 'w' }, black: { name: 'b' }, source: 'chesscom' }) as GameMeta;
const tag = (family: string) => ({ family, name: family }) as OpeningTag;

const games = [game('a', 'white', '1-0'), game('b', 'black', '1-0'), game('c', 'white', '0-1'), game('d', 'black', '1/2-1/2')];
const tags = new Map<string, OpeningTag | null>([
  ['a', tag('Italian Game')],
  ['b', tag('Sicilian Defense')],
  ['c', tag('Italian Game')],
  ['d', null],
]);

describe('game filters', () => {
  it('filters by family, color and result', () => {
    const f = { ...NO_FILTER, family: 'Italian Game', result: 'win' as const };
    expect(games.filter((g) => matches(g, tags.get(g.id), f)).map((g) => g.id)).toEqual(['a']);
    expect(games.filter((g) => matches(g, tags.get(g.id), { ...NO_FILTER, color: 'black' })).map((g) => g.id)).toEqual(['b', 'd']);
    expect(games.filter((g) => matches(g, tags.get(g.id), { ...NO_FILTER, family: 'Other' })).map((g) => g.id)).toEqual(['d']);
  });

  it('narrows to one line within a family', () => {
    const t = new Map(tags);
    t.set('c', { family: 'Italian Game', name: 'Italian Game: Two Knights Defense' } as OpeningTag);
    const f = { ...NO_FILTER, family: 'Italian Game', variation: 'Italian Game: Two Knights Defense' };
    expect(games.filter((g) => matches(g, t.get(g.id), f)).map((g) => g.id)).toEqual(['c']);
    // Ignoring the variation shows every line of the family again (for the variation chips).
    expect(games.filter((g) => matches(g, t.get(g.id), f, ['variation'])).map((g) => g.id)).toEqual(['a', 'c']);
    // Family counts don't depend on the chosen variation.
    expect(familyCounts(games, t, f)[0]).toEqual({ family: 'Italian Game', count: 2 });
  });

  it('counts families under the other filters, most played first, Other last', () => {
    expect(familyCounts(games, tags, NO_FILTER)).toEqual([
      { family: 'Italian Game', count: 2 },
      { family: 'Sicilian Defense', count: 1 },
      { family: 'Other', count: 1 },
    ]);
    expect(familyCounts(games, tags, { ...NO_FILTER, color: 'black' })).toEqual([
      { family: 'Sicilian Defense', count: 1 },
      { family: 'Other', count: 1 },
    ]);
  });

  it('summarizes the record from your side', () => {
    expect(record(games)).toEqual({ games: 4, wins: 1, draws: 1, losses: 2, score: 0.375 });
    expect(record([]).score).toBeUndefined();
  });
});
