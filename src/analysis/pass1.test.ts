import { describe, expect, it, vi } from 'vitest';
import type { Engine, SearchOptions, SearchResult } from '../engine/stockfish';
import { metaFromPastedText, parseGame } from '../game/parse';
import { runPass1, terminalEval } from './pass1';

// Fool's mate: 4 plies, final position is checkmate.
const FOOLS_MATE = parseGame(metaFromPastedText('1. f3 e5 2. g4 Qh4#'));

function fakeEngine() {
  const calls: { fen: string; opts: SearchOptions }[] = [];
  const engine: Engine = {
    newGame: vi.fn(),
    search: vi.fn(async (fen: string, opts: SearchOptions): Promise<SearchResult> => {
      calls.push({ fen, opts });
      return { depth: opts.depth ?? 0, bestMove: 'a2a3', lines: [{ score: { kind: 'cp', cp: calls.length }, pv: ['a2a3'] }] };
    }),
  };
  return { engine, calls };
}

describe('runPass1', () => {
  it('evaluates every position with MultiPV 2 and skips the engine for checkmate', async () => {
    const { engine, calls } = fakeEngine();
    const progress: number[] = [];
    const res = await runPass1(FOOLS_MATE, engine, { depth: 14, onProgress: (_i, _r, done) => progress.push(done) });

    expect(res).toHaveLength(5);
    expect(calls).toHaveLength(4); // positions 0..3; position 4 is mate
    expect(calls.every((c) => c.opts.multiPV === 2 && c.opts.depth === 14)).toBe(true);
    expect(res[4]!.lines[0]!.score).toEqual({ kind: 'mate', moves: 0, winner: 'b' });
    expect(progress).toEqual([1, 2, 3, 4, 5]);
  });

  it('resumes by skipping positions that already have results', async () => {
    const { engine, calls } = fakeEngine();
    const first = await runPass1(FOOLS_MATE, engine, { depth: 12 });
    const partial = [first[0], first[1], undefined, undefined, undefined];
    calls.length = 0;
    await runPass1(FOOLS_MATE, engine, { depth: 12, existing: partial });
    expect(calls.map((c) => c.fen)).toEqual([FOOLS_MATE.plies[1]!.fenAfter, FOOLS_MATE.plies[2]!.fenAfter]);
  });

  it('stops when the signal is aborted', async () => {
    const { engine } = fakeEngine();
    const ac = new AbortController();
    ac.abort();
    await expect(runPass1(FOOLS_MATE, engine, { depth: 12, signal: ac.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('terminalEval', () => {
  it('scores stalemate and insufficient material as 0', () => {
    expect(terminalEval('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')?.lines[0]?.score).toEqual({ kind: 'cp', cp: 0 });
    expect(terminalEval('8/8/8/8/8/8/8/K6k w - - 0 1')?.lines[0]?.score).toEqual({ kind: 'cp', cp: 0 });
  });

  it('returns null for normal positions', () => {
    expect(terminalEval('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBeNull();
  });
});
