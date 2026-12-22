import type { Chess, Color, Move } from 'chess.js';
import { balance, fileOf, NAME, other, pieces, relRank, VALUE } from './board';
import { isPassedPawn } from './structure';

export type EndgameId = 'opposition' | 'rook-behind' | 'make-passer' | 'stop-passer' | 'trade-ahead';

/** What the better move does by endgame rules of thumb, or null. */
export function endgameIdea(pre: Chess, post: Chess, m: Move): { id: EndgameId; text: string; squares: string[] } | null {
  const me = m.color;
  const them = other(me);
  const onlyPawns = !pieces(pre).some((p) => p.type !== 'p' && p.type !== 'k');

  if (onlyPawns && m.piece === 'k') {
    const t = post.findPiece({ type: 'k', color: them })[0]!;
    const df = Math.abs(fileOf(t) - fileOf(m.to));
    const dr = Math.abs(Number(t[1]) - Number(m.to[1]));
    if ((df === 0 && dr === 2) || (dr === 0 && df === 2)) return { id: 'opposition', text: `${m.san} faces their king with one square between, so their king has to give way.`, squares: [m.to, t] };
  }

  const passers = (ch: Chess, c: Color) => pieces(ch, c).filter((p) => p.type === 'p' && isPassedPawn(ch, p.square, c));

  if (m.piece === 'r' && fileOf(m.from) !== fileOf(m.to)) {
    for (const c of [me, them]) {
      // "Behind" is the side the pawn comes from.
      const p = passers(post, c).find((q) => fileOf(q.square) === fileOf(m.to) && relRank(m.to, c) < relRank(q.square, c) && relRank(q.square, c) >= 4 && post.attackers(q.square, me).includes(m.to));
      if (p) return { id: 'rook-behind', text: `${m.san} puts the rook behind ${c === me ? 'your' : 'their'} passed pawn on ${p.square}.`, squares: [m.to, p.square] };
    }
  }

  if (m.piece === 'p' && !m.promotion && isPassedPawn(post, m.to, me) && !isPassedPawn(pre, m.from, me)) {
    return { id: 'make-passer', text: `${m.san} makes a passed pawn: no enemy pawn can stop it.`, squares: [m.to] };
  }

  const runner = passers(pre, them).find((p) => {
    const next = `${p.square[0]}${Number(p.square[1]) + (them === 'w' ? 1 : -1)}`;
    return relRank(p.square, them) >= 5 && m.to === next;
  });
  if (runner && m.piece !== 'p') return { id: 'stop-passer', text: `${m.san} blocks their passed pawn on ${runner.square}.`, squares: [m.to, runner.square] };

  if (m.captured && m.captured !== 'p' && VALUE[m.captured] === VALUE[m.piece] && balance(pre, me) >= 2 && post.isAttacked(m.to, them)) {
    return { id: 'trade-ahead', text: `${m.san} trades ${NAME[m.captured]}s or pieces while you're ahead, which makes the win simpler.`.replace(`${NAME[m.captured]}s or pieces`, m.captured === m.piece ? `${NAME[m.piece]}s` : 'pieces'), squares: [m.to] };
  }
  return null;
}
