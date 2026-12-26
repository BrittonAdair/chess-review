import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { metaFromPastedText, parseGame } from '../../game/parse';
import type { ParsedGame, Ply } from '../../game/types';
import type { GameReview, MoveReview } from '../review';
import type { PositionEval, Score } from '../score';
import { clockNote } from './clock';
import { checkPly, coachMove } from './coach';
import { endgameIdea } from './endgame';
import { habitNote } from './habits';
import { aimedAtKing, weakensKing } from './king';
import { givesOutpost, isolated, isOutpost, newWeakness, shutsIn } from './structure';
import { lineGain } from './tactics';

const cp = (v: number): Score => ({ kind: 'cp', cp: v });
const step = (fen: string, san: string) => {
  const pre = new Chess(fen);
  const post = new Chess(fen);
  return { pre, post, m: post.move(san) };
};

describe('settled material', () => {
  it('a bishop won and lost back a few moves later is not a win', () => {
    // My Dec 9 game after 13...Kb8: Qxe7 takes a bishop, but ...Qg4 wins the one on g5.
    const c = new Chess();
    for (const m of 'e4 e6 Nc3 Nc6 Nf3 d5 exd5 exd5 Bb5 Bd7 O-O Nf6 Bxc6 Bxc6 Re1+ Be7 d3 d4 Nxd4 Qxd4 Qe2 Qd7 Bg5 O-O-O Qe3 Kb8'.split(' ')) c.move(m);
    const fen = c.fen();
    const pv = 'Qxe7 Qg4 Ne4 Bxe4 dxe4 Qxg5 Qxf7 Rhe8'.split(' ').map((m) => c.move(m).lan);
    expect(lineGain(fen, pv.slice(0, 2))).toBe(3); // what a short look sees
    expect(lineGain(fen, pv)).toBeLessThan(2); // a pawn (f7) at most, not a bishop
  });
});

describe('my game against pannaras', () => {
  const at = (fen: string, cpv: number, pv: string): PositionEval => {
    const c = new Chess(fen);
    return { fen, depth: 20, lines: [{ score: cp(cpv), pv: pv.split(' ').map((m) => c.move(m).lan) }] };
  };
  const mk = (fen: string, san: string) => {
    const c = new Chess(fen);
    const m = c.move(san);
    return { ply: 9, moveNumber: 5, color: 'w', san, from: m.from, to: m.to, uci: m.lan, fenBefore: fen, fenAfter: c.fen() } as Ply;
  };
  it('5. Qe2: the knight does the same job and helps castling', () => {
    const fen = 'rnbqk2r/ppp2ppp/5n2/2bPp3/2B5/2N5/PPPP1PPP/R1BQK1NR w KQkq - 1 5';
    const p = mk(fen, 'Qe2');
    const n = coachMove(p, at(fen, 113, 'Nf3 O-O d3 Re8'), at(p.fenAfter, 49, 'O-O d3 Bb4 Bg5'));
    expect(n[0]!.text).toMatch(/Nf3 attacks the pawn on e5 just like Qe2 does, but it also brings out a new piece and clears the way to castle/);
  });
  it('7. d4: it just loses a pawn, even though the line stops mid-trade', () => {
    const fen = 'rn1q1k1r/ppp2ppp/5n2/2bPQ3/2B3b1/2N5/PPPP1PPP/R1B1K1NR w KQ - 1 7';
    const p = mk(fen, 'd4');
    const n = coachMove(p, at(fen, 239, 'h3 Nbd7 Qf4 Bh5 Nge2 h6'), at(p.fenAfter, 48, 'Nc6 Qf4 Nxd4 Bd3 Qd7 h3 Bf5 Bxf5'));
    expect(n[0]).toMatchObject({ group: 'allowed', sure: 'proved' });
    expect(n[0]!.text).toContain('Nxd4 wins the pawn on d4');
  });
});

describe('king', () => {
  it('counts pieces aiming at the king, not pawns', () => {
    expect(aimedAtKing(new Chess('6k1/5ppp/8/6NQ/8/8/8/6K1 w - - 0 1'), 'w').map((p) => p.type).sort()).toEqual(['n', 'q']);
  });
  it('a pawn push in front of the king only counts when they are attacking', () => {
    const hot = step('6k1/5ppp/8/8/3b2q1/8/5PPP/6K1 w - - 0 1', 'h3');
    expect(weakensKing(hot.pre, hot.post, hot.m, 'w')).toMatchObject({ id: 'king-pawns' });
    const calm = step('6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', 'h3');
    expect(weakensKing(calm.pre, calm.post, calm.m, 'w')).toBeNull();
  });
});

describe('structure', () => {
  it('finds isolated pawns, and only new ones', () => {
    const a = new Chess('4k3/pp3ppp/8/3p4/8/8/PPP2PPP/4K3 w - - 0 1');
    expect(isolated(a, 'b')).toEqual(['d5']);
    const b = new Chess('4k3/pp2pppp/8/3p4/8/8/PPP2PPP/4K3 w - - 0 1');
    expect(newWeakness(a, b, 'b')).toEqual({ kind: 'isolated', at: 'd5' });
    expect(newWeakness(a, a, 'b')).toBeNull();
  });
  it('an outpost needs a pawn behind it and no enemy pawn that can ever chase it', () => {
    expect(isOutpost(new Chess('4k3/pp3ppp/8/3N4/4P3/8/8/4K3 w - - 0 1'), 'd5', 'w')).toBe(true);
    expect(isOutpost(new Chess('4k3/ppp2ppp/8/3N4/4P3/8/8/4K3 w - - 0 1'), 'd5', 'w')).toBe(false);
    expect(isOutpost(new Chess('4k3/pp3ppp/8/3N4/8/8/8/4K3 w - - 0 1'), 'd5', 'w')).toBe(false);
  });
  it('a pawn push can give a square away', () => {
    const { pre, post, m } = step('4k3/pp1p1ppp/2p5/8/4P3/2N5/8/4K3 b - - 0 1', 'c5');
    const r = new Chess(post.fen());
    const reply = r.move('Nd5');
    // d-pawn on d7 can't reach a square that hits d5 from c6 or e6 without a capture.
    expect(givesOutpost(pre, r, m, reply)).toBe(true);
  });
  it('notices a bishop shut in', () => {
    const { pre, post, m } = step('rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 2', 'e6');
    expect(shutsIn(pre, post, m.from, 'b')).toBe('c8');
  });
});

describe('endgames', () => {
  const idea = (fen: string, san: string) => {
    const { pre, post, m } = step(fen, san);
    return endgameIdea(pre, post, m)?.id ?? null;
  };
  it('names the basic ideas', () => {
    expect(idea('4k3/8/8/4K3/4P3/8/8/8 w - - 0 1', 'Ke6')).toBe('opposition');
    expect(idea('4k3/8/8/1P6/8/8/8/R3K3 w - - 0 1', 'Rb1+'.replace('+', ''))).toBe('rook-behind');
    expect(idea('4k3/8/2p5/8/1P6/8/8/4K3 w - - 0 1', 'b5')).toBeNull(); // the c-pawn can still take it
    expect(idea('4k3/8/p7/1p6/1P6/P1P5/8/4K3 w - - 0 1', 'c4')).toBeNull();
    expect(idea('4k3/8/8/8/3p4/8/R7/4K3 w - - 0 1', 'Rd2')).toBeNull(); // in front, not behind
  });
});

describe('clock', () => {
  const g = (spent: number, left: number, base = 600): ParsedGame =>
    ({
      timeControl: { base, increment: 0 },
      plies: [
        { ply: 1, moveNumber: 1, color: 'w', timeSpent: 90, clock: base - 90 },
        { ply: 3, moveNumber: 2, color: 'w', timeSpent: spent, clock: left },
        ...[5, 7, 9].map((ply) => ({ ply, moveNumber: ply, color: 'w', timeSpent: 10, clock: 50 })),
      ],
    }) as unknown as ParsedGame;
  // clockNote looks a move up by its ply number, so pad the list.
  const at = (x: ParsedGame) => clockNote({ ...x, plies: [x.plies[0]!, x.plies[0]!, x.plies[1]!, ...x.plies.slice(2)] } as ParsedGame, 3);
  it('tells rushing, running low, and a long think apart', () => {
    expect(at(g(1, 500))).toMatch(/time to look longer/);
    expect(at(g(4, 20))).toMatch(/only 0:24 left here.*1m 30s on move 1/);
    expect(at(g(140, 340))).toMatch(/wasn't rushing/);
  });
  it('says nothing about a normal move, or rushing in bullet', () => {
    expect(at(g(12, 480))).toBeNull();
    expect(at(g(1, 50, 60))).toBeNull();
  });
});

describe('habits', () => {
  const now = Date.UTC(2026, 11, 22);
  const hit = (gameId: string, days: number) => ({ gameId, date: now - days * 864e5 });
  it('needs two other games, and prefers this month', () => {
    expect(habitNote({ hung: [hit('a', 1), hit('me', 0)] }, 'hung', 'me', now)).toBeNull();
    expect(habitNote({ hung: [hit('a', 1), hit('a', 1), hit('b', 5)] }, 'allowed-exchange', 'me', now)).toMatch(/2 other games in the past month/);
    expect(habitNote({ hung: [hit('a', 100), hit('b', 90), hit('c', 2)] }, 'hung', 'me', now)).toMatch(/3 other games\./);
  });
});

describe('checking itself', () => {
  const game = parseGame(metaFromPastedText('1. e4 e5 2. Qh5'));
  const review = { moves: [undefined, undefined, { label: 'mistake', mover: 'w', ply: 3 } as MoveReview] } as unknown as GameReview;
  const at = (i: number, s: number, pv: string[]): PositionEval => ({ fen: game.plies[i - 1]!.fenAfter, depth: 18, lines: [{ score: cp(s), pv }] });
  /** Results of the two tests when there was nothing to disprove. */
  const t = { 2.25: { ...at(2, 0, []), lines: [] }, 3.25: { ...at(3, 0, []), lines: [] } };
  const quick = [undefined, undefined, at(2, 60, ['g1f3', 'b8c6']), at(3, -80, ['b8c6', 'f1c4'])];
  it('explains nothing until both sides were searched deeper', () => {
    expect(checkPly(game, review, quick, {}, 3).status).toBe('unchecked');
    expect(checkPly(game, review, quick, { 2: quick[2]!, 3: quick[3]! }, 3).status).toBe('unchecked');
  });
  it('drops the note when the deeper look disagrees', () => {
    expect(checkPly(game, review, quick, { ...t, 2: at(2, 30, ['g1f3', 'b8c6']), 3: at(3, 20, ['b8c6']) }, 3).status).toBe('cleared');
  });
  it('explains it when it holds, and says how sure it is', () => {
    const c = checkPly(game, review, quick, { ...t, 2: quick[2]!, 3: quick[3]! }, 3);
    expect(c.notes[0]).toMatchObject({ id: 'early-queen', sure: 'likely' });
  });
  it("won't guess a reason when the engine switched moves", () => {
    const c = checkPly(game, review, quick, { ...t, 2: at(2, 60, ['d2d4', 'e5d4']), 3: quick[3]! }, 3);
    expect(c.notes.map((n) => n.id)).not.toContain('pawn-center');
  });
  it('takes back a claim that a fresh search refutes', () => {
    // Bxf7+ looks like a free pawn; the test finds that the king just takes the bishop.
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
    const c = new Chess(fen);
    const m = c.move('d3');
    const p = { ply: 5, moveNumber: 3, color: 'w', san: 'd3', from: m.from, to: m.to, uci: m.lan, fenBefore: fen, fenAfter: c.fen() } as Ply;
    const best = { fen, depth: 18, lines: [{ score: cp(150), pv: ['c4f7', 'g8f6'] }] };
    const after = { fen: p.fenAfter, depth: 18, lines: [{ score: cp(0), pv: ['g8f6', 'e1g1'] }] };
    const test = { fen: '', depth: 18, lines: [{ score: cp(-200), pv: ['e8f7', 'f3e5'] }] };
    expect(coachMove(p, best, after)[0]!.group).toBe('missed');
    const notes = coachMove(p, best, after, undefined, { best: test });
    expect(notes[0]).toMatchObject({ id: 'unclear' });
    expect(notes[0]!.text).toMatch(/didn't hold up/);
  });
});

describe('my game against chuntarostyle808', () => {
  const at = (fen: string, v: number, uci: string): PositionEval => ({ fen, depth: 20, lines: [{ score: cp(v), pv: uci.split(' ') }] });
  const ply = (fen: string, san: string, n: number): Ply => {
    const { post, m } = step(fen, san);
    return { ply: n, moveNumber: Math.ceil(n / 2), color: m.color, san, from: m.from, to: m.to, uci: m.lan, captured: m.captured, fenBefore: fen, fenAfter: post.fen() } as Ply;
  };
  it('12...Re8: the better move offers a trade while ahead', () => {
    const p = ply('rn1q1rk1/pp3pbp/5np1/2p1N3/3p4/2PB3P/PP2QPP1/R1B1K2R b KQ - 0 12', 'Re8', 24);
    const [n] = coachMove(p, at(p.fenBefore, -414, 'f6d7 c3d4 c5d4 f2f4 d7e5 f4e5 b8c6 c1f4 f8e8 e1g1'), at(p.fenAfter, -253, 'e1g1 d8d6 f2f4 b8c6 d3c4 e8e7 e2f3 d4c3 b2c3 c6e5'));
    expect(n?.id).toBe('trade-ahead');
    expect(n?.text).toBe("Nfd7 offers to trade knights on e5 while you're ahead, which makes the win simpler.");
  });
  it('17. Bxg6: a bishop given up for a pawn, even though a knight was already in trouble', () => {
    const p = ply('r2qr1k1/pp1n2bp/5pp1/2p1N3/1nPp1P2/7P/PP2Q1P1/RBB2RK1 w - - 0 17', 'Bxg6', 33);
    const [n] = coachMove(p, at(p.fenBefore, -429, 'a2a3 b4a6 b1e4 f6e5 f4f5 d4d3 e2d3 d7f6 d3d8 a8d8'), at(p.fenAfter, -705, 'h7g6 a2a3 b4c6 e5c6 e8e2 c6d8 a8d8 f1f2 e2e4 f4f5'));
    expect(n?.text).toBe('You take the pawn on g6, but the bishop that took it is lost.');
  });
});

it('9. d3 (Dec 9): the better move piles up on a bishop pinned to the king', () => {
  const fen = 'r2qk2r/ppp1bppp/2b2n2/3p4/8/2N2N2/PPPP1PPP/R1BQR1K1 w kq - 2 9';
  const { post, m } = step(fen, 'd3');
  const p = { ply: 17, moveNumber: 9, color: 'w', san: 'd3', from: m.from, to: m.to, uci: m.lan, fenBefore: fen, fenAfter: post.fen() } as Ply;
  const [n] = coachMove(p, { fen, depth: 20, lines: [{ score: cp(92), pv: ['d1e2'] }] }, { fen: post.fen(), depth: 20, lines: [{ score: cp(-10), pv: ['d5d4'] }] });
  expect(n?.text).toBe('Qe2 adds another attacker to their bishop on e7, which is already pinned to the king.');
});
