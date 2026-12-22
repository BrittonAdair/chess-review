import { Chess } from 'chess.js';

/** Converts a UCI move ("g1f3", "e7e8q") to SAN in the given position; undefined if illegal. */
export function uciToSan(fen: string, uci: string): string | undefined {
  try {
    const chess = new Chess(fen);
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m.san;
  } catch {
    return undefined;
  }
}
