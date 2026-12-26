import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { Ply } from '../game/types';
import { classifyMove, type MoveFacts } from './classify';
import { sacrificeFact } from './coach/facts';
import { isSacrifice, isTrapped, isUnsafe, unsafePieces } from './sacrifice';

function play(fen: string, san: string) {
  const pre = new Chess(fen);
  const post = new Chess(fen);
  const move = post.move(san);
  return isSacrifice(pre, post, move);
}

describe('piece safety', () => {
  it('a piece attacked by a cheaper piece is unsafe, even if defended', () => {
    const c = new Chess('6k1/8/4p3/3Q4/8/8/8/3R2K1 b - - 0 1'); // Qd5 hit by the e6 pawn, defended by Rd1
    expect(isUnsafe(c, { square: 'd5', type: 'q', color: 'w' })).toBe(true);
  });

  it('more attackers than defenders is unsafe; enough defenders is safe', () => {
    const hanging = new Chess('3r2k1/8/8/3N4/8/8/8/6K1 w - - 0 1'); // Nd5 hit by Rd8 and undefended
    expect(isUnsafe(hanging, { square: 'd5', type: 'n', color: 'w' })).toBe(true); // 1 attacker, 0 defenders
    const defended = new Chess('3r2k1/8/8/3N4/4P3/8/8/6K1 w - - 0 1'); // e4 pawn defends
    expect(isUnsafe(defended, { square: 'd5', type: 'n', color: 'w' })).toBe(false);
  });

  it('ignores pawns and the king, and pieces worth no more than what was captured', () => {
    const c = new Chess('6k1/8/4p3/3Q4/8/8/8/6K1 b - - 0 1');
    expect(unsafePieces(c, 'w').map((p) => p.square)).toEqual(['d5']);
    expect(unsafePieces(c, 'w', 9)).toEqual([]);
  });

  it('detects a trapped piece', () => {
    // White bishop on h7 boxed in by g6/g8 control: every square it can reach is covered.
    const c = new Chess('5rk1/5p2/6p1/8/8/8/8/6K1 w - - 0 1');
    c.put({ type: 'b', color: 'w' }, 'h7');
    expect(isTrapped(c, { square: 'h7', type: 'b', color: 'w' })).toBe(true);
  });
});

describe('isSacrifice', () => {
  it('quiet moves and retreats to safety are not sacrifices', () => {
    expect(play('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e4')).toBe(false);
    // Bg5 is hit by the h6 pawn; retreating it is just moving to safety.
    expect(play('rn1qkbnr/ppp1ppp1/7p/3p2B1/3P4/8/PPP1PPPP/RN1QKBNR w KQkq - 0 4', 'Bf4')).toBe(false);
  });

  it('leaving the queen where a pawn can take it is a sacrifice', () => {
    expect(play('6k1/5ppp/4p3/8/8/8/5PPP/3Q2K1 w - - 0 1', 'Qd5')).toBe(true);
  });

  it("Morphy's 16. Qb8+ (the Opera Game) is a queen sacrifice", () => {
    expect(play('1n1rkb1r/p4ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16', 'Qb8+')).toBe(true);
  });
});

describe('Brilliant in the classifier', () => {
  const facts = (o: Partial<MoveFacts> = {}): MoveFacts => ({
    mover: 'w',
    legalMoves: 30,
    isTheory: false,
    deliversMate: false,
    isEngineTop: true,
    inCheckBefore: false,
    isQueenPromotion: false,
    capturedUndefended: false,
    isSacrifice: true,
    ...o,
  });
  const cp = (v: number) => ({ kind: 'cp', cp: v }) as const;

  it('a best-move sacrifice is Brilliant', () => {
    expect(classifyMove(facts(), { best: cp(150), second: cp(120), after: cp(150) }).label).toBe('brilliant');
    // Also over Critical.
    expect(classifyMove(facts(), { best: cp(50), second: cp(-100), after: cp(50) }).label).toBe('brilliant');
  });

  it('needs a real sacrifice and a best move', () => {
    expect(classifyMove(facts({ isSacrifice: false }), { best: cp(150), after: cp(150) }).label).toBe('best');
    expect(classifyMove(facts({ isEngineTop: false }), { best: cp(150), after: cp(80) }).label).toBe('inaccuracy');
  });

  it("uses Critical's disqualifiers", () => {
    expect(classifyMove(facts({ inCheckBefore: true }), { best: cp(150), after: cp(150) }).label).toBe('best');
    expect(classifyMove(facts(), { best: cp(-80), after: cp(-80) }).label).toBe('best'); // losing
    expect(
      classifyMove(facts(), { best: { kind: 'mate', moves: 2, winner: 'w' }, after: { kind: 'mate', moves: 1, winner: 'w' } }).label,
    ).toBe('best'); // already had a forced mate
  });
});

describe("Chess.com's two brilliants in my Dec 9 game", () => {
  const O = 'r3k2r/pppqbppp/2b2n2/6B1/8/2NP4/PPP1QPPP/R3R1K1 b kq - 3 12';
  const K = '2kr3r/pppqbppp/2b2n2/6B1/8/2NPQ3/PPP2PPP/R3R1K1 b - - 5 13';
  it('12...O-O-O and 13...Kb8 leave the bishop on e7 to be taken', () => {
    expect(play(O, 'O-O-O')).toBe(true);
    expect(play(K, 'Kb8')).toBe(true);
  });
  it('a nearly best sacrifice counts; one while completely winning does not', () => {
    const f: MoveFacts = { mover: 'b', legalMoves: 30, isTheory: false, deliversMate: false, isEngineTop: false, inCheckBefore: false, isQueenPromotion: false, capturedUndefended: false, isSacrifice: true };
    const cp = (v: number) => ({ kind: 'cp', cp: v }) as const;
    expect(classifyMove(f, { best: cp(-560), second: cp(-560), after: cp(-540) }).label).toBe('brilliant');
    expect(classifyMove(f, { best: cp(-900), second: cp(-880), after: cp(-890) }).label).not.toBe('brilliant');
  });
  it('says which piece and why it works', () => {
    const post = new Chess(O);
    const m = post.move('O-O-O');
    const ply = { ply: 24, moveNumber: 12, color: 'b', san: m.san, from: m.from, to: m.to, uci: m.lan, fenBefore: O, fenAfter: post.fen() } as Ply;
    expect(sacrificeFact(ply, ['e2e7', 'd7g4'])?.text).toBe('lets them take your bishop on e7, because after Qxe7 you have Qg4');
  });
});

it('winning the piece straight back is a trade, not a sacrifice', () => {
  expect(play('r1bqkbnr/ppp2ppp/2np4/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'Bxf7+')).toBe(true);
  expect(play('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'Bxc6')).toBe(false);
});
