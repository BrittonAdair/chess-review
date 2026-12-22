import type { Chess, Color, Move, Square } from 'chess.js';
import { fileOf, NAME, other, pieces, relRank, square, type Piece } from './board';

/** Attacks on the king: which pieces aim at the squares around it. */

/** The king's own neighbors plus the row in front of those. */
export function kingZone(ch: Chess, color: Color): Square[] {
  const k = ch.findPiece({ type: 'k', color })[0]!;
  const f = fileOf(k);
  const r = Number(k[1]);
  const up = color === 'w' ? 1 : -1;
  const out: Square[] = [];
  for (const df of [-1, 0, 1])
    for (const dr of [-1, 0, 1, 2]) {
      const s = square(f + df, r + dr * up);
      if (s && s !== k) out.push(s);
    }
  return out;
}

/** Pieces (no pawns or king) of `by` that hit at least one square around the enemy king. */
export function aimedAtKing(ch: Chess, by: Color): Piece[] {
  const zone = kingZone(ch, other(by));
  const hit = new Set(zone.flatMap((s) => ch.attackers(s, by)));
  return pieces(ch, by).filter((p) => hit.has(p.square) && p.type !== 'p' && p.type !== 'k');
}

/** On the back two rows, away from the middle: where castling puts a king. */
export function isTuckedIn(ch: Chess, color: Color): boolean {
  const k = ch.findPiece({ type: 'k', color })[0]!;
  return relRank(k, color) <= 2 && (fileOf(k) >= 5 || fileOf(k) <= 2);
}

/** The better move brings a third (or later) piece into an attack. Captures are about the capture, not this. */
export function joinsAttack(pre: Chess, post: Chess, m: Move): { count: number } | null {
  if (m.piece === 'p' || m.piece === 'k' || m.captured) return null;
  const was = aimedAtKing(pre, m.color);
  const now = aimedAtKing(post, m.color);
  return now.length >= 3 && now.length > was.length && now.some((p) => p.square === m.to) ? { count: now.length } : null;
}

/** The move played made its own king easier to attack while enemy pieces were already aiming there. */
export function weakensKing(pre: Chess, post: Chess, m: { from: string; to: string; san: string }, me: Color): { id: 'king-pawns' | 'king-guard'; text: string } | null {
  const foes = aimedAtKing(post, other(me)).length;
  if (foes < 2) return null;
  const p = pre.get(m.from as Square)!;
  const k = pre.findPiece({ type: 'k', color: me })[0]!;
  if (p.type === 'p' && isTuckedIn(pre, me) && relRank(m.from, me) <= 3 && Math.abs(fileOf(m.from) - fileOf(k)) <= 1) {
    return { id: 'king-pawns', text: `${m.san} moves a pawn away from your king while ${foes} of their pieces aim at it.` };
  }
  if (p.type === 'n' || p.type === 'b') {
    const zone = kingZone(pre, me);
    const guarded = (c: Chess, s: string) => zone.filter((z) => c.attackers(z, me).includes(s as Square)).length;
    if (guarded(pre, m.from) >= 2 && guarded(post, m.to) === 0) {
      return { id: 'king-guard', text: `${m.san} takes a ${NAME[p.type]} away from guarding your king while ${foes} of their pieces aim at it.` };
    }
  }
  return null;
}
