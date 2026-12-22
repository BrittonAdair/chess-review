import { Chess, type Move, type Square } from 'chess.js';
import { fileOf, label, list, mobility, NAME, other, pawnHits, pieces, relRank, square, withTurn, type Piece } from './board';

/** Every reason to push a pawn that the coach can recognize, most forcing first. */
export type PawnId =
  | 'pawn-capture'
  | 'pawn-promote'
  | 'pawn-kick'
  | 'pawn-break'
  | 'pawn-storm'
  | 'pawn-center'
  | 'pawn-restrict'
  | 'pawn-luft'
  | 'pawn-support'
  | 'pawn-open'
  | 'pawn-space';

export interface PawnPurpose {
  id: PawnId;
  /** Continues "a4 ...": "keeps the knight out of b5". */
  text: string;
  squares: string[];
}

export function isPassed(ch: Chess, sq: string, me: 'w' | 'b'): boolean {
  const f = fileOf(sq);
  return !pieces(ch, other(me)).some((p) => p.type === 'p' && Math.abs(fileOf(p.square) - f) <= 1 && relRank(p.square, me) > relRank(sq, me));
}

/**
 * What a pawn move does. The same push can serve several purposes (a3 can make luft and keep a
 * knight off b4), so this returns all of them.
 */
export function pawnPurposes(fen: string, uci: string): PawnPurpose[] {
  const pre = new Chess(fen);
  const post = new Chess(fen);
  let m: Move;
  try {
    m = post.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return [];
  }
  if (m.piece !== 'p') return [];
  const me = m.color;
  const them = other(me);
  const rank = relRank(m.to, me);
  const out: PawnPurpose[] = [];
  const add = (id: PawnId, text: string, squares: string[] = [m.to]) => out.push({ id, text, squares });
  const hits = pawnHits(m.to, me);
  const enemy = hits.map((s) => ({ ...post.get(s), square: s })).filter((p): p is Piece => p.color === them);

  if (m.captured) add('pawn-capture', `takes the ${NAME[m.captured]}`);
  if (m.promotion) add('pawn-promote', 'promotes');
  else if (rank >= 5 && isPassed(post, m.to, me)) add('pawn-promote', 'pushes a passed pawn toward promotion');

  const kicked = enemy.filter((p) => p.type !== 'p');
  if (kicked.length) add('pawn-kick', `attacks the ${list(kicked.map(label))}, so it has to react`, [m.to, ...kicked.map((p) => p.square)]);

  // A break offers a pawn trade: it hits an enemy pawn (they hit each other).
  const breaks = m.captured ? [] : enemy.filter((p) => p.type === 'p');
  if (breaks.length) add('pawn-break', `challenges the ${list(breaks.map(label))} and opens lines if they trade`, [m.to, ...breaks.map((p) => p.square)]);

  const king = post.findPiece({ type: 'k', color: them })[0]!;
  const castled = relRank(king, them) <= 2 && (fileOf(king) >= 5 || fileOf(king) <= 2);
  if (castled && rank >= 4 && Math.abs(fileOf(king) - fileOf(m.to)) <= 1) add('pawn-storm', `advances on their king on ${king}`, [m.to, king]);

  if ('de'.includes(m.to[0]!) && rank === 4) add('pawn-center', 'takes a share of the center');
  else if ('cf'.includes(m.to[0]!) && rank === 4 && hits.some((s) => 'de'.includes(s[0]!))) add('pawn-center', `fights for ${hits.find((s) => 'de'.includes(s[0]!))}`);

  // Prevention: squares the pawn now guards that an enemy piece could have moved to safely.
  const mine = new Set(pieces(pre, me).filter((p) => p.type === 'p').flatMap((p) => pawnHits(p.square, me)));
  const theirs = withTurn(pre, them);
  if (theirs && rank <= 5) {
    const visits = theirs.moves({ verbose: true }).filter((v) => v.piece !== 'p' && v.piece !== 'k' && hits.includes(v.to) && !mine.has(v.to) && relRank(v.to, me) <= 5);
    const kept = [...new Map(visits.map((v) => [v.from + v.to, v])).values()];
    if (kept.length) {
      const v = kept[0]!;
      add('pawn-restrict', `keeps the ${NAME[v.piece]} on ${v.from} out of ${v.to}`, [m.to, ...new Set(kept.map((k) => k.to))]);
    }
  }

  // Luft: an escape square for a castled king that had none.
  const home = pre.findPiece({ type: 'k', color: me })[0]!;
  if (relRank(home, me) === 1 && fileOf(home) !== 4 && relRank(m.from, me) === 2 && Math.abs(fileOf(home) - fileOf(m.from)) <= 1) {
    const second = Number(home[1]) + (me === 'w' ? 1 : -1);
    const shut = [-1, 0, 1].every((d) => {
      const s = square(fileOf(home) + d, second);
      return !s || pre.get(s)?.color === me;
    });
    if (shut) add('pawn-luft', 'gives your king an escape square, so no back-rank mates', [m.from, home]);
  }

  const held = hits
    .map((s) => ({ ...post.get(s), square: s }))
    .filter((p): p is Piece => p.color === me && p.type !== 'k' && pre.isAttacked(p.square, them) && pre.attackers(p.square, me).length <= pre.attackers(p.square, them).length);
  if (held.length) add('pawn-support', `backs up your ${list(held.map(label))}`, [m.to, ...held.map((p) => p.square)]);

  const freed = pieces(pre, me).filter((p) => 'brq'.includes(p.type) && mobility(post, p.square) - mobility(pre, p.square) >= 3);
  if (freed.length) add('pawn-open', `opens a path for your ${list(freed.map(label))}`, [m.to, ...freed.map((p) => p.square as Square)]);

  if (rank >= 5 && !m.captured && !out.some((p) => p.id === 'pawn-promote')) add('pawn-space', 'grabs space on their side of the board');
  return out;
}
