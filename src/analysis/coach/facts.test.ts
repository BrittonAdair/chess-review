import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { metaFromPastedText, parseGame } from '../../game/parse';
import type { ParsedGame } from '../../game/types';
import type { GameReview, MoveReview } from '../review';
import { dropOldSkips } from '../pass2';
import { moveFactsShown } from './facts';
import { gameStory } from './summary';
import { pinsToKing } from './tactics';

const AF = `e4 e6 d4 d5 exd5 exd5 Bd3 Bd6 Be3 Nf6 Nf3 O-O Bg5 Bg4 h3 Re8+ Be2 Bxf3 gxf3 Nbd7 Qd3 h6 Bxh6 gxh6 Nc3 Nf8 O-O-O Bb4 h4 Bxc3 Qxc3 Rxe2 h5 Rxf2 Rdg1+ Kh8 f4 Qd6 Qg3 Ne6 Qxf2 Qxf4+ Qxf4 Nxf4 Rf1 N4xh5 a4 Re8 Kd2 Re6 b4 Kg7 Rhg1+ Kf8 Rh1 Ne4+ Kc1 Rf6 Rfg1 Nf4`;
const game = parseGame(metaFromPastedText(AF));
const at = (n: number, black = true) => {
  const i = (n - 1) * 2 + (black ? 1 : 0);
  return moveFactsShown(game.plies[i]!, game.plies[i - 1]).map((f) => f.text);
};

describe('what a move does', () => {
  it('says only what is visible, from my Dec 25 game', () => {
    expect(at(20)).toEqual(['stops Qg7#']);
    expect(at(16)).toContain('takes an undefended bishop');
    expect(at(12)).toContain('takes back on h6');
    expect(at(30)).toContain('moves your knight out of danger');
    expect(at(14, false)).toContain('castles, which tucks your king away');
  });
  it('names a trade by its pieces', () => {
    const c = new Chess('2r3k1/8/3N4/8/8/8/8/2R3K1 w - - 0 1');
    const fenBefore = c.fen();
    const m = c.move('Nxc8');
    expect(moveFactsShown({ ply: 1, moveNumber: 1, color: 'w', san: m.san, from: m.from, to: m.to, uci: m.lan, captured: 'r', fenBefore, fenAfter: c.fen() }, undefined)[0]!.text).toBe('takes an undefended rook');
  });
});

describe('pins to the king', () => {
  it('sees 48...b5 49. Rf6, and not a pin that can just be taken', () => {
    const c = new Chess('8/5R2/2k1n3/pp6/P7/K1P5/8/8 w - - 0 49');
    const b = new Chess(c.fen());
    c.move('Rf6');
    expect(pinsToKing(b, c, 'w')!.piece.square).toBe('e6');
    const x = new Chess('8/6b1/2k1n3/8/8/K4R2/8/8 w - - 0 1');
    const y = new Chess(x.fen());
    x.move('Rf6');
    expect(pinsToKing(y, x, 'w')).toBeNull();
  });
});

describe('the story of a game', () => {
  const mk = (n: number, clock: number, spent: number) => ({ ply: n * 2, moveNumber: n, color: 'b', san: `N${n}`, clock, timeSpent: spent });
  const plies = [...Array.from({ length: 6 }, (_, i) => mk(i + 1, 500 - i * 60, 60)), mk(7, 40, 10), mk(8, 20, 20)];
  const g = { meta: { result: '1-0', resultDetail: 'x won on time' }, timeControl: { base: 600, increment: 0 }, plies } as unknown as ParsedGame;
  const moves: (MoveReview | undefined)[] = [];
  for (const p of plies) moves[p.ply - 1] = { ply: p.ply, mover: 'b', label: p.moveNumber > 6 ? 'blunder' : 'best', epBefore: 0.95, epAfter: p.moveNumber > 6 ? 0.3 : 0.95, pointLoss: p.moveNumber > 6 ? 0.65 : 0 } as MoveReview;
  it('says when the clock decided it', () => {
    const s = gameStory(g, { moves } as GameReview, 'b').join(' ');
    expect(s).toMatch(/winning until 8\.\.\. N8/);
    expect(s).toMatch(/All 2 big errors came with 0:50 or less.*ran out of time/);
    expect(s).toMatch(/6m 00s on 6 moves while already winning/);
  });
  it('stays quiet about the clock without clock data', () => {
    expect(gameStory({ ...g, timeControl: undefined }, { moves } as GameReview, 'b')).toHaveLength(1);
  });
});

it('forgets "nothing to test" decided under older rules', () => {
  const line = { fen: 'x', depth: 18, lines: [{ score: { kind: 'cp' as const, cp: 0 }, pv: [] }] };
  expect(Object.keys(dropOldSkips({ 2: line, 2.25: { fen: 'x', depth: 0, lines: [] } }))).toEqual(['2']);
});
