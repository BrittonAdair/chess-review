import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { Ply } from '../../game/types';
import type { PositionEval, Score } from '../score';
import { coachMove } from './coach';
import { pawnPurposes } from './pawns';
import { THEMES } from './themes';
import { flipVoice, theirName } from './voice';
import { findTactic, lineGain } from './tactics';

const cp = (v: number): Score => ({ kind: 'cp', cp: v });
const pe = (fen: string, pv: string[], score = cp(0)): PositionEval => ({ fen, depth: 14, lines: [{ score, pv }] });
const ids = (fen: string, uci: string) => pawnPurposes(fen, uci).map((p) => p.id);
function ply(fen: string, san: string): Ply {
  const c = new Chess(fen);
  const m = c.move(san);
  return { ply: 1, moveNumber: Number(fen.split(' ')[5]), color: m.color, san: m.san, from: m.from, to: m.to, uci: m.lan, captured: m.captured, fenBefore: fen, fenAfter: c.fen() };
}

describe('findTactic', () => {
  it('fork: knight hits king and rook, then takes the rook', () => {
    const t = findTactic('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', ['b5c7', 'e8d7', 'c7a8', 'd7c8']);
    expect(t).toMatchObject({ id: 'fork', gain: 5 });
    expect(t!.text).toContain('rook on a8');
  });
  it('no fork when the line never collects', () => {
    expect(findTactic('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', ['b5c7', 'e8d7'])).toBeNull();
  });
  it('pin: rook pins the knight to the king', () => {
    const t = findTactic('4k3/8/8/4n3/8/8/3P4/R5K1 w - - 0 1', ['a1e1', 'e8d7', 'e1e5', 'd7d6']);
    expect(t).toMatchObject({ id: 'pin', gain: 3 });
  });
  it('skewer: rook checks the king and wins the rook behind it', () => {
    const t = findTactic('r7/8/8/k7/8/8/7R/6K1 w - - 0 1', ['h2a2', 'a5b4', 'a2a8', 'b4b3']);
    expect(t).toMatchObject({ id: 'skewer', gain: 5 });
  });
  it('discovered attack: the bishop steps aside with check and the rook takes the queen', () => {
    const t = findTactic('3qk3/8/8/8/3B4/8/8/3R2K1 w - - 0 1', ['d4f6', 'd8f6', 'd1e1', 'e8f8']);
    expect(t).toBeNull(); // the queen just takes the bishop: nothing won
    const u = findTactic('3q2k1/6p1/8/8/3B4/8/8/3R2K1 w - - 0 1', ['d4g7', 'g8g7', 'd1d8', 'g7f7']);
    expect(u).toMatchObject({ id: 'discovered' });
  });
  it('free piece and mate', () => {
    expect(findTactic('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', ['d1d5', 'e8e7'])).toMatchObject({ id: 'free-piece', gain: 3 });
    expect(findTactic('7k/8/6K1/8/8/8/8/R7 w - - 0 1', ['a1a8'], { kind: 'mate', moves: 1, winner: 'w' })).toMatchObject({ id: 'mate' });
  });
  it('an even trade is not a tactic', () => {
    expect(lineGain('4k3/2p5/3n4/8/8/8/8/3RK3 w - - 0 1', ['d1d6', 'c7d6'])).toBe(-2);
    expect(findTactic('4k3/2p5/3n4/8/8/8/8/3RK3 w - - 0 1', ['d1d6', 'c7d6'])).toBeNull();
  });
});

describe('pawnPurposes', () => {
  it('space and restriction are different', () => {
    // h3 keeps the c8 bishop off g4; it grabs no space.
    const italian = 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQ1RK1 w kq - 0 6';
    const h3 = pawnPurposes(italian, 'h2h3');
    expect(h3.map((p) => p.id)).toEqual(expect.arrayContaining(['pawn-restrict', 'pawn-luft']));
    expect(h3.map((p) => p.id)).not.toContain('pawn-space');
    expect(h3.find((p) => p.id === 'pawn-restrict')!.text).toMatch(/out of g4/);
    // e5 in an empty center takes space and stops nothing.
    expect(ids('4k3/pppp1ppp/8/8/4P3/8/PPPP1PPP/4K3 w - - 0 1', 'e4e5')).toContain('pawn-space');
    expect(ids('4k3/pppp1ppp/8/8/4P3/8/PPPP1PPP/4K3 w - - 0 1', 'e4e5')).not.toContain('pawn-restrict');
  });
  it('center, kick, break, passed pawn, and opening a line', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(ids(start, 'e2e4')).toEqual(expect.arrayContaining(['pawn-center', 'pawn-open']));
    expect(ids('4k3/8/5n2/8/4P3/8/8/4K3 w - - 0 1', 'e4e5')).toContain('pawn-kick');
    expect(ids('4k3/8/8/3p4/8/8/2P5/4K3 w - - 0 1', 'c2c4')).toContain('pawn-break');
    expect(ids('4k3/8/8/1P6/8/8/8/4K3 w - - 0 1', 'b5b6')).toContain('pawn-promote');
  });
  it('works for Black', () => {
    expect(ids('4k3/8/8/4p3/8/5N2/8/4K3 b - - 0 1', 'e5e4')).toContain('pawn-kick');
  });
});

describe('coachMove', () => {
  it('says when you left a piece hanging', () => {
    const fen = '4k3/8/8/8/8/2n5/8/RN2K3 b - - 0 1';
    const p = ply(fen, 'Nd1'); // steps next to the king: taken for free
    const notes = coachMove(p, pe(fen, ['c3e4', 'a1a7']), pe(p.fenAfter, ['e1d1', 'e8d7']));
    expect(notes[0]).toMatchObject({ id: 'hung', group: 'allowed' });
    expect(notes[0]!.text).toContain('knight on d1');
  });
  it('does not blame a move for material that was lost anyway', () => {
    const fen = '4k3/8/8/8/8/2n5/8/RN2K3 b - - 0 1';
    const p = ply(fen, 'Kd7');
    const line = ['e8e7', 'b1c3', 'e7d6', 'a1a6'];
    const notes = coachMove(p, pe(fen, line), pe(p.fenAfter, ['b1c3', 'd7d6']));
    expect(notes.some((n) => n.group === 'allowed')).toBe(false);
  });
  it('credits a pawn move with stopping their actual best reply', () => {
    const fen = 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQ1RK1 w kq - 0 6';
    const p = ply(fen, 'Nbd2');
    const notes = coachMove(p, pe(fen, ['h2h3', 'a7a6']), pe(p.fenAfter, ['c8g4', 'h2h3']));
    expect(notes[0]).toMatchObject({ id: 'pawn-restrict', group: 'pawn' });
    expect(notes[0]!.text).toContain('stops Bg4');
  });
  it('names the pawn a move drops, even when the better line gives one back later', () => {
    const fen = 'r1bqkbnr/ppp2ppp/2n5/1B1p4/8/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 1 5';
    const p = ply(fen, 'Bd7');
    const best = 'd8e7 d1e2 e7e2 c3e2 f8d6 d2d4 a7a6 b5c6'.split(' ');
    const notes = coachMove(p, pe(fen, best), pe(p.fenAfter, 'c3d5 f8d6 e1g1 c6e7 b5c4 c7c6 d5e3 g8f6'.split(' ')));
    expect(notes[0]!.text).toContain('Nxd5, which wins the pawn on d5');
  });
  it('an even trade is not a hanging piece', () => {
    const fen = '3rk3/8/8/8/8/8/3R4/3RK3 w - - 0 1';
    const p = ply(fen, 'Rxd8+'); // rook for rook: nothing lost
    const notes = coachMove(p, pe(fen, ['e1e2', 'd8d2']), pe(p.fenAfter, ['e8d8', 'd1a1']));
    expect(notes.some((n) => n.group === 'allowed')).toBe(false);
  });
  it('taking something but losing more is a bad trade', () => {
    const p = ply('4k3/8/8/8/4q3/8/8/1RR1K3 b - - 0 1', 'Qxb1');
    const notes = coachMove(p, pe(p.fenBefore, ['e4e5', 'e1f1']), pe(p.fenAfter, ['c1b1', 'e8d7']));
    expect(notes[0]).toMatchObject({ id: 'allowed-exchange' });
    expect(notes[0]!.text).toContain('take the rook on b1');
  });
  it('names development', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const p = ply(fen, 'Qh5');
    const notes = coachMove(p, pe(fen, ['g1f3', 'b8c6']), pe(p.fenAfter, ['b8c6', 'f1c4']));
    expect(notes.map((n) => n.id)).toEqual(['early-queen']);
    expect(notes[0]!.text).toMatch(/^Nf3 .*brings out a new piece/);
  });
  it('stays quiet when you played the best move', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const p = ply(fen, 'Nf3');
    expect(coachMove(p, pe(fen, ['g1f3']), pe(p.fenAfter, ['b8c6']))).toEqual([]);
  });
});

describe('the opponent\'s moves', () => {
  it('turns notes around so "you" is always the reader', () => {
    expect(flipVoice('Your knight on d1 is left undefended.')).toBe('Their knight on d1 is left undefended.');
    expect(flipVoice('This lets them play Nc7+, which forks the king and rook.')).toBe('This lets you play Nc7+, which forks the king and rook.');
    expect(flipVoice('h3 stops Bg4, their best move now. Your pawn would guard g4.')).toBe('h3 stops Bg4, your best move now. Their pawn would guard g4.');
    expect(flipVoice('You take the rook on b1')).toBe('They take the rook on b1');
  });
  it('names what they did', () => {
    expect(theirName(THEMES['missed-fork'].name)).toBe('They missed a fork');
    expect(theirName(THEMES.hung.name)).toBe('They left a piece hanging');
    expect(theirName(THEMES['early-queen'].name)).toBe('Queen out too early');
  });
});
