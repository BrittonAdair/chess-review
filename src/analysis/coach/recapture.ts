import { Chess, type Move, type Square } from 'chess.js';
import type { Ply } from '../../game/types';
import { label, NAME, VALUE } from './board';
import { doubled } from './structure';

/** Ways to take back on `sq`, for the side to move. */
const takesBack = (ch: Chess, sq: string): Move[] => ch.moves({ verbose: true }).filter((m) => m.to === sq && m.captured);

/**
 * If the only way to take back after `capture` is with a pawn that ends up doubled, says so, along
 * with a piece that looks like it guards the square but is pinned to the king.
 */
export function pawnOnlyRecapture(after: Chess, capture: Move): { pawn: Move; pinned: string | null } | null {
  if (!capture.captured || capture.captured === 'p' || VALUE[capture.captured] < VALUE[capture.piece]) return null;
  const back = takesBack(after, capture.to);
  if (!back.length || !back.every((m) => m.piece === 'p')) return null;
  const me = back[0]!.color;
  const had = doubled(after, me);
  const wrecks = back.every((m) => {
    const c = new Chess(after.fen());
    c.move(m);
    return doubled(c, me).some((f) => !had.includes(f));
  });
  if (!wrecks) return null;
  // Guards that can't legally take: they'd uncover their own king.
  const guard = after.inCheck() ? undefined : after.attackers(capture.to, me).find((s) => !['p', 'k'].includes(after.get(s)!.type));
  return { pawn: back[0]!, pinned: guard ? label({ type: after.get(guard)!.type, square: guard }) : null };
}

/** The played move leaves only a pawn to take back with, and the better move would have kept a piece for it. */
export function spoilsRecapture(ply: Ply, replyUci: string, best: Move, afterBest: Chess): { text: string; squares: string[] } | null {
  const go = (fen: string) => {
    const c = new Chess(fen);
    try {
      return { c, m: c.move({ from: replyUci.slice(0, 2), to: replyUci.slice(2, 4), promotion: replyUci[4] }) };
    } catch {
      return null;
    }
  };
  const now = go(ply.fenAfter);
  const bad = now && pawnOnlyRecapture(now.c, now.m);
  if (!now || !bad) return null;
  const then = go(afterBest.fen());
  const piece = then && takesBack(then.c, now.m.to).find((m) => m.piece !== 'p' && m.piece !== 'k');
  if (!piece) return null;
  const x = now.m.san;
  const why = bad.pinned ? `your ${bad.pinned} can't take back, because it's pinned to the king. You'd have to use the pawn on ${bad.pawn.from}` : `you'd have to take back with the pawn on ${bad.pawn.from}`;
  return {
    text: `After ${x}, ${why}, which doubles your pawns. After ${best.san}, the ${NAME[piece.piece]} could take back instead.`,
    squares: [ply.to, now.m.to as Square, bad.pawn.from],
  };
}
