import { Chess, type Move, type Square } from 'chess.js';
import type { ParsedGame, Ply } from '../../game/types';
import type { Classification } from '../classify';
import { gamePhase } from '../phase';
import type { GameReview, MoveReview } from '../review';
import type { PositionEval } from '../score';
import { fileOf, label, mobility, NAME, other, pieces, relRank, VALUE } from './board';
import { pawnPurposes, type PawnId } from './pawns';
import { flipVoice } from './voice';
import { findTactic, lineGain, type Tactic, type TacticId } from './tactics';

export type NoteId =
  | `missed-${TacticId}`
  | `allowed-${TacticId}`
  | 'hung'
  | PawnId
  | 'prevent'
  | 'castle'
  | 'develop'
  | 'same-piece'
  | 'early-queen'
  | 'rook-file'
  | 'king-active'
  | 'activity'
  | 'defend'
  | 'trade'
  | 'unclear';

export type Group = 'missed' | 'allowed' | 'pawn' | 'plan';

export interface Note {
  id: NoteId;
  group: Group;
  text: string;
  /** Squares worth highlighting on the board. */
  squares: string[];
}

/** Moves the coach comments on: the ones that cost something. */
export const COACHED: Classification[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];

const HOME: Record<'n' | 'b', { w: string[]; b: string[] }> = {
  n: { w: ['b1', 'g1'], b: ['b8', 'g8'] },
  b: { w: ['c1', 'f1'], b: ['c8', 'f8'] },
};

function undeveloped(ch: Chess, me: 'w' | 'b') {
  return pieces(ch, me).filter((p) => (p.type === 'n' || p.type === 'b') && HOME[p.type][me].includes(p.square));
}

function tryMove(fen: string, uci: string): { move: Move; after: Chess } | null {
  const after = new Chess(fen);
  try {
    return { move: after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }), after };
  } catch {
    return null;
  }
}

/**
 * Explains one costly move with plain rules, no language model: the tactic it missed, the tactic it
 * allowed, or, when no material was at stake, what the better move was for. The most important
 * note comes first. `before` and `after` are the engine's evals around the move.
 */
export function coachMove(ply: Ply, before: PositionEval, after: PositionEval): Note[] {
  const line = before.lines[0];
  const best = line?.pv[0] ? tryMove(ply.fenBefore, line.pv[0]) : null;
  if (!line || !best || line.pv[0] === ply.uci) return [];
  const reply = after.lines[0];
  const notes: Note[] = [];

  // Compare what each side wins in the two lines, so a loss that was coming anyway isn't blamed on this move.
  const bestGain = lineGain(ply.fenBefore, line.pv);
  const replyGain = reply?.pv.length ? Math.max(0, lineGain(ply.fenAfter, reply.pv)) : 0;
  const playedGain = (ply.captured ? VALUE[ply.captured as 'p'] : 0) - replyGain;
  const swing = bestGain - playedGain;

  const missed = findTactic(ply.fenBefore, line.pv, line.score);
  if (missed && (missed.id === 'mate' || (missed.gain >= 1 && swing >= 1))) {
    notes.push({ id: `missed-${missed.id}`, group: 'missed', text: `${missed.setup ? `${missed.setup} sets it up: ` : ''}${missed.text}.`, squares: missed.squares });
  }
  const allowed = reply?.pv.length ? findTactic(ply.fenAfter, reply.pv, reply.score) : null;
  if (allowed && reply && (allowed.id === 'mate' || (allowed.gain >= 1 && swing >= 1 && playedGain <= -1))) {
    notes.push(allowedNote(ply, allowed, reply.pv[0]!));
  }
  // The bigger story first: mates, then whichever side of the swing is larger.
  if (notes.length === 2 && missed!.id !== 'mate' && (allowed!.id === 'mate' || replyGain > bestGain)) notes.reverse();
  if (!notes.length) notes.push(...planNotes(ply, best.move, best.after, reply?.pv[0]));
  // No idea to explain, but the reply does win something it couldn't just have taken after the better move too.
  if (notes[0]?.id === 'unclear' && allowed && reply && allowed.gain >= 1 && playedGain <= -1 && line.pv[1] !== reply.pv[0]) {
    return [allowedNote(ply, allowed, reply.pv[0]!)];
  }
  return notes;
}

function allowedNote(ply: Ply, t: Tactic, replyUci: string): Note {
  // I took something and lost more in return on the same square.
  if (ply.captured && !t.setup && replyUci.slice(2, 4) === ply.to && t.id !== 'mate') {
    const mine = new Chess(ply.fenAfter).get(ply.to as Square)!;
    return { id: 'allowed-exchange', group: 'allowed', text: `You take the ${NAME[ply.captured as 'p']} on ${ply.to}, but the ${NAME[mine.type]} that took it is lost.`, squares: [ply.to] };
  }
  if (t.id === 'free-piece' && !t.setup) {
    const sq = replyUci.slice(2, 4) as Square;
    const p = new Chess(ply.fenAfter).get(sq);
    if (p) {
      const wasSafe = sq !== ply.to && new Chess(ply.fenBefore).attackers(sq, p.color).length > 0;
      const why = sq === ply.to ? 'moves to a square where it can just be taken' : wasSafe ? 'loses its defender' : 'is left undefended';
      return { id: 'hung', group: 'allowed', text: `Your ${NAME[p.type]} on ${sq} ${why}.`, squares: [sq] };
    }
  }
  if (t.setup) return { id: `allowed-${t.id}`, group: 'allowed', text: `This lets them play ${t.setup}, and then ${t.text}.`, squares: t.squares };
  return { id: `allowed-${t.id}`, group: 'allowed', text: `This lets them play ${t.text.replace(/^(\S+) /, '$1, which ')}.`.replace('which is checkmate', 'checkmate'), squares: t.squares };
}

/** No material at stake: say what the engine's move was for. */
function planNotes(ply: Ply, best: Move, after: Chess, reply: string | undefined): Note[] {
  const me = ply.color;
  const pre = new Chess(ply.fenBefore);
  const phase = gamePhase(ply.fenBefore);
  const early = phase === 'opening' || ply.moveNumber <= 12;
  const out: Note[] = [];
  const add = (id: NoteId, text: string, squares: string[] = [best.to], group: Group = 'plan') => out.push({ id, group, text, squares });

  // Did the better move stop exactly what the opponent now gets to do?
  const stop = reply ? prevented(ply, best, after, reply) : null;
  const purposes = best.piece === 'p' ? pawnPurposes(ply.fenBefore, best.lan) : [];
  if (stop && best.piece !== 'p') add('prevent', `${best.san} stops ${stop.san}, their best move now. ${stop.how}`, [best.to, stop.to]);
  if (stop && best.piece === 'p') add('pawn-restrict', `${best.san} stops ${stop.san}, their best move now. ${stop.how}`, [best.to, stop.to], 'pawn');

  if (best.piece === 'p') {
    const p = purposes.filter((x) => !(stop && x.id === 'pawn-restrict'));
    for (const x of p.slice(0, stop ? 1 : 2)) {
      const again = x.id === 'pawn-capture' && ply.captured && ply.to === best.to;
      add(x.id, again ? `${best.san} takes back with the pawn instead of the ${NAME[pre.get(ply.from as Square)!.type]}.` : `${best.san} ${x.text}.`, x.squares, 'pawn');
    }
  } else if (best.isKingsideCastle() || best.isQueensideCastle()) {
    add('castle', `${best.san} gets your king safe and brings a rook toward the middle.`);
  } else if (early && (best.piece === 'n' || best.piece === 'b') && HOME[best.piece][me].includes(best.from)) {
    add('develop', `${best.san} brings out a new piece. You had ${undeveloped(pre, me).length} knights and bishops still at home.`);
  } else if (best.piece === 'r' && !pieces(pre, me).some((p) => p.type === 'p' && fileOf(p.square) === fileOf(best.to)) && fileOf(best.from) !== fileOf(best.to)) {
    const open = !pieces(pre).some((p) => p.type === 'p' && fileOf(p.square) === fileOf(best.to));
    add('rook-file', `${best.san} puts the rook on the ${open ? 'open' : 'half-open'} ${best.to[0]}-file.`);
  } else if (best.piece === 'k' && phase === 'endgame' && relRank(best.to, me) > relRank(best.from, me)) {
    add('king-active', `${best.san} walks the king up the board, where it helps in the endgame.`);
  } else if (best.captured) {
    add('trade', `${best.san} trades there instead of keeping the tension.`);
  }

  // What went wrong with the move you played, in the opening.
  if (early && !ply.captured && !pre.inCheck()) {
    const home = undeveloped(pre, me);
    const piece = pre.get(ply.from as Square)!.type;
    if (piece === 'q' && home.length >= 3) add('early-queen', `${ply.san} brings the queen out with ${home.length} knights and bishops still at home.`, [ply.to]);
    else if ((piece === 'n' || piece === 'b') && !HOME[piece][me].includes(ply.from) && home.length >= 2 && !pre.isAttacked(ply.from as Square, other(me)))
      add('same-piece', `${ply.san} moves the same ${NAME[piece]} again while ${home.length} knights and bishops wait at home.`, [ply.to]);
  }

  if (!out.length) {
    const guarded = pieces(after, me).find((p) => p.square !== best.to && p.type !== 'k' && pre.isAttacked(p.square, other(me)) && after.attackers(p.square, me).length > pre.attackers(p.square, me).length);
    if (guarded) add('defend', `${best.san} adds a defender to your ${label(guarded)}.`, [best.to, guarded.square]);
  }
  if (!out.length && (best.piece === 'n' || best.piece === 'b' || best.piece === 'r')) {
    const was = mobility(pre, best.from);
    const now = mobility(after, best.to);
    if (now >= was + 4) add('activity', `${best.san} gives your ${NAME[best.piece]} more to do: ${now} squares instead of ${was}.`);
  }
  if (!out.length) add('unclear', `The engine prefers ${best.san}, but it doesn't fit a pattern I know. Play the better line to see why.`);
  return out;
}

/**
 * The opponent's best reply to the move played, if the better move would have ruled it out: made it
 * illegal, or guarded the square with something worth less than the piece going there.
 */
function prevented(ply: Ply, best: Move, after: Chess, reply: string): { san: string; to: string; how: string } | null {
  const r = tryMove(ply.fenAfter, reply);
  if (!r || r.move.captured || r.move.isKingsideCastle() || r.move.isQueensideCastle()) return null;
  const { san, to, piece } = r.move;
  const legal = after.moves({ verbose: true }).some((m) => m.from === r.move.from && m.to === to);
  if (!legal) {
    if (after.inCheck()) return null;
    return best.to === to ? { san, to, how: `Your ${NAME[best.piece]} takes that square first.` } : { san, to, how: 'It blocks the way.' };
  }
  const now = after.attackers(to, best.color).includes(best.to);
  const had = new Chess(ply.fenBefore).attackers(to, best.color).some((s) => VALUE[new Chess(ply.fenBefore).get(s)!.type] <= VALUE[best.piece]);
  if (now && !had && VALUE[best.piece] < VALUE[piece]) return { san, to, how: `Your ${NAME[best.piece]} would guard ${to}.` };
  return null;
}

type Evals = (PositionEval | undefined)[];
type Deep = Record<number, PositionEval>;

/**
 * Notes for one ply of a reviewed game, or none if the move was fine or isn't analyzed yet.
 * `mine` is false for the opponent's moves, so the notes talk about them instead of you.
 */
export function coachPly(game: ParsedGame, review: GameReview | undefined, evals: Evals, deep: Deep, n: number, mine = true): Note[] {
  return notesIf(game, review, evals, deep, n, (l) => COACHED.includes(l)).map((x) => (mine ? x : { ...x, text: flipVoice(x.text) }));
}

/** For a good move of yours that wasn't the best one: what the better move had going for it. */
export function sharpen(game: ParsedGame, review: GameReview | undefined, evals: Evals, deep: Deep, n: number): Note[] {
  return notesIf(game, review, evals, deep, n, (l) => l === 'okay')
    .filter((x) => x.id !== 'unclear')
    .slice(0, 1);
}

function notesIf(game: ParsedGame, review: GameReview | undefined, evals: Evals, deep: Deep, n: number, want: (l: Classification) => boolean): Note[] {
  const m = review?.moves[n - 1];
  const ply = game.plies[n - 1];
  const before = deep[n - 1] ?? evals[n - 1];
  const after = deep[n] ?? evals[n];
  if (!m || !ply || !before || !after || !want(m.label)) return [];
  return coachMove(ply, before, after);
}

/** After the opponent's costly move: where the chance came from, and what you did with it. */
export function yourChance(game: ParsedGame, review: GameReview | undefined, evals: Evals, deep: Deep, n: number, group: Group): string | null {
  const prev = review?.moves[n - 2];
  if (group === 'missed' && prev && COACHED.includes(prev.label)) return `Your ${game.plies[n - 2]!.san} gave them this chance, so look at that move too.`;
  const uci = (deep[n] ?? evals[n])?.lines[0]?.pv[0];
  const best = uci ? tryMove(game.plies[n - 1]!.fenAfter, uci)?.move.san : undefined;
  if (!best) return null;
  const next = game.plies[n];
  const r = review?.moves[n];
  if (!next || !r) return `Your best answer was ${best}.`;
  if (next.uci === uci) return `You found the best answer, ${best}.`;
  return COACHED.includes(r.label) ? `Your chance was ${best}, but you played ${next.san}.` : `Your ${next.san} was a good answer. The engine liked ${best} a little more.`;
}

export interface CoachedMove {
  ply: Ply;
  review: MoveReview;
  notes: Note[];
}

/** Every costly move `side` made in a game, with its notes, in game order. */
export function coachGame(game: ParsedGame, review: GameReview, evals: (PositionEval | undefined)[], deep: Record<number, PositionEval>, side: 'w' | 'b'): CoachedMove[] {
  return game.plies.flatMap((ply) => {
    const r = review.moves[ply.ply - 1];
    if (!r || r.mover !== side) return [];
    const notes = coachPly(game, review, evals, deep, ply.ply);
    return notes.length ? [{ ply, review: r, notes }] : [];
  });
}

/** Your good-but-not-best moves, the ones that gave up the most first: what to polish when nothing was costly. */
export function polishGame(game: ParsedGame, review: GameReview, evals: Evals, deep: Deep, side: 'w' | 'b', max = 3): CoachedMove[] {
  return game.plies
    .flatMap((ply) => {
      const r = review.moves[ply.ply - 1];
      if (!r || r.mover !== side) return [];
      const notes = sharpen(game, review, evals, deep, ply.ply);
      return notes.length ? [{ ply, review: r, notes }] : [];
    })
    .sort((a, b) => b.review.pointLoss - a.review.pointLoss)
    .slice(0, max);
}
