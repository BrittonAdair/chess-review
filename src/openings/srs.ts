import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';

/** FSRS state per card id (a course node id where it's my move). Missing = not learned yet. */
export type CourseProgress = Record<string, Card>;

/** again = wrong or shown the answer; hard = needed a hint; good = played it right away. */
export type Grade = 'again' | 'hard' | 'good';

const RATING = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good } as const;
const scheduler = fsrs({ enable_fuzz: false });

/** Records one review of a card and returns the updated progress (the input is not changed). */
export function review(progress: CourseProgress, cardId: string, grade: Grade, now = new Date()): CourseProgress {
  const card: Card = progress[cardId] ?? createEmptyCard<Card>(now);
  return { ...progress, [cardId]: scheduler.next(card, now, RATING[grade]).card };
}

export const isLearned = (progress: CourseProgress, cardId: string) => progress[cardId] !== undefined;

export function isDue(progress: CourseProgress, cardId: string, now = new Date()): boolean {
  const card = progress[cardId];
  return card !== undefined && new Date(card.due).getTime() <= now.getTime();
}

/** The soonest due date among learned cards that aren't due yet. */
export function nextDue(progress: CourseProgress, cardIds: string[], now = new Date()): Date | undefined {
  let best: number | undefined;
  for (const id of cardIds) {
    const card = progress[id];
    if (!card) continue;
    const t = new Date(card.due).getTime();
    if (t > now.getTime() && (best === undefined || t < best)) best = t;
  }
  return best === undefined ? undefined : new Date(best);
}
