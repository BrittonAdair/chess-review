import { describe, expect, it } from 'vitest';
import { metaFromPastedText, parseGame } from '../game/parse';
import type { Ply } from '../game/types';
import { moveFacts } from './moveFacts';
import { loadOpeningBook, makeOpeningBook, type OpeningBook } from './openings';
import { reviewGame, turningPoints, type MoveReview } from './review';
import type { PositionEval, Score } from './score';

const noBook: OpeningBook = { has: () => false, name: () => undefined };
const cp = (v: number): Score => ({ kind: 'cp', cp: v });
const pe = (fen: string, lines: [Score, string][]): PositionEval => ({
  fen,
  depth: 14,
  lines: lines.map(([score, move]) => ({ score, pv: [move] })),
});

function onlyPly(pgn: string, fen?: string): Ply {
  const text = fen ? `[SetUp "1"]\n[FEN "${fen}"]\n\n${pgn}` : pgn;
  return parseGame(metaFromPastedText(text)).plies[0]!;
}

describe('moveFacts', () => {
  it('detects capturing an undefended piece', () => {
    const ply = onlyPly('1. Qxd5', '4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1');
    expect(moveFacts(ply, pe(ply.fenBefore, [[cp(0), 'd1d5']]), noBook).capturedUndefended).toBe(true);
  });

  it('a defended capture is not "undefended"', () => {
    const ply = onlyPly('1. Qxd5', '4k3/8/4p3/3n4/8/8/8/3QK3 w - - 0 1');
    const f = moveFacts(ply, pe(ply.fenBefore, [[cp(0), 'd1d5']]), noBook);
    expect(f.capturedUndefended).toBe(false);
    expect(f.isEngineTop).toBe(true);
  });

  it('detects check, forced moves and mate', () => {
    // Black king on h8 in check from the a8 rook; g7 and g8 are covered, so Kh7 is the only move.
    const ply = onlyPly('1... Kh7', 'R6k/8/5K2/8/8/8/8/8 b - - 0 1');
    const f = moveFacts(ply, pe(ply.fenBefore, [[cp(-900), 'h8g8']]), noBook);
    expect(f.inCheckBefore).toBe(true);
    expect(f.legalMoves).toBe(1);
    expect(f.isEngineTop).toBe(false);

    const mateMove = onlyPly('1. Ra8#', '7k/8/6K1/8/8/8/8/R7 w - - 0 1');
    expect(moveFacts(mateMove, pe(mateMove.fenBefore, [[cp(0), 'a1a8']]), noBook).deliversMate).toBe(true);
  });

  it('detects queen promotion', () => {
    const ply = onlyPly('1. a8=Q+', '7k/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(ply.uci).toBe('a7a8q');
    expect(moveFacts(ply, pe(ply.fenBefore, [[cp(900), 'a7a8q']]), noBook).isQueenPromotion).toBe(true);
  });
});

describe('opening book', () => {
  it('matches positions by FEN, ignoring move counters', () => {
    const book = makeOpeningBook({
      names: ['Test Opening'],
      positions: { 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -': 0 },
    });
    expect(book.has('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(true);
    expect(book.name('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 5 9')).toBe('Test Opening');
    expect(book.has('8/8/8/8/8/8/8/K6k w - - 0 1')).toBe(false);
  });

  it('the real lichess book knows main lines and not nonsense', async () => {
    const book = await loadOpeningBook();
    const najdorf = parseGame(metaFromPastedText('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4'));
    const last = (i: number) => najdorf.plies[i]!.fenAfter;
    expect(book.has(last(0))).toBe(true);
    expect(book.name(last(9))).toMatch(/Sicilian Defense: Najdorf/);
    const junk = parseGame(metaFromPastedText('1. h4 h5 2. Rh3 Rh6 3. Ra3 Ra6'));
    expect(book.has(junk.plies[5]!.fenAfter)).toBe(false);
  });
});

describe('reviewGame', () => {
  // 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#
  const game = parseGame(metaFromPastedText('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#'));
  const fens = [game.startFen, ...game.plies.map((p) => p.fenAfter)];
  const top = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g7g6', 'h5f7', ''];
  const scores = [30, 30, 20, 40, 30, 60, 10000, 10000];
  const evals: PositionEval[] = fens.map((fen, i) => {
    const s: Score = i === 6 ? { kind: 'mate', moves: 1, winner: 'w' } : i === 7 ? { kind: 'mate', moves: 0, winner: 'w' } : cp(scores[i]!);
    return pe(fen, [[s, top[i]!]]);
  });

  it('classifies every move and summarizes', () => {
    const r = reviewGame(game, evals, noBook);
    expect(r.complete).toBe(true);
    expect(r.moves.map((m) => m?.label)).toEqual(['best', 'best', 'best', 'best', 'best', 'blunder', 'best']);
    expect(r.counts.b.blunder).toBe(1);
    expect(r.counts.w.best).toBe(4);
    expect(r.accuracy.w).toBeGreaterThan(95);
    expect(r.accuracy.b).toBeLessThan(80);
    expect(r.turningPoints).toEqual([6]); // only the blunder swings >= 0.10
  });

  it('counts engine top moves as zero loss for accuracy even if the eval dips after', () => {
    // 1. e4 is the top move but the eval drops from +0.30 to 0.00 (depth noise).
    const dipped = evals.map((e, i) => (i === 1 ? pe(e.fen, [[cp(0), top[1]!]]) : e));
    const r = reviewGame(game, dipped, noBook);
    expect(r.moves[0]?.label).toBe('best');
    expect(r.moves[0]?.pointLoss).toBeGreaterThan(0.02);
    expect(r.moves[0]?.accuracy).toBeCloseTo(99.99, 2);
  });

  it('handles partial analysis', () => {
    const partial = [...evals.slice(0, 3), undefined, undefined, undefined, undefined, undefined];
    const r = reviewGame(game, partial, noBook);
    expect(r.complete).toBe(false);
    expect(r.moves.filter(Boolean)).toHaveLength(2);
    expect(r.accuracy.b).toBeDefined();
  });

  it('labels book moves as Theory and records the opening name', () => {
    const book: OpeningBook = {
      has: (fen) => fen === fens[1] || fen === fens[2],
      name: (fen) => (fen === fens[2] ? "King's Pawn Game" : ''),
    };
    const r = reviewGame(game, evals, book);
    expect(r.moves[0]?.label).toBe('theory');
    expect(r.moves[1]?.label).toBe('theory');
    expect(r.openingName).toBe("King's Pawn Game");
  });
});

describe('turningPoints', () => {
  const m = (ply: number, swing: number) => ({ ply, swing }) as MoveReview;
  it('keeps the 5 largest swings >= 0.10, in game order', () => {
    const moves = [m(1, 0.05), m(2, 0.3), m(3, 0.11), m(4, 0.5), m(5, 0.2), m(6, 0.12), m(7, 0.4), undefined, m(9, 0.09)];
    expect(turningPoints(moves)).toEqual([2, 4, 5, 6, 7]);
  });
});
