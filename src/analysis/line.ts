import { Chess } from 'chess.js';

export interface LineMove {
  san: string;
  /** UCI notation, e.g. "e2e4", "e7e8q". */
  uci: string;
  from: string;
  to: string;
  color: 'w' | 'b';
  moveNumber: number;
  fenAfter: string;
}

export interface Line {
  startFen: string;
  moves: LineMove[];
}

/** Longest line we animate; long PVs get hard to follow and their tail is less reliable. */
export const MAX_LINE_PLIES = 12;

/**
 * Plays an engine PV (UCI moves) from `startFen` with chess.js, validating every move.
 * Stops at the first illegal move or after `maxPlies`.
 */
export function buildLine(startFen: string, uciMoves: string[], maxPlies = MAX_LINE_PLIES): Line {
  const chess = new Chess(startFen);
  const moves: LineMove[] = [];
  for (const uci of uciMoves.slice(0, maxPlies)) {
    const moveNumber = chess.moveNumber();
    try {
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      moves.push({ san: m.san, uci: m.lan, from: m.from, to: m.to, color: m.color, moveNumber, fenAfter: m.after });
    } catch {
      break;
    }
  }
  return { startFen, moves };
}

/** "15. Qc7 Nxb5 16. Bxb5+" style text for a line. */
export function formatLine(line: Line): string {
  return line.moves
    .map((m, i) => {
      if (m.color === 'w') return `${m.moveNumber}. ${m.san}`;
      return i === 0 ? `${m.moveNumber}... ${m.san}` : m.san;
    })
    .join(' ');
}
