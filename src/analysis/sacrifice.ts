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

/**
 * True if, after the opponent takes on `capture`, the mover gets an equal or bigger threat back:
 * a newly unsafe opponent piece worth at least the piece that was taken, or (for anything smaller
 * than a queen) a checkmate. A queen given up for mate is the classic real sacrifice, so it counts.
 */
function captureWalksIntoThreat(chess: Chess, capture: Move, takenValue: number): boolean {
  const before = new Set(unsafePieces(chess, capture.color).map((p) => p.square));
  const after = new Chess(chess.fen());
  after.move(capture);
  if (takenValue < VALUE.q!) {
    const mates = after.moves({ verbose: true }).some((m) => {
      const b = new Chess(after.fen());
      b.move(m);
      return b.isCheckmate();
    });
    if (mates) return true;
  }
  return unsafePieces(after, capture.color).some((p) => VALUE[p.type]! >= takenValue && !before.has(p.square));
}

/**
 * Whether `move` (already played to reach `post` from `pre`) is a genuine sacrifice:
 * it leaves at least one piece capturable at a loss, it wasn't just moving a piece to safety,
 * taking the piece doesn't walk into an equal or bigger counter-threat, and the piece wasn't
 * already trapped.
 */
export function isSacrifice(pre: Chess, post: Chess, move: Move): boolean {
  const mover = move.color;
  const capturedValue = move.captured ? VALUE[move.captured]! : 0;
  const unsafeAfter = unsafePieces(post, mover, capturedValue);
  if (unsafeAfter.length === 0) return false;

  // Just rescuing a piece (fewer pieces hanging than before) is not a sacrifice.
  const preMoverView = withTurn(pre, mover) ?? pre;
  const unsafeBefore = unsafePieces(preMoverView, mover);
  if (!post.inCheck() && unsafeAfter.length < unsafeBefore.length) return false;

  // If every way of taking every hanging piece runs into a bigger threat, nothing was really offered.
  const opponent = other(mover);
  const captures = post.moves({ verbose: true });
  const allProtected = unsafeAfter.every((p) =>
    captures
      .filter((c) => c.color === opponent && c.to === p.square)
      .every((c) => captureWalksIntoThreat(post, c, VALUE[p.type]!)),
  );
  if (allProtected) return false;

  // Giving up a piece that was lost anyway is not brilliant.
  const trappedBefore = unsafeBefore.filter((p) => isTrapped(preMoverView, p));
  if (trappedBefore.some((p) => p.square === move.from)) return false;
  const trappedAfter = unsafeAfter.filter((p) => isTrapped(post, p));
  if (trappedAfter.length === unsafeAfter.length) return false;

  return true;
}
