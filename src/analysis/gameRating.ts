import type { GameMeta, PlayerInfo } from '../game/types';

/**
 * Estimated Elo for one game: half the player's real rating, plus 73.5 points for each accuracy
 * point above a zero mark. Fitted to the Game Rating Chess.com showed for 10 players in 5 of my
 * games (Dec 2026): average miss 220, about 280 on games held out of the fit, worst 500.
 * The first fit (92 a point, 8 players) missed the fifth game by 500 on average, so expect more
 * surprises. Halving the real rating is a judgment call: it keeps 152 rated Lichess performances
 * from 1000 to 2100 close to their real ratings on average.
 */
const PER_POINT = 73.5;
/** Lichess ratings run higher for the same play, so each site has its own mark. */
const ZERO = { chesscom: 70.6, lichess: 70 };
/** Without a real rating: accuracy alone. */
const ALONE = { perPoint: 73, zero: 65.5 };
/** Fewer moves than this say too little. */
export const MIN_MOVES = 10;

export function gameRating(accuracy: number | undefined, player: PlayerInfo, moves: number, source: GameMeta['source']): number | undefined {
  if (accuracy === undefined || moves < MIN_MOVES) return undefined;
  const r = player.rating;
  const est = r === undefined ? ALONE.perPoint * (accuracy - ALONE.zero) : r / 2 + PER_POINT * (accuracy - ZERO[source === 'lichess' ? 'lichess' : 'chesscom']);
  return Math.min(3000, Math.max(100, Math.round(est / 50) * 50));
}
