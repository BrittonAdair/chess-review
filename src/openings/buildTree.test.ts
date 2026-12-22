import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { makeOpeningBook } from '../analysis/openings';
import type { Score } from '../analysis/score';
import { buildCourse, checkCourse, chooseMyMove, pawnsFor, selectOpponentMoves, type Explorer, type ExplorerResult } from './buildTree';
import type { BuildSettings, CourseNode } from './types';

const SETTINGS: BuildSettings = {
  myRating: [1000, 1200],
  strongBand: [1800, 2000, 2200],
  speeds: ['blitz', 'rapid'],
  minOpponentShare: 0.05,
  opponentCoverage: 0.85,
  minGames: 200,
  maxPlies: 4,
  minReach: 0.02,
  minCandidateShare: 0.1,
  depth: 20,
  tieMargin: 0.2,
  maxLoss: 0.5,
  mistakeMinShare: 0.03,
  mistakeSwing: 1.0,
  mistakePriorityScore: 0.45,
  refutationPlies: [3, 6],
};

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const fenAfter = (...sans: string[]) => {
  const c = new Chess();
  for (const s of sans) c.move(s);
  return c.fen();
};
const moves = (fen: string, list: [string, number, number?][]): ExplorerResult => {
  const res: ExplorerResult = { white: 0, draws: 0, black: 0, moves: [] };
  for (const [san, n, whiteShare = 0.5] of list) {
    const m = new Chess(fen).move(san);
    const w = Math.round(n * whiteShare);
    res.moves.push({ uci: m.lan, san: m.san, white: w, draws: 0, black: n - w });
    res.white += w;
    res.black += n - w;
  }
  return res;
};
const EMPTY: ExplorerResult = { white: 0, draws: 0, black: 0, moves: [] };

const D4 = fenAfter('d4');
const D4NF6 = fenAfter('d4', 'Nf6');
const E4_BLUNDER = fenAfter('d4', 'Nf6', 'e4');
const CASTLE_POS = fenAfter('d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3');

const explorer: Explorer = {
  async lichess(fen, ratings) {
    const strong = ratings.includes(1800);
    if (strong && key(fen) === key(D4)) return moves(D4, [['d5', 5000], ['Nf6', 3000], ['e6', 1500]]);
    if (strong && key(fen) === key(CASTLE_POS)) {
      // Lichess writes castling as king-takes-rook.
      return {
        white: 600,
        draws: 0,
        black: 400,
        moves: [{ uci: 'e8h8', san: 'O-O', white: 600, draws: 0, black: 400 }],
      };
    }
    if (!strong && key(fen) === key(D4NF6)) {
      // White scores only 30% after the blunder 2.e4.
      return moves(D4NF6, [['c4', 6000], ['Nf3', 2500], ['Bf4', 800], ['e4', 400, 0.3]]);
    }
    return EMPTY;
  },
  async masters() {
    return EMPTY;
  },
};

const engine = {
  async evaluate(fen: string): Promise<{ score: Score; pv: string[] }> {
    if (key(fen) === key(E4_BLUNDER)) return { score: { kind: 'cp', cp: -150 }, pv: ['f6e4', 'b1c3', 'e4c3', 'b2c3'] };
    const first = new Chess(fen).moves({ verbose: true })[0]!.lan;
    return { score: { kind: 'cp', cp: 20 }, pv: [first] };
  },
};

const find = (n: CourseNode, sans: string[]): CourseNode | undefined => {
  let cur: CourseNode | undefined = n;
  for (const s of sans) cur = cur?.children.find((c) => c.san === s);
  return cur;
};

describe('buildCourse', () => {
  const build = () =>
    buildCourse({
      course: { id: 'kid', name: 'KID', side: 'black', startMoves: ['d4'], setupMoves: ['Nf6', 'g6'] },
      settings: SETTINGS,
      explorer,
      engine,
      book: makeOpeningBook({ names: [], positions: {} }),
    });

  it('plays the start moves, then setup moves within the eval limit', async () => {
    const c = await build();
    const afterD4 = find(c.root, ['d4'])!;
    expect(afterD4.choice?.reason).toBe('setup');
    expect(afterD4.children.map((x) => x.san)).toEqual(['Nf6']);
    expect(find(c.root, ['d4', 'Nf6', 'c4'])!.children.map((x) => x.san)).toEqual(['g6']);
  });

  it('includes opponent moves by popularity until 85% coverage, plus punishable mistakes', async () => {
    const c = await build();
    const opp = find(c.root, ['d4', 'Nf6'])!;
    expect(opp.children.map((x) => x.san)).toEqual(['c4', 'Nf3', 'e4']); // Bf4 is past the coverage line
    const e4 = opp.children.find((x) => x.san === 'e4')!;
    expect(e4.isMistake).toBe(true);
    expect(e4.mistake).toMatchObject({ swing: 1.7, moverScore: 0.3, priority: true });
    expect(e4.mistake!.refutation.san).toEqual(['Nxe4', 'Nc3', 'Nxc3', 'bxc3']);
    expect(e4.children).toEqual([]); // under 5%: kept as a punish branch, not expanded
    expect(opp.children[0]!.isMainLine).toBe(true);
    expect(opp.children[0]!.freq).toBeCloseTo(6000 / 9700);
  });

  it('records how often each line is reached and stops lines below minReach', async () => {
    const c = await build();
    const opp = find(c.root, ['d4', 'Nf6'])!;
    expect(opp.children[0]!.reach).toBeCloseTo(6000 / 9700, 3);
    expect(find(c.root, ['d4', 'Nf6', 'c4', 'g6'])!.reach).toBeCloseTo(6000 / 9700, 3);
    // With a 30% cutoff only 2.c4 (62%) is expanded; 2.Nf3 (26%) stops before my reply.
    const strict = await buildCourse({
      course: { id: 'kid', name: 'KID', side: 'black', startMoves: ['d4'], setupMoves: ['Nf6', 'g6'] },
      settings: { ...SETTINGS, minReach: 0.3 },
      explorer,
      engine,
      book: makeOpeningBook({ names: [], positions: {} }),
    });
    expect(find(strict.root, ['d4', 'Nf6', 'c4'])!.children.length).toBe(1);
    expect(find(strict.root, ['d4', 'Nf6', 'Nf3'])!.children.length).toBe(0);
  });

  it('counts cards and passes the checks except the size check for a tiny tree', async () => {
    const c = await build();
    expect(c.stats).toMatchObject({ myMoveCards: 3, mistakes: 1, maxPly: 4 });
    expect(checkCourse(c)).toEqual(['my-move cards: 3 (expected 50 to 300)']);
  });
});

describe('castling from the explorer', () => {
  it("accepts Lichess's king-takes-rook castling notation", async () => {
    const c = await buildCourse({
      course: { id: 'x', name: 'x', side: 'black', startFen: CASTLE_POS },
      settings: { ...SETTINGS, maxPlies: 1 },
      explorer,
      engine,
      book: makeOpeningBook({ names: [], positions: {} }),
    });
    const pick = c.root.choice!;
    expect(pick.candidates.map((x) => x.san)).toEqual(['O-O']);
    expect(c.root.children[0]).toMatchObject({ san: 'O-O', uci: 'e8g8' });
  });
});

describe('rules', () => {
  it('selects opponent moves with at least 5% until 85% coverage', () => {
    const m = (n: number) => ({ white: n, draws: 0, black: 0 });
    expect(selectOpponentMoves([m(50), m(30), m(10), m(10)], 100, 0.05, 0.85).length).toBe(3);
    expect(selectOpponentMoves([m(80), m(4), m(16)], 100, 0.05, 0.85).length).toBe(2);
  });

  it('picks the best candidate, prefers the popular one in a near-tie, and never drops more than 0.5', () => {
    const top = { san: 'Nf6', uci: 'g8f6', pawns: 0.3 };
    const c = (san: string, share: number, pawns: number, setup = false) => ({ san, uci: san, share, pawns, setup });
    expect(chooseMyMove([c('d5', 0.5, 0.25), c('e6', 0.2, 0.3)], top, SETTINGS).move.san).toBe('d5'); // near-tie, more popular
    expect(chooseMyMove([c('d5', 0.5, 0.0), c('e6', 0.2, 0.3)], top, SETTINGS).move.san).toBe('e6'); // clearly better
    expect(chooseMyMove([c('f5', 0.6, -0.4)], top, SETTINGS)).toMatchObject({ move: { san: 'Nf6' }, reason: 'engine' });
    expect(chooseMyMove([c('d5', 0.5, 0.3), c('g6', 0, 0.0, true)], top, SETTINGS).reason).toBe('setup');
    expect(chooseMyMove([c('d5', 0.5, 0.3), c('g6', 0, -0.4, true)], top, SETTINGS).move.san).toBe('d5'); // setup too weak
  });

  it('converts scores to pawns for a side, mates as about 100', () => {
    expect(pawnsFor({ kind: 'cp', cp: 150 }, 'b')).toBe(-1.5);
    expect(pawnsFor({ kind: 'mate', moves: 2, winner: 'b' }, 'b')).toBeCloseTo(99.8);
  });
});
