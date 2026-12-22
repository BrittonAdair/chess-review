import { describe, expect, it } from 'vitest';
import type { MoveEvaluation } from './evaluateMove';
import { metaFromPastedText, parseGame } from '../game/parse';
import type { OpeningBook } from './openings';
import {
  colorOf,
  gradeAttempt,
  orderPuzzles,
  puzzlesFromGame,
  recordAttempt,
  selectTrainingGames,
  type Puzzle,
} from './puzzles';
import { reviewGame } from './review';
import type { PositionEval, Score } from './score';

// You are Black and play 3...Nf6?? (a blunder: 4. Qxf7#).
const game = parseGame(metaFromPastedText('[White "them"]\n[Black "me"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#', 'me'));
const fens = [game.startFen, ...game.plies.map((p) => p.fenAfter)];
const cp = (v: number): Score => ({ kind: 'cp', cp: v });
const top = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g7g6', 'h5f7', ''];
const evals: PositionEval[] = fens.map((fen, i) => ({
  fen,
  depth: 14,
  lines: [
    {
      score: i === 6 ? { kind: 'mate', moves: 1, winner: 'w' } : i === 7 ? { kind: 'mate', moves: 0, winner: 'w' } : cp([30, 30, 20, 40, 30, 60][i]!),
      pv: [top[i]!, 'h5f3'],
    },
  ],
}));
const noBook: OpeningBook = { has: () => false, name: () => undefined };
const review = reviewGame(game, evals, noBook);

describe('puzzlesFromGame', () => {
  it('makes a puzzle from the position before each of your mistakes and blunders', () => {
    const puzzles = puzzlesFromGame(game, review, evals, {});
    expect(puzzles).toHaveLength(1);
    expect(puzzles[0]).toMatchObject({
      ply: 6,
      fen: game.plies[5]!.fenBefore,
      youPlay: 'black',
      played: { san: 'Nf6', label: 'blunder' },
      best: { san: 'g6', uci: 'g7g6' },
      opponent: 'them',
    });
  });

  it('prefers the deep analysis for the solution', () => {
    const deep = { 5: { fen: fens[5]!, depth: 20, lines: [{ score: cp(50), pv: ['d8e7'] }] } };
    expect(puzzlesFromGame(game, review, evals, deep)[0]!.best.san).toBe('Qe7');
  });
});

describe('orderPuzzles', () => {
  const p = (id: string, date: number): Puzzle => ({ id, date, ply: 1 }) as Puzzle;
  it('puts unseen first (newest game first), then missed, then solved (oldest seen first)', () => {
    const puzzles = [p('a', 1), p('b', 3), p('c', 2), p('d', 4), p('e', 5)];
    const progress = {
      a: { attempts: 1, solved: true, lastSeen: 50 },
      b: { attempts: 2, solved: false, lastSeen: 10 },
      e: { attempts: 1, solved: true, lastSeen: 20 },
    };
    expect(orderPuzzles(puzzles, progress).map((x) => x.id)).toEqual(['d', 'c', 'b', 'e', 'a']);
  });
});

describe('grading', () => {
  const e = (classification: string): MoveEvaluation => ({ legal: true, classification }) as MoveEvaluation;
  it('Excellent or better solves it, Okay is close, worse is wrong', () => {
    expect(gradeAttempt(e('best'))).toBe('solved');
    expect(gradeAttempt(e('excellent'))).toBe('solved');
    expect(gradeAttempt(e('brilliant'))).toBe('solved');
    expect(gradeAttempt(e('okay'))).toBe('close');
    expect(gradeAttempt(e('mistake'))).toBe('wrong');
    expect(gradeAttempt({ legal: false, move: 'x', error: 'x', legalMoves: [] })).toBe('illegal');
  });

  it('records attempts and keeps a puzzle solved once solved', () => {
    let pr = recordAttempt({}, 'g:6', 'wrong', 1);
    expect(pr['g:6']).toEqual({ attempts: 1, solved: false, lastSeen: 1 });
    pr = recordAttempt(pr, 'g:6', 'solved', 2);
    pr = recordAttempt(pr, 'g:6', 'wrong', 3);
    expect(pr['g:6']).toEqual({ attempts: 3, solved: true, lastSeen: 3 });
  });
});

describe('your games only', () => {
  it("skips other players' games and keeps your most recent ones", () => {
    const mk = (white: string, black: string, date: number) =>
      ({ game: { ...game, meta: { ...game.meta, id: `${white}-${date}`, white: { name: white }, black: { name: black }, date } } });
    const games = [mk('MagnusCarlsen', 'Hikaru', 5), mk('Nitro2496', 'x', 1), mk('y', 'nitro2496', 3), mk('z', 'nitro2496', 2)];
    expect(selectTrainingGames(games, ['nitro2496'], 'all').map((g) => g.game.meta.id)).toEqual(['y-3', 'z-2', 'Nitro2496-1']);
    expect(selectTrainingGames(games, ['nitro2496'], 20)).toHaveLength(3);
    expect(colorOf(games[1]!.game.meta, ['nitro2496'])).toBe('white');
    expect(colorOf(games[0]!.game.meta, ['nitro2496'])).toBeUndefined();
  });

  it('uses the side you played, not the side of whoever was loaded', () => {
    // Loaded as "me" (Black), but you were White: your moves had no mistakes here.
    expect(puzzlesFromGame(game, review, evals, {}, 'white')).toEqual([]);
  });
});
