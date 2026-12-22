export type GamePhase = 'opening' | 'middlegame' | 'endgame';

const PIECE_VALUE: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };

/** Knights, bishops, rooks and queens of both sides, in pawns (62 at the start). */
export function nonPawnMaterial(fen: string): number {
  let total = 0;
  for (const ch of fen.split(' ')[0] ?? '') total += PIECE_VALUE[ch.toLowerCase()] ?? 0;
  return total;
}

/**
 * Rough game phase from the position: endgame once the queens are off the board or most
 * pieces are traded (26 or less), opening while still in book or within the first 12 moves
 * with nearly all pieces on, middlegame otherwise.
 */
export function gamePhase(fen: string, inBook = false): GamePhase {
  const placement = fen.split(' ')[0] ?? '';
  const material = nonPawnMaterial(fen);
  if (!/[qQ]/.test(placement) || material <= 26) return 'endgame';
  const moveNumber = Number(fen.split(' ')[5] ?? 1);
  if (inBook || (moveNumber <= 12 && material >= 56)) return 'opening';
  return 'middlegame';
}
