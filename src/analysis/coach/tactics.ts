import { Chess, type Color, type Move } from 'chess.js';
import { isTrapped, isUnsafe } from '../sacrifice';
import type { Score } from '../score';
import { balance, isDefended, label, list, NAME, other, targetsOf, VALUE, xrays, type Piece } from './board';

export type TacticId = 'mate' | 'free-piece' | 'fork' | 'pin' | 'skewer' | 'discovered' | 'trapped' | 'defender' | 'exchange' | 'combo';

export interface Tactic {
  /** When the first move pins a piece to the king and the win comes later: the piece it pins. */
  pinned?: Piece;
  id: TacticId;
  /** Material won by the end of the line, in pawns (0 for a mate). */
  gain: number;
  /** What happens, starting with the key move: "Nc7+ forks the king on e8 and the rook on a8". */
  text: string;
  squares: string[];
  /** The line's first move, when the pattern itself comes a move or two later. */
  setup?: string;
}

interface Step {
  move: Move;
  before: Chess;
  after: Chess;
}

/** Longest stretch of the engine line we read; its tail is less reliable. */
const MAX_PLIES = 10;

function play(fen: string, pv: string[]): Step[] {
  const out: Step[] = [];
  let at = new Chess(fen);
  for (const u of pv.slice(0, MAX_PLIES)) {
    const after = new Chess(at.fen());
    try {
      const move = after.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      out.push({ move, before: at, after });
    } catch {
      break;
    }
    at = after;
  }
  return out;
}

/** What the side to move still gets by finishing trades that were under way in the last few moves. */
function pendingGain(steps: Step[], n: number): number {
  const squares = new Set(steps.slice(Math.max(0, n - 3), n).filter((s) => s.move.captured).map((s) => s.move.to));
  const ch = new Chess(steps[n - 1]!.after.fen());
  return Math.max(0, ...[...squares].map((sq) => trade(ch, sq)));
}

/** What the side to move gains by capturing on `sq`, cheapest piece first, stopping when it stops paying. */
export function trade(ch: Chess, sq: string): number {
  const m = ch
    .moves({ verbose: true })
    .filter((x) => x.to === sq && x.captured)
    .sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0];
  if (!m) return 0;
  ch.move(m);
  const v = VALUE[m.captured!] - Math.max(0, trade(ch, sq));
  ch.undo();
  return v;
}

/**
 * Material the side to move wins over the line, counted after the opponent's last reply in it.
 * A line can stop halfway through a trade, so what's still there to take back is counted too.
 * Longer lines must still show it two moves apart: a piece won and then lost back wins nothing.
 */
export function lineGain(fen: string, pv: string[]): number {
  const steps = play(fen, pv);
  if (!steps.length) return 0;
  const me = steps[0]!.move.color;
  const even = steps.length - (steps.length % 2);
  const start = balance(steps[0]!.before, me);
  if (even === 0) return balance(steps[0]!.after, me) - start;
  const at = (n: number) => balance(steps[n - 1]!.after, me) - start + pendingGain(steps, n);
  if (even < 6) return at(even);
  const end = Math.min(at(even), at(even - 2));
  // A win that shows by the sixth half-move and holds for two more counts, even if the line then
  // stops in the middle of something else.
  return even > 6 ? Math.max(end, Math.min(at(4), at(6))) : end;
}

/**
 * Names the tactic in an engine line, for the side to move at `fen`. A pattern only counts if the
 * line cashes it in: the forked, pinned, or trapped piece is actually taken later. Null when the
 * line wins nothing.
 */
export function findTactic(fen: string, pv: string[], score?: Score): Tactic | null {
  const steps = play(fen, pv);
  const first = steps[0];
  if (!first) return null;
  const me = first.move.color;
  if (score?.kind === 'mate' && score.winner === me && score.moves > 0) {
    return { id: 'mate', gain: 0, text: score.moves === 1 ? `${first.move.san} is checkmate` : `${first.move.san} forces mate in ${score.moves}`, squares: [first.move.to] };
  }
  const gain = lineGain(fen, pv);
  if (gain < 1) return null;
  for (let i = 0; i < Math.min(steps.length, 5); i += 2) {
    const t = patternAt(steps, i, me);
    if (t) return { ...t, gain, ...(i > 0 ? { setup: first.move.san, pinned: pinsToKing(first.before, first.after, me)?.piece } : {}) };
    // Simplest story: after the first move, a pawn that isn't defended well enough just gets taken.
    const s = steps[i]!;
    const prev = steps[i - 1]?.move;
    if (i > 0 && s.move.captured === 'p' && !(prev?.captured && prev.to === s.move.to) && trade(new Chess(s.after.fen()), s.move.to) <= 0)
      return { id: 'exchange', gain, setup: first.move.san, pinned: pinsToKing(first.before, first.after, me)?.piece, text: `${s.move.san} wins the pawn on ${s.move.to}`, squares: [s.move.to] };
  }
  // A straight win on one square: count only the captures made there.
  if (first.move.captured) {
    let net = 0;
    let n = 0;
    for (const s of steps) {
      if (s.move.to !== first.move.to || !s.move.captured) break;
      net += (s.move.color === me ? 1 : -1) * VALUE[s.move.captured];
      n++;
    }
    if (net >= 1) {
      const p = { type: first.move.captured, square: first.move.to };
      const cost = n === 2 ? ` for a ${NAME[first.move.piece]}` : n > 2 ? ', counting every trade there' : '';
      return { id: 'exchange', gain, text: `${first.move.san} wins the ${label(p)}${cost}`, squares: [first.move.to] };
    }
  }
  return { id: 'combo', gain, text: `${first.move.san} starts a sequence that wins material`, squares: [first.move.to] };
}

function patternAt(steps: Step[], i: number, me: Color): Omit<Tactic, 'gain'> | null {
  const { move, before, after } = steps[i]!;
  const them = other(me);
  const later = steps.slice(i + 1).filter((s) => s.move.color === me && s.move.captured);
  // Follow a piece as it runs: a pinned knight that steps away and is taken there was still caught.
  const taken = (sq: string) => {
    let at = sq;
    for (const s of steps.slice(i + 1)) {
      if (s.move.color === me) {
        if (s.move.to === at) return true;
      } else if (s.move.from === at) at = s.move.to;
    }
    return false;
  };

  // Taking back in a trade isn't winning a free piece.
  const prev = steps[i - 1]?.move;
  const takesBack = prev?.captured !== undefined && prev.to === move.to;
  if (move.captured && move.captured !== 'p' && !takesBack && !before.isAttacked(move.to, them)) {
    const p = { type: move.captured, square: move.to };
    return { id: 'free-piece', text: `${move.san} takes the undefended ${label(p)}`, squares: [move.to] };
  }

  // Fork: the moved piece hits two things worth hitting, can't be taken for free, and collects one.
  const mover = after.get(move.to)!;
  const at: Piece = { ...mover, square: move.to };
  if (!isUnsafe(after, at)) {
    const hits = targetsOf(after, move.to).filter((t) => t.type === 'k' || (t.type !== 'p' && (VALUE[t.type] > VALUE[mover.type] || !isDefended(after, t))));
    if (hits.length >= 2 && later.some((s) => s.move.from === move.to && hits.some((h) => h.square === s.move.to))) {
      return { id: 'fork', text: `${move.san} forks the ${list(hits.map(label))}`, squares: [move.to, ...hits.map((h) => h.square)] };
    }
  }

  // Pins and skewers that this move created.
  const had = new Set(xrays(before, me).map((r) => r.slider.square + r.front.square + r.back.square));
  for (const r of xrays(after, me)) {
    if (had.has(r.slider.square + r.front.square + r.back.square)) continue;
    const squares = [r.slider.square, r.front.square, r.back.square];
    if (r.front.type !== 'k' && r.front.type !== 'p' && VALUE[r.back.type] > VALUE[r.front.type] && taken(r.front.square)) {
      return { id: 'pin', text: `${move.san} pins the ${label(r.front)} to the ${NAME[r.back.type]}`, squares };
    }
    if (VALUE[r.front.type] > VALUE[r.back.type] && r.back.type !== 'p' && VALUE[r.front.type] >= 5 && taken(r.back.square)) {
      return { id: 'skewer', text: `${move.san} skewers the ${label(r.front)} and the ${label(r.back)} behind it`, squares };
    }
  }

  // Discovered attack: moving away opened a line for a different piece.
  for (const t of targetsBehind(before, after, move, me)) {
    if (taken(t.target.square) || (t.target.type === 'k' && later.some((s) => s.move.from === move.to))) {
      return { id: 'discovered', text: `${move.san} uncovers the ${label(t.by)} against the ${label(t.target)}`, squares: [move.to, t.by.square, t.target.square] };
    }
  }

  // The move took a defender, and what it was guarding falls next.
  if (move.captured) {
    const next = later.find((s) => s.move.captured !== 'p' && before.attackers(s.move.to, them).includes(move.to) && s.move.to !== move.to);
    if (next) {
      const p = { type: next.move.captured!, square: next.move.to };
      return { id: 'defender', text: `${move.san} removes the defender of the ${label(p)}`, squares: [move.to, next.move.to] };
    }
  }

  // Trapped: a piece under attack with no safe square left.
  if (!after.inCheck()) {
    const p = targetsAll(after, them).find((t) => taken(t.square) && isTrapped(after, t) && !isTrapped(before, t));
    if (p) return { id: 'trapped', text: `${move.san} traps the ${label(p)}`, squares: [move.to, p.square] };
  }
  return null;
}

/**
 * A pin to the king that `move` makes, whether or not it wins material: the pinned piece isn't a
 * pawn, and the pinning piece can't just be taken.
 */
export function pinsToKing(before: Chess, after: Chess, me: Color): { by: Piece; piece: Piece } | null {
  const had = new Set(xrays(before, me).filter((r) => r.back.type === 'k').map((r) => r.front.square));
  const r = xrays(after, me).find((x) => x.back.type === 'k' && x.front.type !== 'p' && !had.has(x.front.square) && trade(new Chess(after.fen()), x.slider.square) <= 0);
  return r ? { by: r.slider, piece: r.front } : null;
}

const targetsAll = (ch: Chess, them: Color): Piece[] =>
  ch
    .board()
    .flat()
    .filter((p): p is NonNullable<typeof p> => p !== null && p.color === them && p.type !== 'p' && p.type !== 'k');

function targetsBehind(before: Chess, after: Chess, move: Move, me: Color) {
  const out: { by: Piece; target: Piece }[] = [];
  for (const target of after.board().flat()) {
    if (!target || target.color === me || target.type === 'p') continue;
    const was = before.attackers(target.square, me);
    for (const sq of after.attackers(target.square, me)) {
      const by = after.get(sq)!;
      if (sq === move.to || was.includes(sq) || !['b', 'r', 'q'].includes(by.type)) continue;
      if (target.type === 'k' || VALUE[target.type] > VALUE[by.type] || !isDefended(after, target)) out.push({ by: { ...by, square: sq }, target });
    }
  }
  return out;
}
