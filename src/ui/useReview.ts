import { useEffect, useMemo, useState } from 'react';
import { loadOpeningBook, type OpeningBook } from '../analysis/openings';
import { reviewGame, type GameReview } from '../analysis/review';
import type { PositionEval } from '../analysis/score';
import type { ParsedGame } from '../game/types';

/** Classifies moves as their evaluations arrive. Undefined until the opening book has loaded. */
export function useReview(game: ParsedGame, evals: (PositionEval | undefined)[]): GameReview | undefined {
  const [book, setBook] = useState<OpeningBook | null>(null);

  useEffect(() => {
    let alive = true;
    loadOpeningBook().then(
      (b) => alive && setBook(b),
      // Without the book, nothing is labelled Theory; everything else still works.
      () => alive && setBook({ has: () => false, name: () => undefined }),
    );
    return () => {
      alive = false;
    };
  }, []);

  return useMemo(() => (book ? reviewGame(game, evals, book) : undefined), [game, evals, book]);
}
