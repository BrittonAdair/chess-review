import { Chess, type Square } from 'chess.js';
import type { Ply } from '../game/types';
import type { MoveFacts } from './classify';
import type { OpeningBook } from './openings';
import { isSacrifice } from './sacrifice';
import type { PositionEval } from './score';

const worth = (p: string) => (p === 'b' ? 'n' : p);

/** Derives the board facts the classifier needs for one move. */
export function moveFacts(ply: Ply, before: PositionEval, book: OpeningBook, prev?: Ply): MoveFacts {
  const pre = new Chess(ply.fenBefore);
  const post = new Chess(ply.fenAfter);
  const opponent = ply.color === 'w' ? 'b' : 'w';
  return {
    mover: ply.color,
    legalMoves: pre.moves().length,
    isTheory: book.has(ply.fenAfter),
    deliversMate: post.isCheckmate(),
    isEngineTop: before.lines[0]?.pv[0] === ply.uci,
    inCheckBefore: pre.inCheck(),
    isQueenPromotion: ply.promotion === 'q',
    // If the opponent cannot recapture on the destination square, the captured piece was undefended.
    capturedUndefended: ply.captured !== undefined && !post.isAttacked(ply.to as Square, opponent),
    isEvenRecapture: ply.captured !== undefined && prev?.to === ply.to && prev.captured !== undefined && worth(prev.captured) === worth(ply.captured),
    isSacrifice: sacrificeOf(pre, post, ply),
  };
}

/** A move's sacrifice check depends only on the move, and the review reruns after every new eval. */
const known = new WeakMap<Ply, boolean>();

function sacrificeOf(pre: Chess, post: Chess, ply: Ply): boolean {
  let is = known.get(ply);
  if (is === undefined) {
    const move = new Chess(ply.fenBefore).move({ from: ply.from, to: ply.to, promotion: ply.promotion });
    is = isSacrifice(pre, post, move);
    known.set(ply, is);
  }
  return is;
}
