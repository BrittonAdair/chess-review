import { Chess, type Square } from 'chess.js';
import { classifyMove, type Classification } from './classify';
import { isSacrifice } from './sacrifice';
import { buildLine, formatLine } from './line';
import { terminalEval } from './pass1';
import { expectedPoints, formatScore, type Score } from './score';
import type { Engine } from '../engine/stockfish';

/** Stockfish's verdict on one move. */
export type MoveEvaluation =
  | {
      legal: true;
      /** The move as SAN, normalized by chess.js. */
      move: string;
      uci: string;
      fenBefore: string;
      fenAfter: string;
      mover: 'white' | 'black';
      classification: Classification;
      /** Expected score (0-100) for the side that moved, before (with best play) and after this move. */
      moverWinChanceBefore: number;
      moverWinChanceAfter: number;
      /** Engine eval after the move, White's point of view ("+1.3", "-M2"). */
      engineEvalAfter: string;
      engineBest: { san: string; moverWinChance: number; line: string };
      /** The engine's best continuation after this move, as SAN text. */
      engineLineAfterMove: string;
      /** This move followed by the engine's continuation, in UCI (for mini boards). */
      lineUci: string[];
      depth: number;
    }
  | { legal: false; move: string; error: string; legalMoves: string[] };

/** Same depth as the live eval bar, so a checked move and the bar agree. */
export const TOOL_DEPTH = 18;
const LINE_PLIES = 10;

const pct = (x: number) => Math.round(x * 100);

/**
 * Validates `san` in `fen` with chess.js, then asks Stockfish for the position
 * before (best play) and after the move. The engine decides; this only packages its answer.
 */
export async function evaluateMove(engine: Engine, fen: string, san: string, depth = TOOL_DEPTH): Promise<MoveEvaluation> {
  const chess = new Chess(fen);
  const asked = san.trim();
  let m;
  try {
    m = chess.move(asked);
  } catch {
    const legalMoves = new Chess(fen).moves();
    return { legal: false, move: asked, error: `${asked} is not a legal move in this position.`, legalMoves };
  }
  const mover = m.color;
  const before = await engine.search(fen, { depth, multiPV: 1 });
  const after = terminalEval(m.after) ?? { ...(await engine.search(m.after, { depth, multiPV: 1 })), fen: m.after };
  const bestLine = before.lines[0];
  const afterLine = after.lines[0];
  if (!bestLine?.pv[0] || !afterLine) throw new Error('The engine returned no evaluation.');

  const pre = new Chess(fen);
  const post = new Chess(m.after);
  const opponent = mover === 'w' ? 'b' : 'w';
  const classified = classifyMove(
    {
      mover,
      legalMoves: pre.moves().length,
      isTheory: false,
      deliversMate: post.isCheckmate(),
      isEngineTop: bestLine.pv[0] === m.lan,
      inCheckBefore: pre.inCheck(),
      isQueenPromotion: m.promotion === 'q',
      capturedUndefended: m.captured !== undefined && !post.isAttacked(m.to as Square, opponent),
      isSacrifice: isSacrifice(pre, post, m),
    },
    { best: bestLine.score, after: afterLine.score },
  );

  const best = buildLine(fen, bestLine.pv, LINE_PLIES);
  const bestScore: Score = bestLine.score;
  return {
    legal: true,
    move: m.san,
    uci: m.lan,
    fenBefore: fen,
    fenAfter: m.after,
    mover: mover === 'w' ? 'white' : 'black',
    classification: classified.label,
    moverWinChanceBefore: pct(classified.epBefore),
    moverWinChanceAfter: pct(classified.epAfter),
    engineEvalAfter: formatScore(afterLine.score),
    engineBest: {
      san: best.moves[0]?.san ?? bestLine.pv[0],
      moverWinChance: pct(expectedPoints(bestScore, mover)),
      line: formatLine(best),
    },
    engineLineAfterMove: formatLine(buildLine(m.after, afterLine.pv, LINE_PLIES)),
    lineUci: [m.lan, ...afterLine.pv.slice(0, LINE_PLIES)],
    depth: Math.min(before.depth, 'depth' in after ? after.depth : depth) || depth,
  };
}
