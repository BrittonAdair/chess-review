import { describe, expect, it } from 'vitest';
import { parseBestMove, parseInfoLine, sideToMove, toWhiteScore } from './uci';

describe('parseInfoLine', () => {
  it('parses a MultiPV line with a cp score and PV', () => {
    const info = parseInfoLine(
      'info depth 14 seldepth 19 multipv 2 score cp -35 nodes 91234 nps 812000 hashfull 12 time 112 pv e7e5 g1f3 b8c6',
    );
    expect(info).toEqual({
      depth: 14,
      multipv: 2,
      score: { kind: 'cp', value: -35 },
      bound: undefined,
      pv: ['e7e5', 'g1f3', 'b8c6'],
    });
  });

  it('parses mate scores and bounds', () => {
    expect(parseInfoLine('info depth 20 score mate -3 pv h7h6')?.score).toEqual({ kind: 'mate', value: -3 });
    expect(parseInfoLine('info depth 9 multipv 1 score cp 51 upperbound nodes 10 pv d2d4')?.bound).toBe('upper');
    expect(parseInfoLine('info depth 9 score cp 51 lowerbound pv d2d4')?.bound).toBe('lower');
  });

  it('defaults multipv to 1 and ignores lines without a score', () => {
    expect(parseInfoLine('info depth 3 score cp 10 pv e2e4')?.multipv).toBe(1);
    expect(parseInfoLine('info depth 5 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation using nn-xyz.nnue')).toBeNull();
    expect(parseInfoLine('readyok')).toBeNull();
  });
});

describe('parseBestMove', () => {
  it('handles moves, (none) and other lines', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('bestmove e7e8q')).toBe('e7e8q');
    expect(parseBestMove('bestmove (none)')).toBeNull();
    expect(parseBestMove('info depth 1')).toBeUndefined();
  });
});

describe('toWhiteScore', () => {
  it('keeps cp for White to move and flips it for Black to move', () => {
    expect(toWhiteScore({ kind: 'cp', value: 120 }, 'w')).toEqual({ kind: 'cp', cp: 120 });
    expect(toWhiteScore({ kind: 'cp', value: 120 }, 'b')).toEqual({ kind: 'cp', cp: -120 });
    expect(toWhiteScore({ kind: 'cp', value: 0 }, 'b')).toEqual({ kind: 'cp', cp: 0 });
  });

  it('assigns the mate winner correctly', () => {
    // Side to move mates.
    expect(toWhiteScore({ kind: 'mate', value: 2 }, 'w')).toEqual({ kind: 'mate', moves: 2, winner: 'w' });
    expect(toWhiteScore({ kind: 'mate', value: 2 }, 'b')).toEqual({ kind: 'mate', moves: 2, winner: 'b' });
    // Side to move gets mated.
    expect(toWhiteScore({ kind: 'mate', value: -1 }, 'w')).toEqual({ kind: 'mate', moves: 1, winner: 'b' });
    expect(toWhiteScore({ kind: 'mate', value: -4 }, 'b')).toEqual({ kind: 'mate', moves: 4, winner: 'w' });
    expect(toWhiteScore({ kind: 'mate', value: 0 }, 'w')).toEqual({ kind: 'mate', moves: 0, winner: 'b' });
  });
});

describe('sideToMove', () => {
  it('reads the FEN active color', () => {
    expect(sideToMove('8/8/8/8/8/8/8/K6k b - - 0 1')).toBe('b');
    expect(sideToMove('8/8/8/8/8/8/8/K6k w - - 0 1')).toBe('w');
  });
});
