import { describe, expect, it, vi } from 'vitest';
import type { Engine, SearchOptions, SearchResult } from '../engine/stockfish';
import { metaFromPastedText, parseGame } from '../game/parse';
import { buildLine, formatLine } from './line';
import { runPass2, selectDeepTargets, selectFullTargets } from './pass2';
import type { GameReview, MoveReview } from './review';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function review(moves: [number, 'w' | 'b', MoveReview['label']][], turningPoints: number[]): GameReview {
  return {
    moves: moves.map(([ply, mover, label]) => ({ ply, mover, label }) as MoveReview),
    turningPoints,
    accuracy: { w: undefined, b: undefined },
    counts: {} as GameReview['counts'],
    complete: true,
  };
}

describe('selectDeepTargets', () => {
  const r = review(
    [
      [1, 'w', 'best'],
      [2, 'b', 'blunder'],
      [3, 'w', 'inaccuracy'],
      [4, 'b', 'okay'],
      [5, 'w', 'mistake'],
      [6, 'b', 'mistake'],
      [7, 'w', 'blunder'],
    ],
    [2, 7],
  );

  it('picks my Inaccuracy-or-worse moves plus all turning points, as positions before the move', () => {
    expect(selectFullTargets(r, 'white')).toEqual([1, 2, 4, 6]);
    expect(selectFullTargets(r, 'black')).toEqual([1, 5, 6]);
  });

  it('looks at both sides of every costly move, mine first', () => {
    expect(selectDeepTargets(r, 'white')).toEqual([2, 2.25, 3, 3.25, 4, 4.25, 5, 5.25, 6, 6.25, 7, 7.25, 1, 1.25]);
    expect(selectDeepTargets(r, 'white', true)).toEqual([2, 2.25, 3, 3.25, 4, 4.25, 5, 5.25, 6, 6.25, 7, 7.25]);
    expect(selectDeepTargets(r, 'black', true)).toEqual([1, 1.25, 2, 2.25, 5, 5.25, 6, 6.25]);
  });
});

describe('runPass2', () => {
  const game = parseGame(metaFromPastedText('1. e4 e5 2. Nf3 Nc6'));

  it('searches only missing targets with MultiPV 3 and the given limit', async () => {
    const calls: [string, SearchOptions][] = [];
    const engine: Engine = {
      newGame: vi.fn(),
      search: vi.fn(async (fen: string, opts: SearchOptions): Promise<SearchResult> => {
        calls.push([fen, opts]);
        return { depth: 20, bestMove: 'a2a3', lines: [{ score: { kind: 'cp', cp: 10 }, pv: ['a2a3', 'a7a6'] }] };
      }),
    };
    const existing = { 0: { fen: START, depth: 20, lines: [] } };
    const res = await runPass2(game, engine, [0, 2, 3], { search: { depth: 20 }, existing });
    expect(calls.map((c) => c[0])).toEqual([game.plies[1]!.fenAfter, game.plies[2]!.fenAfter]);
    expect(calls.every((c) => c[1].multiPV === 3 && c[1].depth === 20)).toBe(true);
    expect(Object.keys(res).sort()).toEqual(['0', '2', '3']);
    expect(res[2]!.lines[0]!.pv).toEqual(['a2a3', 'a7a6']);
  });

  it('tests a claim from the other side, and skips the test when nothing is claimed', async () => {
    const g = parseGame(metaFromPastedText('1. e4 d5 2. Nc3'));
    const search = vi.fn(async (fen: string): Promise<SearchResult> => ({ depth: 18, bestMove: null, lines: [{ score: { kind: 'cp', cp: 0 }, pv: fen.includes(' w ') ? ['e4d5', 'g8f6'] : ['g8f6'] }] }));
    const res = await runPass2(g, { newGame: vi.fn(), search }, [2, 2.25, 1, 1.25], { search: { depth: 20 }, full: [2] });
    expect(search).toHaveBeenCalledTimes(3); // both positions, and the one after exd5; nothing after ...Nf6
    expect(res[2.25]!.fen).toContain('3P4');
    expect(res[1.25]!.lines).toEqual([]);
  });

  it('passes a movetime limit through', async () => {
    const search = vi.fn(async (): Promise<SearchResult> => ({ depth: 15, bestMove: null, lines: [] }));
    await runPass2(game, { newGame: vi.fn(), search }, [1], { search: { movetime: 2000 } });
    expect(search).toHaveBeenCalledWith(game.plies[0]!.fenAfter, { movetime: 2000, multiPV: 3 }, undefined);
  });
});

describe('buildLine', () => {
  it('plays a PV into SAN and FENs', () => {
    const line = buildLine(START, ['e2e4', 'e7e5', 'g1f3']);
    expect(line.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(formatLine(line)).toBe('1. e4 e5 2. Nf3');
    expect(line.moves[2]!.fenAfter).toMatch(/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/5N2/);
  });

  it('starts with "..." when Black moves first', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(formatLine(buildLine(fen, ['c7c5', 'g1f3']))).toBe('1... c5 2. Nf3');
  });

  it('stops at an illegal move and respects the length cap', () => {
    expect(buildLine(START, ['e2e4', 'e2e4', 'd2d4']).moves).toHaveLength(1);
    expect(buildLine(START, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3'], 3).moves).toHaveLength(3);
  });

  it('handles promotions', () => {
    expect(buildLine('7k/P7/8/8/8/8/8/K7 w - - 0 1', ['a7a8q']).moves[0]!.san).toBe('a8=Q+');
  });
});
