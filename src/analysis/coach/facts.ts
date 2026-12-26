import { Chess, type Color, type Square } from 'chess.js';
import type { Ply } from '../../game/types';
import { fileOf, label, NAME, other, pieces, VALUE, withTurn, xrays, type Piece } from './board';
import { gamePhase } from '../phase';
import { offeredPiece } from '../sacrifice';
import { pawnOnlyRecapture } from './recapture';
import { trade } from './tactics';

/**
 * What a move visibly does: things anyone can check on the board, never a guess at why it's good.
 * Each is a phrase after "It", from the mover's side ("defends your knight on c6").
 */
export interface Fact {
  id: string;
  text: string;
}

/** What `by` could win by capturing on `sq` if it were their move. Null when that can't be asked (a check is on). */
function atRisk(ch: Chess, sq: string, by: Color): number | null {
  const b = withTurn(ch, by);
  return b && b.get(sq as Square) ? trade(new Chess(b.fen()), sq) : null;
}

const asMove = (pre: Chess, ply: Ply) => new Chess(pre.fen()).move({ from: ply.from, to: ply.to, promotion: ply.promotion });

/** Pieces pinned to `c`'s own king. */
const pinned = (ch: Chess, c: Color): Piece[] => xrays(ch, other(c)).filter((r) => r.back.type === 'k' && r.front.type !== 'p').map((r) => r.front);

/** A mate in one `by` would have if it were their move. */
function mateIn1(ch: Chess, by: Color): { san: string; lan: string } | null {
  const b = withTurn(ch, by);
  return b?.moves({ verbose: true }).find((m) => m.san.endsWith('#')) ?? null;
}

/**
 * Why a brilliant move works: the piece it gives up, and your answer if they take it. The answer is
 * only named when the engine's own line goes that way. `pv` is the engine's line after the move.
 */
export function sacrificeFact(ply: Ply, pv: string[] | undefined): Fact | null {
  const p = offeredPiece(new Chess(ply.fenBefore), new Chess(ply.fenAfter), asMove(new Chess(ply.fenBefore), ply));
  if (!p) return null;
  const what = `lets them take your ${NAME[p.type as 'n']} on ${p.square}`;
  const c = new Chess(ply.fenAfter);
  const play = (u?: string) => (u ? c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san : null);
  try {
    if (pv?.[0]?.slice(2, 4) !== p.square) return { id: 'sacrifice', text: `${what}, but the engine says they do better leaving it alone` };
    const take = play(pv[0]);
    const answer = play(pv[1]);
    return { id: 'sacrifice', text: answer ? `${what}, because after ${take} you have ${answer}` : what };
  } catch {
    return { id: 'sacrifice', text: what };
  }
}

export function moveFactsShown(ply: Ply, prev: Ply | undefined, max = 2): Fact[] {
  const pre = new Chess(ply.fenBefore);
  const post = new Chess(ply.fenAfter);
  const me = ply.color;
  const them = other(me);
  const out: Fact[] = [];
  const add = (id: string, text: string) => out.push({ id, text });
  const type = pre.get(ply.from as Square)!.type;
  const castled = type === 'k' && Math.abs(fileOf(ply.from) - fileOf(ply.to)) === 2;

  if (post.isCheckmate()) return [{ id: 'mate', text: 'is checkmate' }];

  if (!pre.inCheck()) {
    const threat = mateIn1(pre, them);
    // Only theirs to stop if they really can't mate now.
    if (threat && !post.moves({ verbose: true }).some((m) => m.san.endsWith('#'))) add('stops-mate', `stops ${threat.san}`);
  }

  if (ply.captured) {
    const what = NAME[ply.captured as 'p'];
    const back = trade(new Chess(ply.fenAfter), ply.to);
    const v = VALUE[ply.captured as 'p'];
    if (prev?.captured && prev.to === ply.to) add('recapture', `takes back on ${ply.to}`);
    else if (back <= 0) add('free', `takes an undefended ${what}`);
    else if (v - back >= 1) add('wins', `wins material: your ${NAME[type]} for their ${what}`);
    else if (v === back && pawnOnlyRecapture(post, asMove(pre, ply))) add('doubles', `leaves only a pawn to take back on ${ply.to}, which doubles their pawns`);
    else if (v === back) add('even', `trades evenly on ${ply.to}`);
  }

  // Pins made and broken. A new pin only counts if the pinning piece can't simply be taken.
  const wasPinned = new Set(pinned(pre, me).map((p) => p.square));
  const stillPinned = new Set(pinned(post, me).map((p) => p.square));
  const freed = [...wasPinned].find((s) => !stillPinned.has(s) && post.get(s)?.color === me);
  if (freed) add('unpin', `breaks the pin on your ${label({ type: post.get(freed)!.type, square: freed })}`);
  const theirsBefore = new Set(pinned(pre, them).map((p) => p.square));
  for (const r of xrays(post, me)) {
    if (r.back.type !== 'k' || r.front.type === 'p' || theirsBefore.has(r.front.square)) continue;
    if ((trade(new Chess(ply.fenAfter), r.slider.square) ?? 0) > 0) continue;
    add('pin', `pins their ${label(r.front)} to the king`);
    break;
  }

  // Safety: compare what they could win before and after.
  if (!pre.inCheck() && type !== 'k' && type !== 'p' && !ply.captured) {
    const was = atRisk(pre, ply.from, them);
    const now = trade(new Chess(ply.fenAfter), ply.to);
    if (was !== null && was >= 1 && now <= 0) add('escape', `moves your ${NAME[type]} out of danger`);
  }
  if (!pre.inCheck()) {
    const saved = pieces(pre, me).find((p) => {
      if (p.type === 'k' || p.square === ply.from || post.get(p.square)?.color !== me) return false;
      const was = atRisk(pre, p.square, them);
      return was !== null && was >= 1 && trade(new Chess(ply.fenAfter), p.square) <= 0 && post.attackers(p.square, me).includes(ply.to as Square) && !pre.attackers(p.square, me).includes(ply.from as Square);
    });
    if (saved) add('defend', `defends your ${label(saved)}`);
  }

  // What it threatens to win next, if they did nothing.
  if (!post.inCheck() && !ply.captured) {
    const hit = pieces(post, them)
      .filter((p) => p.type !== 'k' && p.type !== 'p' && post.attackers(p.square, me).includes(ply.to as Square))
      .filter((p) => (atRisk(post, p.square, me) ?? 0) >= 1 && (atRisk(pre, p.square, me) ?? 0) < 1);
    if (hit.length && trade(new Chess(ply.fenAfter), ply.to) <= 0) add('threat', hit.length > 1 ? `attacks two pieces at once: their ${hit.slice(0, 2).map(label).join(' and ')}` : `threatens to win their ${label(hit[0]!)}`);
  }

  if (castled) add('castle', 'castles, which tucks your king away');
  else if (pre.inCheck()) add('check', 'gets your king out of check');
  if (type === 'r' && !post.inCheck() && gamePhase(ply.fenBefore) !== 'endgame' && fileOf(ply.from) !== fileOf(ply.to) && !pieces(pre).some((p) => p.type === 'p' && p.square[0] === ply.to[0])) add('file', `puts the rook on the open ${ply.to[0]}-file`);
  return out.slice(0, max);
}
