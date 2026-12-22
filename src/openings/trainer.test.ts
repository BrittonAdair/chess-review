import { describe, expect, it } from 'vitest';
import { isDue, isLearned, nextDue, review } from './srs';
import { chooseLearnMove, courseCards, courseLines, pickPracticeLine, summarize, trainableChildren } from './trainer';
import type { CourseNode } from './types';

const node = (id: string, toMove: 'me' | 'opp', children: CourseNode[] = [], extra: Partial<CourseNode> = {}): CourseNode => ({
  id,
  ply: id ? id.split(' ').length : 0,
  fen: id,
  toMove,
  children,
  ...extra,
});

// Black course: 1.d4 Nf6 then 2.c4 (70%) g6, 2.Nf3 (30%) g6, plus a rare 2.e4 mistake kept for Punish It.
const ROOT = node('', 'opp', [
  node('d4', 'me', [
    node('d4 Nf6', 'opp', [
      node('d4 Nf6 c4', 'me', [node('d4 Nf6 c4 g6', 'opp')], { freq: 0.7, reach: 0.7 }),
      node('d4 Nf6 Nf3', 'me', [node('d4 Nf6 Nf3 g6', 'opp')], { freq: 0.3, reach: 0.3 }),
      node('d4 Nf6 e4', 'me', [], { freq: 0.04, isMistake: true }),
    ]),
  ], { freq: 1, reach: 1 }),
]);

describe('course walking', () => {
  it('leaves out punish-only mistake branches', () => {
    const opp = ROOT.children[0]!.children[0]!;
    expect(trainableChildren(opp).map((c) => c.id)).toEqual(['d4 Nf6 c4', 'd4 Nf6 Nf3']);
  });

  it('finds the cards and the lines', () => {
    expect(courseCards(ROOT).map((c) => c.id)).toEqual(['d4', 'd4 Nf6 c4', 'd4 Nf6 Nf3']);
    expect(courseLines(ROOT).map((l) => l[l.length - 1]!.id)).toEqual(['d4 Nf6 c4 g6', 'd4 Nf6 Nf3 g6']);
  });
});

describe('spaced repetition', () => {
  const now = new Date('2026-10-26T12:00:00Z');
  const later = (days: number) => new Date(now.getTime() + days * 86_400_000);

  it('schedules a learned card for later and a failed one sooner', () => {
    let p = review({}, 'd4', 'good', now);
    expect(isLearned(p, 'd4')).toBe(true);
    expect(isDue(p, 'd4', now)).toBe(false);
    p = review(p, 'd4', 'good', later(1));
    p = review(p, 'd4', 'good', later(5));
    const goodDue = new Date(p['d4']!.due).getTime();
    const failed = review(p, 'd4', 'again', later(5));
    expect(new Date(failed['d4']!.due).getTime()).toBeLessThan(goodDue);
    expect(nextDue(p, ['d4', 'x'], later(5))?.getTime()).toBe(goodDue);
  });

  it('summarizes and picks the line with the most due cards', () => {
    const cards = courseCards(ROOT);
    let p = review({}, 'd4', 'good', now);
    p = review(p, 'd4 Nf6 Nf3', 'good', now);
    const s = summarize(cards, p, later(30));
    expect(s).toEqual({ total: 3, learned: 2, due: 2 });
    const line = pickPracticeLine(courseLines(ROOT), p, later(30))!;
    expect(line[line.length - 1]!.id).toBe('d4 Nf6 Nf3 g6');
    expect(pickPracticeLine(courseLines(ROOT), p, now)).toBeUndefined();
  });
});

describe('learn mode opponent', () => {
  const opp = ROOT.children[0]!.children[0]!;

  it('plays by frequency', () => {
    expect(chooseLearnMove(opp, {}, () => 0.5)!.id).toBe('d4 Nf6 c4');
    expect(chooseLearnMove(opp, {}, () => 0.9)!.id).toBe('d4 Nf6 Nf3');
  });

  it('prefers moves that lead to cards not learned yet', () => {
    const p = review({}, 'd4 Nf6 c4', 'good');
    expect(chooseLearnMove(opp, p, () => 0)!.id).toBe('d4 Nf6 Nf3');
  });
});
