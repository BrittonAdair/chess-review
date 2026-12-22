import { describe, expect, it } from 'vitest';
import { buildLine } from '../analysis/line';
import { review } from './srs';
import { orderPunish, punishCards, punishThemes } from './punish';
import type { CourseNode } from './types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const node = (id: string, fen: string, toMove: 'me' | 'opp', children: CourseNode[] = [], extra: Partial<CourseNode> = {}): CourseNode => ({
  id,
  ply: 0,
  fen,
  toMove,
  children,
  ...extra,
});

describe('punish themes', () => {
  it('spots a knight fork that wins material', () => {
    // White knight on e5 jumps to f7, forking the queen on d8 and rook on h8.
    const fen = 'rnbqk2r/pppp1ppp/5n2/2b1N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
    const line = buildLine(fen, ['e5f7', 'e8g8', 'f7d8']).moves;
    expect(punishThemes(fen, line)).toEqual(expect.arrayContaining(['fork', 'wins a piece']));
  });

  it('falls back to a positional label', () => {
    const line = buildLine(START, ['d2d4', 'g8f6']).moves;
    expect(punishThemes(START, line)).toEqual(['better position']);
  });
});

describe('punish cards', () => {
  const mistakeInfo = (priority: boolean) => ({
    swing: 1.5,
    moverScore: 0.4,
    priority,
    refutation: { san: ['Nf6'], uci: ['g8f6'], score: { kind: 'cp' as const, cp: -100 } },
  });
  const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const AFTER_D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';
  const root = node('', START, 'opp', [
    node('e2e4', AFTER_E4, 'me', [], { isMistake: true, mistake: mistakeInfo(false) }),
    node('d2d4', AFTER_D4, 'me', [], { isMistake: true, mistake: mistakeInfo(true) }),
  ], { reach: 1 });

  it('makes one card per mistake with the refutation line', () => {
    const cards = punishCards(root);
    expect(cards).toHaveLength(2);
    expect(cards[0]!.refutation.map((m) => m.san)).toEqual(['Nf6']);
    expect(cards[0]!.before).toBe(root);
  });

  it('orders due cards first, then priority mistakes', () => {
    const cards = punishCards(root);
    const now = new Date('2026-10-26T12:00:00Z');
    expect(orderPunish(cards, {}, now).map((c) => c.mistake.id)).toEqual(['d2d4', 'e2e4']);
    const p = review({}, cards[0]!.id, 'again', new Date('2026-10-20T12:00:00Z'));
    expect(orderPunish(cards, p, now).map((c) => c.mistake.id)).toEqual(['e2e4', 'd2d4']);
  });
});
