import { Chess, type Square } from 'chess.js';
import type { Ply } from '../game/types';
import type { MoveFacts } from './classify';
import type { OpeningBook } from './openings';
import { isSacrifice } from './sacrifice';
import type { PositionEval } from './score';

/** Derives the board facts the classifier needs for one move. */
export function moveFacts(ply: Ply, before: PositionEval, book: OpeningBook): MoveFacts {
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
    isSacrifice: sacrificeOf(pre, post, ply),
  };
}

function sacrificeOf(pre: Chess, post: Chess, ply: Ply): boolean {
  const move = new Chess(ply.fenBefore).move({ from: ply.from, to: ply.to, promotion: ply.promotion });
  return isSacrifice(pre, post, move);
}
