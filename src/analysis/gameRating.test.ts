import { describe, expect, it } from 'vitest';
import { gameRating } from './gameRating';

const est = (acc: number, rating?: number, moves = 30, source: 'chesscom' | 'lichess' = 'chesscom') => gameRating(acc, { name: 'x', rating }, moves, source);

describe('estimated Elo', () => {
  it("stays near Chess.com's Game Rating on the 10 recorded examples", () => {
    // [our accuracy, real rating, Chess.com's Game Rating]
    const seen = [[78.6, 842, 950], [83.8, 781, 1500], [79.1, 777, 1150], [74.8, 709, 400], [80.5, 697, 1300], [88.2, 739, 1450], [85.3, 640, 1350], [74.7, 613, 100], [70, 768, 450], [76.8, 813, 1350]] as const;
    const miss = seen.map(([a, r, g]) => Math.abs(est(a, r)! - g));
    expect(miss.reduce((a, b) => a + b, 0) / 10).toBeLessThan(230);
    expect(Math.max(...miss)).toBeLessThanOrEqual(500);
  });
  it('rounds to 50, stays in 100..3000, and works without a rating', () => {
    expect(est(20, 600)).toBe(100);
    expect(est(100, 2900)).toBeGreaterThan(3000 - 1);
    expect(est(80)! % 50).toBe(0);
  });
  it('says nothing for very short games', () => {
    expect(est(95, 800, 6)).toBeUndefined();
  });
});
