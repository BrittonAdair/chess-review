import { describe, expect, it } from 'vitest';
import { aggregateTrends, gameTrend, openingFamily, type GameTrend } from './trends';
import { metaFromPastedText, parseGame } from '../game/parse';
import type { GameReview, MoveReview } from './review';

describe('openingFamily', () => {
  it('keeps the family name', () => {
    expect(openingFamily('Sicilian Defense: Najdorf Variation')).toBe('Sicilian Defense');
    expect(openingFamily('Philidor Defense')).toBe('Philidor Defense');
    expect(openingFamily(undefined)).toBeUndefined();
  });
});

describe('gameTrend', () => {
  it('counts your errors by type, phase, and clock', () => {
    const game = parseGame(
      metaFromPastedText(
        '[White "me"]\n[Black "x"]\n[Result "0-1"]\n[TimeControl "60"]\n\n1. e4 {[%clk 0:00:59]} 1... e5 {[%clk 0:00:59]} 2. Qh5 {[%clk 0:00:05]} 2... Nc6 {[%clk 0:00:58]} 0-1',
        'me',
      ),
    );
    const review = {
      moves: [
        { ply: 1, mover: 'w', label: 'best' },
        { ply: 2, mover: 'b', label: 'blunder' },
        { ply: 3, mover: 'w', label: 'mistake' },
        { ply: 4, mover: 'b', label: 'best' },
      ] as MoveReview[],
      accuracy: { w: 80, b: 60 },
      counts: {} as GameReview['counts'],
      turningPoints: [],
      openingName: "King's Pawn Game: Wayward Queen Attack",
      complete: true,
    } as GameReview;
    const t = gameTrend(game, review);
    expect(t).toMatchObject({
      youPlay: 'white',
      outcome: 'loss',
      accuracy: 80,
      opening: "King's Pawn Game",
      mistakes: 1,
      blunders: 0,
      errorsByPhase: { opening: 1, middlegame: 0, endgame: 0 },
      errorsWithClock: 1,
      errorsInTimeTrouble: 0, // 59s left when thinking started
      errorsRushed: 0,
    });
  });
});

describe('aggregateTrends', () => {
  const row = (o: Partial<GameTrend>): GameTrend => ({
    gameId: 'g',
    youPlay: 'white',
    outcome: 'win',
    blunders: 0,
    mistakes: 0,
    inaccuracies: 0,
    errorsByPhase: { opening: 0, middlegame: 0, endgame: 0 },
    errorsInTimeTrouble: 0,
    errorsRushed: 0,
    errorsWithClock: 0,
    ...o,
  });

  it('averages per game, scores openings, and orders the timeline', () => {
    const t = aggregateTrends([
      row({ gameId: 'a', date: 2, accuracy: 80, blunders: 2, opening: 'Italian Game', outcome: 'win', errorsByPhase: { opening: 0, middlegame: 2, endgame: 0 }, errorsWithClock: 2, errorsInTimeTrouble: 1 }),
      row({ gameId: 'b', date: 1, accuracy: 60, blunders: 0, opening: 'Italian Game', outcome: 'draw', errorsWithClock: 2, errorsRushed: 1 }),
      row({ gameId: 'c', date: 3, accuracy: 70, opening: 'Sicilian Defense', outcome: 'loss' }),
    ]);
    expect(t.games).toBe(3);
    expect(t.averageAccuracy).toBeCloseTo(70);
    expect(t.blundersPerGame).toBeCloseTo(2 / 3);
    expect(t.errorsPerGameByPhase.middlegame).toBeCloseTo(2 / 3);
    expect(t.timeTroubleShare).toBeCloseTo(0.25);
    expect(t.rushedShare).toBeCloseTo(0.25);
    expect(t.record).toEqual({ wins: 1, draws: 1, losses: 1 });
    expect(t.openings[0]).toMatchObject({ opening: 'Italian Game', games: 2, wins: 1, draws: 1, score: 0.75, averageAccuracy: 70 });
    expect(t.timeline.map((r) => r.gameId)).toEqual(['b', 'a', 'c']);
  });
});
