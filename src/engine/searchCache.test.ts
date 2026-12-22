import { describe, expect, it, vi } from 'vitest';
import { cachedResult, withSearchCache } from './searchCache';
import type { Engine, SearchResult } from './stockfish';

describe('withSearchCache', () => {
  it('answers a repeated single-line search from the cache, ignoring move counters', async () => {
    const result: SearchResult = { depth: 18, bestMove: 'e2e4', lines: [{ score: { kind: 'cp', cp: 25 }, pv: ['e2e4'] }] };
    const search = vi.fn(async () => result);
    const engine = withSearchCache({ newGame: vi.fn(), search } as Engine);
    const fen = '8/8/8/8/8/8/4P3/4K2k w - - 0 1';
    await engine.search(fen, { depth: 18, multiPV: 1 });
    const again = await engine.search('8/8/8/8/8/8/4P3/4K2k w - - 7 30', { depth: 18, multiPV: 1 });
    expect(again).toBe(result);
    expect(search).toHaveBeenCalledTimes(1);
    expect(cachedResult(fen, 18)).toBe(result);
    expect(cachedResult(fen, 20)).toBeUndefined(); // not deep enough
  });

  it('does not cache multi-line searches', async () => {
    const search = vi.fn(async (): Promise<SearchResult> => ({ depth: 14, bestMove: null, lines: [{ score: { kind: 'cp', cp: 0 }, pv: ['a2a3'] }] }));
    const engine = withSearchCache({ newGame: vi.fn(), search } as Engine);
    await engine.search('8/8/8/8/8/8/P7/K6k w - - 0 1', { depth: 14, multiPV: 2 });
    await engine.search('8/8/8/8/8/8/P7/K6k w - - 0 1', { depth: 14, multiPV: 2 });
    expect(search).toHaveBeenCalledTimes(2);
  });
});
