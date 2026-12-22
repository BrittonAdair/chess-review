import { describe, expect, it } from 'vitest';
import { applyBoardMove, exploreFen, isPromotion, legalTargets, tryMove, tryUci, type ExploreState } from './explore';
import { metaFromPastedText, parseGame } from './parse';

const game = parseGame(metaFromPastedText('1. e4 e5 2. Nf3 Nc6'));
const START = game.startFen;

describe('tryMove', () => {
  it('plays legal moves (including non-promotions) and rejects illegal ones', () => {
    expect(tryMove(START, 'e2', 'e4')).toMatchObject({ san: 'e4', uci: 'e2e4', color: 'w', moveNumber: 1 });
    expect(tryMove(START, 'e2', 'e5')).toBeNull();
    expect(tryMove(START, 'e7', 'e5')).toBeNull(); // not Black's turn
  });

  it('promotes to the chosen piece, queen by default', () => {
    const fen = '7k/P7/8/8/8/8/8/K7 w - - 0 1';
    expect(isPromotion(fen, 'a7', 'a8')).toBe(true);
    expect(isPromotion(fen, 'a1', 'a2')).toBe(false);
    expect(tryMove(fen, 'a7', 'a8')?.san).toBe('a8=Q+');
    expect(tryMove(fen, 'a7', 'a8', 'n')?.san).toBe('a8=N');
    expect(tryUci(fen, 'a7a8r')?.uci).toBe('a7a8r');
  });

  it('lists legal targets with captures', () => {
    const fen = game.plies[2]!.fenAfter; // after 2. Nf3: Black to move
    expect(legalTargets(fen, 'b8').map((t) => t.to).sort()).toEqual(['a6', 'c6']);
    expect(legalTargets(fen, 'f3')).toEqual([]); // White piece, Black to move
  });
});

describe('applyBoardMove', () => {
  it("playing the game's own next move just advances the game", () => {
    const m = tryMove(START, 'e2', 'e4')!;
    expect(applyBoardMove(game, { explore: null, index: 0 }, m)).toEqual({ explore: null, index: 1 });
  });

  it('a different move starts a side line from the current position', () => {
    const m = tryMove(START, 'd2', 'd4')!;
    const nav = applyBoardMove(game, { explore: null, index: 0 }, m);
    expect(nav.explore).toEqual({ baseIndex: 0, returnIndex: 0, moves: [m], cursor: 1 });
    expect(exploreFen(game, nav.explore!)).toBe(m.fenAfter);
  });

  it('extends, follows, or rewrites the side line', () => {
    const d4 = tryMove(START, 'd2', 'd4')!;
    const d5 = tryMove(d4.fenAfter, 'd7', 'd5')!;
    const nf6 = tryMove(d4.fenAfter, 'g8', 'f6')!;
    let ex: ExploreState = { baseIndex: 0, returnIndex: 0, moves: [d4, d5], cursor: 1 };
    // Replaying the line's next move just advances the cursor.
    expect(applyBoardMove(game, { explore: ex, index: 0 }, d5).explore).toMatchObject({ moves: [d4, d5], cursor: 2 });
    // A different move replaces everything after the cursor.
    ex = applyBoardMove(game, { explore: ex, index: 0 }, nf6).explore!;
    expect(ex.moves.map((m) => m.san)).toEqual(['d4', 'Nf6']);
    expect(ex.cursor).toBe(2);
  });

  it('shows the branch position at cursor 0', () => {
    const ex: ExploreState = { baseIndex: 2, returnIndex: 2, moves: [], cursor: 0 };
    expect(exploreFen(game, ex)).toBe(game.plies[1]!.fenAfter);
  });
});
