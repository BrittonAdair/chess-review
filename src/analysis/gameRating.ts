import type { GameMeta, PlayerInfo } from '../game/types';

/**
 * Estimated Elo for one game: half the player's real rating, plus 92 points for each accuracy point
 * above a zero mark. Fitted to the Game Rating Chess.com showed for 8 players in 4 of my games
 * (Dec 2026): average miss 190, or 240 on games held out of the fit, worst about 490.
 * 152 rated Lichess performances (1000 to 2100) give nearly the same 91 points per accuracy point.
 * Halving the real rating is a judgment call: 8 examples can't pin that weight down.
 */
const PER_POINT = 92;
/** Lichess ratings run higher for the same play, so each site has its own mark. */
const ZERO = { chesscom: 73.4, lichess: 72.1 };
/** Without a real rating: accuracy alone. */
const ALONE = { perPoint: 93, zero: 69.6 };
/** Fewer moves than this say too little. */
export const MIN_MOVES = 10;

export function gameRating(accuracy: number | undefined, player: PlayerInfo, moves: number, source: GameMeta['source']): number | undefined {
  if (accuracy === undefined || moves < MIN_MOVES) return undefined;
  const r = player.rating;
  const est = r === undefined ? ALONE.perPoint * (accuracy - ALONE.zero) : r / 2 + PER_POINT * (accuracy - ZERO[source === 'lichess' ? 'lichess' : 'chesscom']);
  return Math.min(3000, Math.max(100, Math.round(est / 50) * 50));
}
