import { Chess } from 'chess.js';
import type { OpeningBook } from './openings';
import { openingFamily } from './trends';

/** The deepest named book position a game reached, and the moves that got there. */
export interface OpeningTag {
  /** Full name, e.g. "Sicilian Defense: Alapin Variation". */
  name: string;
  /** Family, e.g. "Sicilian Defense". */
  family: string;
  /** Position at the end of the named line. */
  fen: string;
  /** SAN moves from the start to that position. */
  moves: string[];
  /** The last of those moves, for an arrow on a preview board. */
  lastMove: { from: string; to: string };
}

/** Moves after this are never checked: openings are decided long before. */
const MAX_PLIES = 30;

/** SAN tokens from PGN movetext (headers, comments, move numbers, NAGs and results removed). */
export function sanTokens(pgn: string): string[] {
  const body = pgn
    .replace(/^\s*\[[^\]]*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ');
  return body
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

/**
 * Finds a game's opening from its moves alone (no engine): replays the first moves and keeps the
 * deepest position the opening book names. Fast enough to tag hundreds of games at once.
 */
export function tagOpening(pgn: string, book: OpeningBook): OpeningTag | null {
  const setup = pgn.match(/^\s*\[FEN "([^"]+)"\]/m)?.[1];
  let chess: Chess;
  try {
    chess = new Chess(setup);
  } catch {
    return null;
  }
  const played: string[] = [];
  let best: OpeningTag | null = null;
  for (const token of sanTokens(pgn).slice(0, MAX_PLIES)) {
    let move;
    try {
      move = chess.move(token);
    } catch {
      break;
    }
    played.push(move.san);
    const name = book.name(chess.fen());
    if (name) {
      best = { name, family: openingFamily(name) ?? name, fen: chess.fen(), moves: [...played], lastMove: { from: move.from, to: move.to } };
    }
  }
  return best;
}
