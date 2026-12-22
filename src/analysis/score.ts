/**
 * Engine evaluations, always from White's perspective.
 *
 * - `cp`: centipawns, positive = good for White.
 * - `mate`: `winner` mates in `moves` moves. `moves === 0` means the position is already checkmate.
 */
export type Score = { kind: 'cp'; cp: number } | { kind: 'mate'; moves: number; winner: 'w' | 'b' };

export type Side = 'w' | 'b';

/** One principal variation from the engine. `pv` is in UCI notation (e.g. "e2e4", "e7e8q"). */
export interface EngineLine {
  score: Score;
  pv: string[];
}

/** Engine analysis of a single position. `lines[0]` is the best line. */
export interface PositionEval {
  fen: string;
  depth: number;
  lines: EngineLine[];
}

/** Expected-points slope from the spec: EP = 1 / (1 + e^(-0.0035 * cp)). */
const EP_SLOPE = 0.0035;

/** Win probability (expected points, 0..1) for White. */
export function whiteExpectedPoints(score: Score): number {
  if (score.kind === 'mate') return score.winner === 'w' ? 1 : 0;
  return 1 / (1 + Math.exp(-EP_SLOPE * score.cp));
}

/** Expected points (0..1) for the given side. */
export function expectedPoints(score: Score, side: Side): number {
  const white = whiteExpectedPoints(score);
  return side === 'w' ? white : 1 - white;
}

/** Short label for an eval bar or status line: "+1.3", "-0.4", "M3", "-M2", "#". */
export function formatScore(score: Score): string {
  if (score.kind === 'mate') {
    if (score.moves === 0) return score.winner === 'w' ? '1-0' : '0-1';
    return `${score.winner === 'w' ? '' : '-'}M${score.moves}`;
  }
  const pawns = score.cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}
