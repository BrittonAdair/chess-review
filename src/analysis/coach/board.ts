import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

/** Small board helpers shared by the coach's pattern rules. */

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export interface Piece {
  square: Square;
  type: PieceSymbol;
  color: Color;
}

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const label = (p: { type: PieceSymbol; square: string }) => `${NAME[p.type]} on ${p.square}`;
export const list = (xs: string[]) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);
/** Rank counted from `c`'s own side, 1 to 8. */
export const relRank = (sq: string, c: Color) => (c === 'w' ? Number(sq[1]) : 9 - Number(sq[1]));
export const fileOf = (sq: string) => sq.charCodeAt(0) - 97;

export function square(file: number, rank: number): Square | null {
  return file >= 0 && file < 8 && rank >= 1 && rank <= 8 ? (`${String.fromCharCode(97 + file)}${rank}` as Square) : null;
}

export function pieces(ch: Chess, color?: Color): Piece[] {
  return ch
    .board()
    .flat()
    .filter((p): p is NonNullable<typeof p> => p !== null && (!color || p.color === color));
}

/** Material balance in pawns from `me`'s side (kings excluded). */
export function balance(ch: Chess, me: Color): number {
  return pieces(ch).reduce((s, p) => (p.type === 'k' ? s : s + (p.color === me ? VALUE[p.type] : -VALUE[p.type])), 0);
}

/** The same position with `color` to move, or null when that would be illegal (a king could be taken). */
export function withTurn(ch: Chess, color: Color): Chess | null {
  if (ch.turn() === color) return ch;
  const f = ch.fen().split(' ');
  f[1] = color;
  f[3] = '-';
  try {
    const c = new Chess(f.join(' '));
    const k = c.findPiece({ type: 'k', color: other(color) })[0];
    return k && c.isAttacked(k, color) ? null : c;
  } catch {
    return null;
  }
}

/** Squares a pawn of `color` on `sq` attacks. */
export function pawnHits(sq: string, color: Color): Square[] {
  const r = Number(sq[1]) + (color === 'w' ? 1 : -1);
  return [square(fileOf(sq) - 1, r), square(fileOf(sq) + 1, r)].filter((s): s is Square => s !== null);
}

/** Enemy pieces that the piece on `from` attacks. */
export function targetsOf(ch: Chess, from: Square): Piece[] {
  const me = ch.get(from)?.color;
  if (!me) return [];
  return pieces(ch, other(me)).filter((p) => ch.attackers(p.square, me).includes(from));
}

export const isDefended = (ch: Chess, p: Piece) => ch.attackers(p.square, p.color).length > 0;

const DIRS: Partial<Record<PieceSymbol, [number, number][]>> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
DIRS.q = [...DIRS.b!, ...DIRS.r!];

export interface Ray {
  slider: Piece;
  /** First and second piece hit along the line, both enemy pieces. */
  front: Piece;
  back: Piece;
}

/** Lines where one of `me`'s sliders looks through one enemy piece at another. */
export function xrays(ch: Chess, me: Color): Ray[] {
  const out: Ray[] = [];
  for (const s of pieces(ch, me)) {
    for (const [df, dr] of DIRS[s.type] ?? []) {
      const hit: Piece[] = [];
      for (let k = 1; k < 8 && hit.length < 2; k++) {
        const sq = square(fileOf(s.square) + df * k, Number(s.square[1]) + dr * k);
        if (!sq) break;
        const p = ch.get(sq);
        if (!p) continue;
        if (p.color === me) break;
        hit.push({ ...p, square: sq });
      }
      if (hit.length === 2) out.push({ slider: s, front: hit[0]!, back: hit[1]! });
    }
  }
  return out;
}

/** How many squares the piece on `sq` can go to if its side is to move. */
export function mobility(ch: Chess, sq: Square): number {
  const c = ch.get(sq)?.color;
  const b = c && withTurn(ch, c);
  return b ? b.moves({ square: sq, verbose: true }).length : 0;
}
