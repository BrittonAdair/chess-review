import { useEffect, useMemo, useState } from 'react';
import { loadAnalyzedGames, type AnalyzedGame } from '../analysis/analyzedGames';
import { colorOf, orderPuzzles, puzzlesFromGame, selectTrainingGames, type Puzzle, type TrainScope } from '../analysis/puzzles';
import { loadTrainProgress, saveTrainProgress, type PuzzleProgress } from '../storage/analysisCache';

export type SourceGame = AnalyzedGame;

export interface TrainerData {
  puzzles: Puzzle[];
  sources: Map<string, SourceGame>;
  progress: Record<string, PuzzleProgress>;
  /** How many of your analyzed games the puzzles came from, and how many you have in all. */
  gamesUsed: number;
  gamesTotal: number;
}

/**
 * Collects puzzles (your Mistakes and Blunders) from your own analyzed games, newest first and
 * limited by `scope`, plus your saved progress. Games of other players you analyzed are skipped.
 */
export function useTrainer(names: string[], scope: TrainScope) {
  const [loaded, setLoaded] = useState<{ games: AnalyzedGame[]; progress: Record<string, PuzzleProgress> } | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([loadAnalyzedGames(), loadTrainProgress()]).then(([games, progress]) => {
      if (alive) setLoaded({ games, progress });
    });
    return () => {
      alive = false;
    };
  }, []);

  const data = useMemo<TrainerData | null>(() => {
    if (!loaded) return null;
    const used = selectTrainingGames(loaded.games, names, scope);
    const sources = new Map(used.map((g) => [g.game.meta.id, g]));
    const puzzles = used.flatMap((g) => puzzlesFromGame(g.game, g.review, g.evals, g.deep, colorOf(g.game.meta, names)));
    return {
      puzzles: orderPuzzles(puzzles, loaded.progress),
      sources,
      progress: loaded.progress,
      gamesUsed: used.length,
      gamesTotal: selectTrainingGames(loaded.games, names, 'all').length,
    };
    // Progress changes while training shouldn't reshuffle the queue under you.
  }, [loaded?.games, names, scope]);

  const saveProgress = (progress: Record<string, PuzzleProgress>) => {
    setLoaded((l) => (l ? { ...l, progress } : l));
    void saveTrainProgress(progress);
  };

  return { data: data && loaded ? { ...data, progress: loaded.progress } : data, saveProgress };
}
