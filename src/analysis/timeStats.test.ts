import { describe, expect, it } from 'vitest';
import { metaFromPastedText, parseGame } from '../game/parse';
import type { GameReview, MoveReview } from './review';
import { timeStats } from './timeStats';

// 1+0 game, you are White. White's 2nd move is a blunder played with 5s left; 3rd a mistake played in 1s.
const PGN = `[White "me"]
[Black "them"]
[TimeControl "60"]

1. e4 {[%clk 0:00:50]} 1... e5 {[%clk 0:00:58]} 2. Nf3 {[%clk 0:00:05]} 2... Nc6 {[%clk 0:00:55]} 3. Bc4 {[%clk 0:00:04]} *`;

function reviewWith(labels: MoveReview['label'][]): GameReview {
  return {
    moves: labels.map((label, i) => ({ ply: i + 1, mover: i % 2 ? 'b' : 'w', label }) as MoveReview),
    accuracy: { w: undefined, b: undefined },
    counts: {} as GameReview['counts'],
    turningPoints: [],
    complete: true,
  };
}

describe('timeStats', () => {
  it('averages time per move and splits your errors by time trouble and rushing', () => {
    const game = parseGame(metaFromPastedText(PGN, 'me'));
    const t = timeStats(game, reviewWith(['best', 'best', 'blunder', 'best', 'mistake']))!;
    expect(t.averageSpent.white).toBeCloseTo((10 + 45 + 1) / 3);
    expect(t.yourMistakes).toBe(2);
    // Nf3: 50s left when thinking started (not time trouble), but 45s spent; Bc4: 5s left = time trouble.
    expect(t.inTimeTrouble).toBe(1);
    expect(t.rushed).toBe(0);
  });

  it('is null without clock data', () => {
    const game = parseGame(metaFromPastedText('1. e4 e5'));
    expect(timeStats(game, reviewWith(['best', 'best']))).toBeNull();
  });
});
