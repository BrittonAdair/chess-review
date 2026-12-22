import type { CourseNode } from './types';
import { isDue, isLearned, type CourseProgress } from './srs';

/**
 * The parts of a course that Learn and Practice walk through. Opponent mistakes the build kept only
 * as punish branches (no follow-up) are left out here; Punish It mode trains those.
 */
export function trainableChildren(n: CourseNode): CourseNode[] {
  return n.children.filter((c) => !(c.isMistake && c.children.length === 0));
}

/** A card is a position where it's my move and the course has an answer. */
export const isCard = (n: CourseNode) => n.toMove === 'me' && n.children.length > 0;

export function courseCards(root: CourseNode): CourseNode[] {
  const out: CourseNode[] = [];
  const walk = (n: CourseNode) => {
    if (isCard(n)) out.push(n);
    trainableChildren(n).forEach(walk);
  };
  walk(root);
  return out;
}

/** Every path from the root to the end of a line. */
export function courseLines(root: CourseNode): CourseNode[][] {
  const out: CourseNode[][] = [];
  const walk = (n: CourseNode, path: CourseNode[]) => {
    const next = [...path, n];
    const kids = trainableChildren(n);
    if (kids.length === 0) out.push(next);
    else kids.forEach((k) => walk(k, next));
  };
  walk(root, []);
  return out;
}

export interface CourseSummary {
  total: number;
  learned: number;
  due: number;
}

export function summarize(cards: CourseNode[], progress: CourseProgress, now = new Date()): CourseSummary {
  return {
    total: cards.length,
    learned: cards.filter((c) => isLearned(progress, c.id)).length,
    due: cards.filter((c) => isDue(progress, c.id, now)).length,
  };
}

/**
 * Practice: the line with the most due cards (ties go to the line you meet more often), or
 * undefined when nothing is due.
 */
export function pickPracticeLine(lines: CourseNode[][], progress: CourseProgress, now = new Date()) {
  let best: CourseNode[] | undefined;
  let bestDue = 0;
  for (const line of lines) {
    const due = line.filter((n) => isCard(n) && isDue(progress, n.id, now)).length;
    if (due > bestDue || (due === bestDue && due > 0 && reachOf(line) > reachOf(best!))) {
      best = line;
      bestDue = due;
    }
  }
  return best;
}

/** Any line, weighted by how often it's reached (for practicing when nothing is due). */
export function pickRandomLine(lines: CourseNode[][], rng: () => number = Math.random): CourseNode[] {
  return weightedPick(lines, reachOf, rng);
}

const reachOf = (line: CourseNode[]) => line[line.length - 1]?.reach ?? 0;

/**
 * Learn: the opponent plays a weighted-random move from the course, by how often it's played,
 * but prefers moves that lead to cards you haven't learned yet.
 */
export function chooseLearnMove(
  n: CourseNode,
  progress: CourseProgress,
  rng: () => number = Math.random,
): CourseNode | undefined {
  const kids = trainableChildren(n);
  if (kids.length === 0) return undefined;
  const fresh = kids.filter((k) => hasUnlearned(k, progress));
  return weightedPick(fresh.length > 0 ? fresh : kids, (k) => k.freq ?? 1, rng);
}

function hasUnlearned(n: CourseNode, progress: CourseProgress): boolean {
  if (isCard(n) && !isLearned(progress, n.id)) return true;
  return trainableChildren(n).some((k) => hasUnlearned(k, progress));
}

function weightedPick<T>(items: T[], weight: (t: T) => number, rng: () => number): T {
  const total = items.reduce((s, t) => s + Math.max(weight(t), 1e-6), 0);
  let r = rng() * total;
  for (const t of items) {
    r -= Math.max(weight(t), 1e-6);
    if (r <= 0) return t;
  }
  return items[items.length - 1]!;
}
