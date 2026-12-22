import type { Score, Side } from '../analysis/score';

/** Score exactly as UCI reports it: from the side to move's point of view. */
export type RawScore = { kind: 'cp'; value: number } | { kind: 'mate'; value: number };

export interface UciInfo {
  depth: number;
  multipv: number;
  score: RawScore;
  /** Set when the score is only a bound (aspiration window fail), not exact. */
  bound?: 'lower' | 'upper';
  pv: string[];
}

/** Parses an `info ... score ... pv ...` line. Returns null for lines without a depth and score. */
export function parseInfoLine(line: string): UciInfo | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  let depth: number | undefined;
  let multipv = 1;
  let score: RawScore | undefined;
  let bound: UciInfo['bound'];
  let pv: string[] = [];
  for (let i = 1; i < t.length; i++) {
    const tok = t[i];
    if (tok === 'depth') depth = Number(t[++i]);
    else if (tok === 'multipv') multipv = Number(t[++i]);
    else if (tok === 'score') {
      const kind = t[++i];
      const value = Number(t[++i]);
      if ((kind === 'cp' || kind === 'mate') && Number.isFinite(value)) score = { kind, value };
      if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') {
        bound = t[++i] === 'lowerbound' ? 'lower' : 'upper';
      }
    } else if (tok === 'pv') {
      pv = t.slice(i + 1);
      break;
    } else if (tok === 'string') {
      return null;
    }
  }
  if (depth === undefined || !Number.isFinite(depth) || !score) return null;
  return { depth, multipv, score, bound, pv };
}

/** Parses `bestmove e2e4 ponder e7e5`. Returns undefined for other lines, null for `bestmove (none)`. */
export function parseBestMove(line: string): string | null | undefined {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'bestmove') return undefined;
  const m = t[1];
  return !m || m === '(none)' ? null : m;
}

/** Converts a side-to-move score into our White-perspective Score. */
export function toWhiteScore(raw: RawScore, sideToMove: Side): Score {
  const other: Side = sideToMove === 'w' ? 'b' : 'w';
  if (raw.kind === 'cp') {
    const cp = sideToMove === 'w' ? raw.value : -raw.value;
    return { kind: 'cp', cp: cp === 0 ? 0 : cp }; // avoid -0
  }
  // "mate N": side to move mates in N. "mate -N" (or 0): side to move gets mated.
  return { kind: 'mate', moves: Math.abs(raw.value), winner: raw.value > 0 ? sideToMove : other };
}

export function sideToMove(fen: string): Side {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}
