import type { TimeControl } from './clock';

export type Color = 'white' | 'black';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface PlayerInfo {
  name: string;
  rating?: number;
}

/** Everything we know about a game before parsing its moves. */
export interface GameMeta {
  id: string;
  source: 'chesscom' | 'lichess' | 'pgn' | 'fen';
  white: PlayerInfo;
  black: PlayerInfo;
  result: GameResult;
  /** How the game ended, e.g. "resigned", "checkmated", "timeout", "agreed". */
  resultDetail?: string;
  /** Human-readable time control, e.g. "3+2", "10 min", "1 day/move". */
  timeControl?: string;
  timeClass?: string;
  /** Epoch milliseconds. */
  date?: number;
  myColor: Color;
  url?: string;
  pgn?: string;
  fen?: string;
}

/** One half-move of the game. */
export interface Ply {
  /** 1-based ply index; position index `ply` is the position after this move. */
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  from: string;
  to: string;
  /** UCI notation, e.g. "e2e4", "e7e8q"; matches engine PV moves. */
  uci: string;
  /** Piece type captured, if any ('p', 'n', 'b', 'r', 'q'). */
  captured?: string;
  /** Promotion piece type, if any. */
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  /** Seconds left on the mover's clock after this move (from the PGN), if recorded. */
  clock?: number;
  /** Seconds the mover spent on this move (clock before + increment - clock after), if known. */
  timeSpent?: number;
}

export interface ParsedGame {
  meta: GameMeta;
  startFen: string;
  plies: Ply[];
  /** Starting time and increment, when the game has a normal (non-daily) time control. */
  timeControl?: TimeControl;
}

export type Outcome = 'win' | 'loss' | 'draw' | 'unknown';

export function outcomeFor(result: GameResult, color: Color): Outcome {
  if (result === '1/2-1/2') return 'draw';
  if (result === '*') return 'unknown';
  const whiteWon = result === '1-0';
  return whiteWon === (color === 'white') ? 'win' : 'loss';
}
