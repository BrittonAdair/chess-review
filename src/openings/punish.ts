import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { buildLine, type LineMove } from '../analysis/line';
import { isDue, isLearned, type CourseProgress } from './srs';
import type { CourseNode } from './types';

/** A Punish It card: the bot plays a common mistake and I play the refutation. */
export interface PunishCard {
  /** "punish:" plus the position after the mistake, so transpositions share one card. */
  id: string;
  /** Position before the mistake (opponent to move). */
  before: CourseNode;
  mistake: CourseNode;
  /** Moves from the start to `before`. */
  path: CourseNode[];
  /** My reply and the engine line after it (I play the even moves). */
  refutation: LineMove[];
  themes: string[];
}

const fenKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export function punishCards(root: CourseNode): PunishCard[] {
  const byId = new Map<string, PunishCard>();
  const walk = (n: CourseNode, path: CourseNode[]) => {
    for (const k of n.children) {
      if (k.isMistake && k.mistake) {
        const id = `punish:${fenKey(k.fen)}`;
        const prev = byId.get(id);
        // Same position by another move order: keep the line you reach most often.
        if (!prev || (n.reach ?? 0) > (prev.before.reach ?? 0)) {
          const refutation = buildLine(k.fen, k.mistake.refutation.uci).moves;
          byId.set(id, { id, before: n, mistake: k, path: [...path, n], refutation, themes: punishThemes(k.fen, refutation, n.fen) });
        }
      }
      walk(k, [...path, n]);
    }
  };
  walk(root, []);
  return [...byId.values()].filter((c) => c.refutation.length > 0);
}

/** Due cards first (most overdue first), then new ones: priority mistakes, then the ones you meet most. */
export function orderPunish(cards: PunishCard[], progress: CourseProgress, now = new Date()): PunishCard[] {
  const due = cards
    .filter((c) => isDue(progress, c.id, now))
    .sort((a, b) => new Date(progress[a.id]!.due).getTime() - new Date(progress[b.id]!.due).getTime());
  const fresh = cards
    .filter((c) => !isLearned(progress, c.id))
    .sort(
      (a, b) =>
        Number(!!b.mistake.mistake?.priority) - Number(!!a.mistake.mistake?.priority) ||
        (b.before.reach ?? 0) - (a.before.reach ?? 0),
    );
  return [...due, ...fresh];
}

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function material(chess: Chess, color: Color): number {
  let sum = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && sq.color === color) sum += VALUE[sq.type];
  return sum;
}

/**
 * Short labels for what the refutation does, read off the engine line (no engine needed).
 * Material is counted from `baseFen` (before the mistake), so recapturing isn't "winning" material.
 */
export function punishThemes(fen: string, line: LineMove[], baseFen = fen): string[] {
  const chess = new Chess(fen);
  const me = chess.turn();
  const them: Color = me === 'w' ? 'b' : 'w';
  const base = new Chess(baseFen);
  const startDiff = material(base, me) - material(base, them);
  const queens = () => chess.findPiece({ type: 'q', color: 'w' }).length + chess.findPiece({ type: 'q', color: 'b' }).length;
  const startQueens = queens();
  const tags = new Set<string>();

  line.forEach((m, i) => {
    chess.move({ from: m.from, to: m.to, promotion: m.uci[4] });
    if (chess.isCheckmate()) tags.add('mate');
    if (i % 2 !== 0) return;
    if (i === 0 && chess.inCheck()) tags.add('check');
    // A fork: the piece I just moved hits two targets worth hitting (the king, a bigger piece,
    // or an undefended one), and it can't simply be taken by a pawn.
    const piece = chess.get(m.to as Square);
    if (!piece || chess.attackers(m.to as Square, them).some((sq) => chess.get(sq)?.type === 'p')) return;
    const targets = attackedTargets(chess, m.to as Square, them).filter(
      (t) => t.type === 'k' || (t.type !== 'p' && (VALUE[t.type] > VALUE[piece.type] || t.undefended)),
    );
    if (targets.length >= 2) tags.add('fork');
  });

  const gain = material(chess, me) - material(chess, them) - startDiff;
  if (gain >= 3) tags.add('wins a piece');
  else if (gain === 2) tags.add('wins the exchange');
  else if (gain === 1) tags.add('wins a pawn');
  if (startQueens === 2 && queens() === 0) tags.add('queen trade');
  if (tags.size === 0) tags.add('better position');
  return [...tags];
}

function attackedTargets(chess: Chess, from: Square, them: Color): { type: PieceSymbol; undefended: boolean }[] {
  const me: Color = them === 'w' ? 'b' : 'w';
  const out: { type: PieceSymbol; undefended: boolean }[] = [];
  for (const row of chess.board())
    for (const sq of row)
      if (sq && sq.color === them && chess.attackers(sq.square, me).includes(from))
        out.push({ type: sq.type, undefended: chess.attackers(sq.square, them).length === 0 });
  return out;
}
