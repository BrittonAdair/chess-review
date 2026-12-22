import { describe, expect, it } from 'vitest';
import { gamePhase, nonPawnMaterial } from './phase';

describe('gamePhase', () => {
  it('counts non-pawn material', () => {
    expect(nonPawnMaterial('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(62);
    expect(nonPawnMaterial('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')).toBe(0);
  });

  it('opening early or in book, endgame when pieces are traded, middlegame otherwise', () => {
    expect(gamePhase('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe('opening');
    // Move 18, all pieces still on: middlegame unless still in book.
    const mid = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 18';
    expect(gamePhase(mid)).toBe('middlegame');
    expect(gamePhase(mid, true)).toBe('opening');
    // Rook + bishop each: 16 points.
    expect(gamePhase('4k3/5b2/8/8/8/8/2B5/R3K2r w - - 0 40')).toBe('endgame');
    // Queens traded but every other piece still on: endgame (the queens-off definition).
    expect(gamePhase('r1b1kb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1B1KB1R w KQkq - 0 20')).toBe('endgame');
    // One queen left, lots of material: still a middlegame.
    expect(gamePhase('r1b1kb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 20')).toBe('middlegame');
  });
});
