import { describe, expect, it } from 'vitest';
import { uciToSan } from './notation';

describe('uciToSan', () => {
  it('converts legal moves, including promotions', () => {
    expect(uciToSan('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3')).toBe('Nf3');
    expect(uciToSan('7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8q')).toBe('a8=Q+');
  });
  it('returns undefined for illegal moves', () => {
    expect(uciToSan('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e5')).toBeUndefined();
  });
});
