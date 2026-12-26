import { Chess, type Color, type Move, type Square } from 'chess.js';

/**
 * Sacrifice detection for the Brilliant rule (spec: 3. Move classification, rule 6).
 * A piece is "unsafe" when an opponent could take it at a profit: it is attacked by a cheaper
 * piece, or by more attackers than it has defenders.
 */

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

interface BoardPiece {
  square: Square;
  type: string;
  color: Color;
}

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

function piecesOf(chess: Chess, color: Color): BoardPiece[] {
  return chess
    .board()
    .flat()
    .filter((s): s is NonNullable<typeof s> => s !== null && s.color === color)
    .map((s) => ({ square: s.square, type: s.type, color: s.color }));
}

/** Pieces of `by` attacking `square`; a king only counts if the square is otherwise undefended. */
function attackersOf(chess: Chess, square: Square, by: Color): BoardPiece[] {
  const defendedBy = other(by);
  const raw = chess.attackers(square, by).map((sq) => {
    const p = chess.get(sq)!;
    return { square: sq, type: p.type, color: p.color };
  });
  const defended = chess.attackers(square, defendedBy).length > 0;
  return raw.filter((a) => a.type !== 'k' || !defended);
}

export function isUnsafe(chess: Chess, piece: BoardPiece): boolean {
  const attackers = attackersOf(chess, piece.square, other(piece.color));
  if (attackers.length === 0) return false;
  if (attackers.some((a) => VALUE[a.type]! < VALUE[piece.type]!)) return true;
  const defenders = attackersOf(chess, piece.square, piece.color);
  return attackers.length > defenders.length;
}

/** The mover's pieces (not pawns or the king) that could be taken at a profit. */
export function unsafePieces(chess: Chess, color: Color, capturedValue = 0): BoardPiece[] {
  return piecesOf(chess, color).filter(
    (p) => p.type !== 'p' && p.type !== 'k' && VALUE[p.type]! > capturedValue && isUnsafe(chess, p),
  );
}

/** A copy of the position with `color` to move (for "what if they moved now" questions). */
function withTurn(chess: Chess, color: Color): Chess | null {
  if (chess.turn() === color) return new Chess(chess.fen());
  const fields = chess.fen().split(' ');
  fields[1] = color;
  fields[3] = '-';
  try {
    return new Chess(fields.join(' '));
  } catch {
    return null; // e.g. the other king would be in check
  }
}

/** Unsafe where it stands, and every square it can move to is unsafe too. */
export function isTrapped(chess: Chess, piece: BoardPiece): boolean {
  const board = withTurn(chess, piece.color);
  if (!board || !isUnsafe(board, piece)) return false;
  const moves = board.moves({ square: piece.square, verbose: true });
  return moves.every((m) => {
    const after = new Chess(board.fen());
    after.move(m);
    return isUnsafe(after, { ...piece, square: m.to });
  });
}

/** What the side to move gains by taking on `sq`, cheapest piece first, stopping when it stops paying. */
function exchange(chess: Chess, sq: string): number {
  const m = chess
    .moves({ verbose: true })
    .filter((x) => x.to === sq && x.captured)
    .sort((a, b) => VALUE[a.piece]! - VALUE[b.piece]!)[0];
  if (!m) return 0;
  chess.move(m);
  const v = VALUE[m.captured!]! - Math.max(0, exchange(chess, sq));
  chess.undo();
  return v;
}

/** The most the side to move can win with one capture, trades on that square included. */
const bestCapture = (chess: Chess): number =>
  Math.max(0, ...[...new Set(chess.moves({ verbose: true }).filter((m) => m.captured).map((m) => m.to))].map((sq) => exchange(chess, sq)));

/** Less than this isn't a piece given up: a knight or bishop for a pawn, or a rook for a knight or bishop. */
const MIN_OFFER = 2;

/**
 * The piece `move` (already played to reach `post` from `pre`) gives up, or null. The opponent can
 * take it (it can be another piece left hanging), and what `move` captured plus what can be taken
 * straight back still leaves the mover down at least two pawns' worth. Follow-ups that aren't
 * captures don't count: those are the point of a sacrifice.
 * Checked against my Dec 9 game, where Chess.com called 12...O-O-O and 13...Kb8 brilliant for
 * leaving a bishop to be taken.
 */
export function offeredPiece(pre: Chess, post: Chess, move: Move): { square: Square; type: string } | null {
  const got = move.captured ? VALUE[move.captured]! : 0;
  const before = withTurn(pre, move.color) ?? pre;
  let top: { square: Square; type: string; cost: number } | null = null;
  for (const c of post.moves({ verbose: true })) {
    if (!c.captured || c.captured === 'p') continue;
    const after = new Chess(post.fen());
    after.move(c);
    const cost = VALUE[c.captured]! - bestCapture(after) - got;
    if (cost < MIN_OFFER || (top && top.cost >= cost)) continue;
    // Giving up a piece that was lost anyway is not brilliant.
    const from = c.to === move.to ? move.from : c.to;
    const was = before.get(from);
    if (was && was.type !== 'p' && isTrapped(before, { square: from, type: was.type, color: was.color })) continue;
    top = { square: c.to, type: c.captured, cost };
  }
  return top && { square: top.square, type: top.type };
}

export const isSacrifice = (pre: Chess, post: Chess, move: Move): boolean => offeredPiece(pre, post, move) !== null;
