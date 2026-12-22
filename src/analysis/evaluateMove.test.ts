import { describe, expect, it, vi } from 'vitest';
import type { Engine, SearchOptions, SearchResult } from '../engine/stockfish';
import { evaluateMove } from './evaluateMove';

// After 1. e4 e5 2. Qh5 Nc6 3. Bc4: Black to move. Nf6?? allows Qxf7#; g6 is the engine's move.
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';

function fakeEngine(): Engine {
  return {
    newGame: vi.fn(),
    search: vi.fn(async (fen: string, _opts: SearchOptions): Promise<SearchResult> => {
      if (fen === FEN) return { depth: 18, bestMove: 'g7g6', lines: [{ score: { kind: 'cp', cp: 40 }, pv: ['g7g6', 'h5f3'] }] };
      // Any position after a Black move: pretend White mates in 1 after Nf6, else roughly equal.
      if (fen.startsWith('r1bqkb1r/pppp1ppp/2n2n2')) {
        return { depth: 18, bestMove: 'h5f7', lines: [{ score: { kind: 'mate', moves: 1, winner: 'w' }, pv: ['h5f7'] }] };
      }
      return { depth: 18, bestMove: 'h5f3', lines: [{ score: { kind: 'cp', cp: 45 }, pv: ['h5f3', 'g8f6'] }] };
    }),
  };
}

describe('evaluateMove', () => {
  it('rates a blunder with the engine line it allows', async () => {
    const r = await evaluateMove(fakeEngine(), FEN, 'Nf6');
    expect(r.legal).toBe(true);
    if (!r.legal) return;
    expect(r).toMatchObject({
      move: 'Nf6',
      uci: 'g8f6',
      mover: 'black',
      classification: 'blunder',
      moverWinChanceAfter: 0,
      engineEvalAfter: 'M1',
      engineLineAfterMove: '4. Qxf7#',
      lineUci: ['g8f6', 'h5f7'],
    });
    expect(r.engineBest).toMatchObject({ san: 'g6', line: '3... g6 4. Qf3' });
  });

  it('recognizes the engine top move', async () => {
    const r = await evaluateMove(fakeEngine(), FEN, 'g6');
    expect(r.legal && r.classification).toBe('best');
  });

  it('rejects illegal or malformed moves with the legal alternatives', async () => {
    const engine = fakeEngine();
    const r = await evaluateMove(engine, FEN, 'Bb5');
    expect(r.legal).toBe(false);
    if (r.legal) return;
    expect(r.error).toMatch(/not a legal move/);
    expect(r.legalMoves).toContain('g6');
    expect(engine.search).not.toHaveBeenCalled();
    expect((await evaluateMove(engine, FEN, 'rm -rf /')).legal).toBe(false);
  });
});
