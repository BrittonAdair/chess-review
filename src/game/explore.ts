import { Chess, type Square } from 'chess.js';
import type { LineMove } from '../analysis/line';
import { fenAt } from './parse';
import type { ParsedGame } from './types';

/**
 * Explore mode: a single temporary side line branching off the game.
 * `cursor` = how many side-line moves are shown (0 = the branch position itself).
 */
export interface ExploreState {
  /** Game position index the line starts from. */
  baseIndex: number;
  /** Game position index to return to when leaving explore mode. */
  returnIndex: number;
  moves: LineMove[];
  cursor: number;
}

export function exploreFen(game: ParsedGame, ex: ExploreState): string {
  return ex.cursor === 0 ? fenAt(game, ex.baseIndex) : (ex.moves[ex.cursor - 1]?.fenAfter ?? fenAt(game, ex.baseIndex));
}

/** Plays from→to in `fen` if legal. Returns null for illegal moves. */
export function tryMove(fen: string, from: string, to: string, promotion?: string): LineMove | null {
  const chess = new Chess(fen);
  const moveNumber = chess.moveNumber();
  try {
    const m = chess.move({ from, to, promotion: promotion ?? 'q' });
    return { san: m.san, uci: m.lan, from: m.from, to: m.to, color: m.color, moveNumber, fenAfter: m.after };
  } catch {
    return null;
  }
}

/** Plays a UCI move ("e2e4", "e7e8q") in `fen`. */
export function tryUci(fen: string, uci: string): LineMove | null {
  return tryMove(fen, uci.slice(0, 2), uci.slice(2, 4), uci[4]);
}

/** True if moving from→to is a pawn promotion (so the player must pick a piece). */
export function isPromotion(fen: string, from: string, to: string): boolean {
  const chess = new Chess(fen);
  return chess.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && m.promotion !== undefined);
}

/** Legal destination squares for the piece on `square` (empty if it is not that side's turn). */
export function legalTargets(fen: string, square: string): { to: string; capture: boolean }[] {
  const chess = new Chess(fen);
  return chess
    .moves({ square: square as Square, verbose: true })
    .filter((m, i, all) => all.findIndex((o) => o.to === m.to) === i)
    .map((m) => ({ to: m.to, capture: m.captured !== undefined }));
}

export function sideToMoveColor(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

export interface Navigation {
  explore: ExploreState | null;
  index: number;
}

/**
 * Applies a move made on the board. Playing the game's own next move just advances the game;
 * playing the side line's next move just advances the line; anything else (re)starts the line
 * from the current position, dropping whatever came after it.
 */
export function applyBoardMove(game: ParsedGame, nav: Navigation, move: LineMove): Navigation {
  const { explore, index } = nav;
  if (!explore) {
    if (game.plies[index]?.uci === move.uci) return { explore: null, index: index + 1 };
    return { explore: { baseIndex: index, returnIndex: index, moves: [move], cursor: 1 }, index };
  }
  const next = explore.moves[explore.cursor];
  if (next?.uci === move.uci) return { explore: { ...explore, cursor: explore.cursor + 1 }, index };
  return {
    explore: { ...explore, moves: [...explore.moves.slice(0, explore.cursor), move], cursor: explore.cursor + 1 },
    index,
  };
}
