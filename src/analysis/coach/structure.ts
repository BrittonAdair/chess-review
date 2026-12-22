import type { Chess, Color, Move, Square } from 'chess.js';
import { fileOf, mobility, other, pawnHits, pieces, relRank, square } from './board';

/** Weaknesses that last: pawns no pawn can defend, squares no pawn can guard, shut-in bishops. */

const pawnsOf = (ch: Chess, c: Color) => pieces(ch, c).filter((p) => p.type === 'p');

/** Pawns with no friendly pawn on either neighboring file. */
export function isolated(ch: Chess, c: Color): string[] {
  const ps = pawnsOf(ch, c);
  return ps.filter((p) => !ps.some((q) => Math.abs(fileOf(q.square) - fileOf(p.square)) === 1)).map((p) => p.square);
}

/** Files with two or more pawns of one side, by letter. */
export function doubled(ch: Chess, c: Color): string[] {
  const n: Record<string, number> = {};
  for (const p of pawnsOf(ch, c)) n[p.square[0]!] = (n[p.square[0]!] ?? 0) + 1;
  return Object.keys(n).filter((f) => n[f]! > 1);
}

export function isPassedPawn(ch: Chess, sq: string, c: Color): boolean {
  return !pawnsOf(ch, other(c)).some((p) => Math.abs(fileOf(p.square) - fileOf(sq)) <= 1 && relRank(p.square, c) > relRank(sq, c));
}

/**
 * Pawn weaknesses `c` has in `a` but not in `b`, counted by file so a pawn stepping forward isn't
 * "new". Edge pawns are left out: they often stand alone and it rarely matters.
 */
export function newWeakness(a: Chess, b: Chess, c: Color): { kind: 'isolated' | 'doubled'; at: string } | null {
  const had = new Set(isolated(b, c).map((s) => s[0]));
  const iso = isolated(a, c).find((s) => !had.has(s[0]!) && !'ah'.includes(s[0]!));
  // An isolated passed pawn is often a strength, so it isn't called a weakness.
  if (iso && !isPassedPawn(a, iso, c)) return { kind: 'isolated', at: iso };
  const dHad = doubled(b, c);
  const dbl = doubled(a, c).find((f) => !dHad.includes(f));
  return dbl ? { kind: 'doubled', at: dbl } : null;
}

/** A square on their side of the middle, held by your pawn, that no enemy pawn can ever attack. */
export function isOutpost(ch: Chess, sq: string, me: Color): boolean {
  const r = relRank(sq, me);
  if (r < 4 || r > 6 || fileOf(sq) === 0 || fileOf(sq) === 7) return false;
  if (!ch.attackers(sq as Square, me).some((s) => ch.get(s)?.type === 'p')) return false;
  return !pawnsOf(ch, other(me)).some((p) => Math.abs(fileOf(p.square) - fileOf(sq)) === 1 && relRank(p.square, me) > r);
}

/** A bishop of yours that the pawn move you played shut in. */
export function shutsIn(pre: Chess, post: Chess, from: string, me: Color): string | null {
  if (pre.get(from as Square)?.type !== 'p') return null;
  return pieces(pre, me).find((p) => p.type === 'b' && post.get(p.square)?.type === 'b' && mobility(pre, p.square) - mobility(post, p.square) >= 3 && mobility(post, p.square) <= 2)?.square ?? null;
}

/** After your pawn moved, their knight's best reply lands where that pawn could have chased it. */
export function givesOutpost(pre: Chess, post: Chess, m: { from: string; to: string }, reply: Move): boolean {
  if (pre.get(m.from as Square)?.type !== 'p' || reply.piece !== 'n' || reply.captured) return false;
  const me = other(reply.color);
  const could = [1, 2].some((k) => {
    const s = square(fileOf(m.from), Number(m.from[1]) + (me === 'w' ? k - 1 : 1 - k));
    return s !== null && pawnHits(s, me).includes(reply.to);
  });
  return could && isOutpost(post, reply.to, reply.color);
}
