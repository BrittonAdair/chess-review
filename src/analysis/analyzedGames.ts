import { parseGame } from '../game/parse';
import type { ParsedGame } from '../game/types';
import { listAnalyses } from '../storage/analysisCache';
import { loadOpeningBook } from './openings';
import { reviewGame, type GameReview } from './review';
import type { PositionEval } from './score';

/** A saved, fully analyzed game with its review, ready for training and trends. */
export interface AnalyzedGame {
  game: ParsedGame;
  review: GameReview;
  evals: PositionEval[];
  deep: Record<number, PositionEval>;
}

/** Every game with a finished analysis in this browser, reviewed (classified). */
export async function loadAnalyzedGames(): Promise<AnalyzedGame[]> {
  const [saved, book] = await Promise.all([listAnalyses(), loadOpeningBook()]);
  const out: AnalyzedGame[] = [];
  for (const { analysis, deep } of saved) {
    try {
      const game = parseGame(analysis.meta);
      if (analysis.positions.length !== game.plies.length + 1) continue;
      out.push({ game, review: reviewGame(game, analysis.positions, book), evals: analysis.positions, deep });
    } catch {
      /* skip a game that no longer parses */
    }
  }
  return out;
}
