import { Chess, type Move, type Square } from 'chess.js';
import type { ParsedGame, Ply } from '../../game/types';
import type { Classification } from '../classify';
import { gamePhase } from '../phase';
import type { GameReview, MoveReview } from '../review';
import { expectedPoints, type PositionEval } from '../score';
import { xrays, balance, fileOf, label, mobility, NAME, other, pieces, relRank, VALUE, targetsOf } from './board';
import { pawnPurposes, type PawnId } from './pawns';
import { TEST } from '../pass2';
import { endgameIdea, type EndgameId } from './endgame';
import { joinsAttack, weakensKing } from './king';
import { spoilsRecapture } from './recapture';
import { givesOutpost, isOutpost, newWeakness, shutsIn } from './structure';
import { flipVoice } from './voice';
import { findTactic, lineGain, type Tactic, type TacticId, pinsToKing } from './tactics';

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
  | EndgameId
  | 'king-attack'
  | 'king-pawns'
  | 'king-guard'
  | 'weak-pawn'
  | 'outpost'
  | 'gave-outpost'
  | 'shut-in'
  | 'stalemate'
  | 'bad-recapture'
  | 'pile-pin'
  | 'unclear';

export type Group = 'missed' | 'allowed' | 'pawn' | 'plan';

export interface Note {
  id: NoteId;
  group: Group;
  text: string;
  /** Squares worth highlighting on the board. */
  squares: string[];
  /**
   * How far to trust it. "proved": the engine's line shows it happening (a mate, material won).
   * "likely": the fact about the move is true, but that it's the reason is the coach's reading.
   */
  sure: 'proved' | 'likely';
}

type Evals = (PositionEval | undefined)[];
type Deep = Record<number, PositionEval>;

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
 * note comes first. `before` and `after` are the engine's evals around the move; `first` is an
 * earlier, shallower look at `before`, used to see whether the engine changed its mind.
 * `tests` are fresh searches from just after the best move and just after the best reply, where the
 * other side looks for a way out: a mate or a win of material has to survive them to be claimed.
 */
export function coachMove(ply: Ply, before: PositionEval, after: PositionEval, first?: PositionEval, tests?: { best?: PositionEval; reply?: PositionEval }): Note[] {
  const line = before.lines[0];
  const best = line?.pv[0] ? tryMove(ply.fenBefore, line.pv[0]) : null;
  if (!line || !best || line.pv[0] === ply.uci) return [];
  const reply = after.lines[0];
  const notes: Note[] = [];
  const board = new Chess(ply.fenAfter);
  if (board.isStalemate()) return [{ id: 'stalemate', group: 'allowed', text: `${ply.san} leaves them with no legal move, so the game is a draw.`, squares: [ply.to], sure: 'proved' }];

  // Compare what each side wins in the two lines, so a loss that was coming anyway isn't blamed on this move.
  const bestGain = lineGain(ply.fenBefore, line.pv);
  const replyGain = reply?.pv.length ? Math.max(0, lineGain(ply.fenAfter, reply.pv)) : 0;
  const playedGain = (ply.captured ? VALUE[ply.captured as 'p'] : 0) - replyGain;
  const swing = bestGain - playedGain;

  let failed = false;
  const holds = (fen: string, move: string, t: Tactic, test: PositionEval | undefined): boolean => {
    if (!test) return true;
    const mover = fen.split(' ')[1];
    const s = test.lines[0]?.score;
    const ok = t.id === 'mate' ? s?.kind === 'mate' && s.winner === mover : lineGain(fen, [move, ...(test.lines[0]?.pv ?? [])]) >= 1;
    if (!ok) failed = true;
    return ok;
  };

  const missed = findTactic(ply.fenBefore, line.pv, line.score);
  if (missed && (missed.id === 'mate' || (missed.gain >= 1 && swing >= 1)) && holds(ply.fenBefore, line.pv[0]!, missed, tests?.best)) {
    notes.push({ id: missed.pinned ? 'missed-pin' : `missed-${missed.id}`, group: 'missed', text: `${missed.pinned ? `${missed.setup} pins their ${label(missed.pinned)} to the king. Then ` : missed.setup ? `${missed.setup} sets it up: ` : ''}${missed.text}.`, squares: missed.squares, sure: 'proved' });
  }
  const allowed = reply?.pv.length ? findTactic(ply.fenAfter, reply.pv, reply.score) : null;
  if (allowed && reply && (allowed.id === 'mate' || (allowed.gain >= 1 && swing >= 1 && playedGain <= -1)) && holds(ply.fenAfter, reply.pv[0]!, allowed, tests?.reply)) {
    notes.push(allowedNote(ply, allowed, reply.pv[0]!));
  }
  // Taking a pawn with a piece that just gets taken is worth saying even if the better move was losing something too.
  if (!notes.length && ply.captured && allowed && reply && reply.pv[0]!.slice(2, 4) === ply.to && playedGain <= -2 && reply.pv[1]?.slice(2, 4) !== ply.to && VALUE[ply.captured as 'p'] - VALUE[new Chess(ply.fenAfter).get(ply.to as Square)!.type] <= -2) {
    notes.push(allowedNote(ply, { ...allowed, setup: undefined, pinned: undefined, id: allowed.id === 'mate' ? 'exchange' : allowed.id }, reply.pv[0]!));
  }
  // The likely story was material, and it fell apart: most softer reasons would only be a second guess.
  if (failed && !notes.length) {
    // Opening basics are plain facts about the board, so those can still be said.
    const basics = planNotes(ply, best.move, best.after, before, after, first).filter((n) => OPENING_BASICS.includes(n.id));
    if (basics.length) return basics;
    return [{ id: 'unclear', group: 'plan', text: `The engine prefers ${best.move.san}. I had an explanation, but it didn't hold up when I tested it, so play the better line and judge for yourself.`, squares: [best.move.to], sure: 'likely' }];
  }
  // The bigger story first: mates, then whichever side of the swing is larger.
  if (notes.length === 2 && missed!.id !== 'mate' && (allowed!.id === 'mate' || replyGain > bestGain)) notes.reverse();
  if (!notes.length) notes.push(...planNotes(ply, best.move, best.after, before, after, first));
  // No idea to explain, but the reply does win something it couldn't just have taken after the better move too.
  if (notes[0]?.id === 'unclear' && allowed && reply && allowed.gain >= 1 && playedGain <= -1 && line.pv[1] !== reply.pv[0] && holds(ply.fenAfter, reply.pv[0]!, allowed, tests?.reply)) {
    return [allowedNote(ply, allowed, reply.pv[0]!)];
  }
  return notes;
}

function allowedNote(ply: Ply, t: Tactic, replyUci: string): Note {
  if (t.pinned) {
    return { id: 'allowed-pin', group: 'allowed', text: `This lets them play ${t.setup}, which pins your ${label(t.pinned)} to the king. Then ${t.text}.`, squares: [t.pinned.square, ...t.squares], sure: 'proved' };
  }
  // I took something and lost more in return on the same square.
  if (ply.captured && !t.setup && replyUci.slice(2, 4) === ply.to && t.id !== 'mate') {
    const mine = new Chess(ply.fenAfter).get(ply.to as Square)!;
    return { id: 'allowed-exchange', group: 'allowed', text: `You take the ${NAME[ply.captured as 'p']} on ${ply.to}, but the ${NAME[mine.type]} that took it is lost.`, squares: [ply.to], sure: 'proved' };
  }
  if (t.id === 'free-piece' && !t.setup) {
    const sq = replyUci.slice(2, 4) as Square;
    const p = new Chess(ply.fenAfter).get(sq);
    if (p) {
      const wasSafe = sq !== ply.to && new Chess(ply.fenBefore).attackers(sq, p.color).length > 0;
      const why = sq === ply.to ? 'moves to a square where it can just be taken' : wasSafe ? 'loses its defender' : 'is left undefended';
      return { id: 'hung', group: 'allowed', text: `Your ${NAME[p.type]} on ${sq} ${why}.`, squares: [sq], sure: 'proved' };
    }
  }
  if (t.setup) return { id: `allowed-${t.id}`, group: 'allowed', text: `This lets them play ${t.setup}, and then ${t.text}.`, squares: t.squares, sure: 'proved' };
  return { id: `allowed-${t.id}`, group: 'allowed', text: `This lets them play ${t.text.replace(/^(\S+) /, '$1, which ')}.`.replace('which is checkmate', 'checkmate'), squares: t.squares, sure: 'proved' };
}

/** No material at stake: say what the engine's move was for. */
const OPENING_BASICS: NoteId[] = ['early-queen', 'develop', 'castle', 'same-piece'];

/** The move empties the last square between king and rook on a side where castling is still allowed. */
function clearsCastling(pre: Chess, post: Chess, best: Move): boolean {
  const r = best.color === 'w' ? '1' : '8';
  const rights = pre.getCastlingRights(best.color);
  const empty = (ch: Chess, files: string) => [...files].every((c) => !ch.get(`${c}${r}` as Square));
  return (rights.k && !empty(pre, 'fg') && empty(post, 'fg')) || (rights.q && !empty(pre, 'bcd') && empty(post, 'bcd'));
}

function planNotes(ply: Ply, best: Move, after: Chess, evalBefore: PositionEval, evalAfter: PositionEval, first?: PositionEval): Note[] {
  const reply = evalAfter.lines[0]?.pv[0];
  const me = ply.color;
  const pre = new Chess(ply.fenBefore);
  const phase = gamePhase(ply.fenBefore);
  const early = phase === 'opening' || ply.moveNumber <= 12;
  const out: Note[] = [];
  const add = (id: NoteId, text: string, squares: string[] = [best.to], group: Group = 'plan') => {
    if (!out.some((n) => n.id === id)) out.push({ id, group, text, squares, sure: 'likely' });
  };
  const played = new Chess(ply.fenAfter);

  // Reasons to doubt any single explanation: the engine switched moves when it looked deeper, or
  // several different moves were about as good. Then only what the played move did wrong is worth saying.
  const pick = evalBefore.lines[0]!;
  const near = evalBefore.lines.filter((l) => expectedPoints(pick.score, me) - expectedPoints(l.score, me) < 0.015 && l.pv[0] !== ply.uci);
  const switched = first?.lines[0]?.pv[0] !== undefined && first.lines[0].pv[0] !== pick.pv[0];
  const doubt = switched || near.length >= 3;

  // A pin to the king is plain to see, even when what it wins only comes later.
  const theirPin = reply ? tryMove(ply.fenAfter, reply) : null;
  const p1 = theirPin && expectedPoints(pick.score, me) - expectedPoints(evalAfter.lines[0]!.score, me) >= 0.1 ? pinsToKing(played, theirPin.after, other(me)) : null;
  if (p1) add('allowed-pin', `This lets them play ${theirPin!.move.san}, which pins your ${label(p1.piece)} to the king.`, [p1.by.square, p1.piece.square], 'allowed');
  const p2 = !p1 && !doubt ? pinsToKing(pre, after, me) : null;
  if (p2) add('missed-pin', `${best.san} pins their ${label(p2.piece)} to the king.`, [p2.by.square, p2.piece.square], 'missed');
  if (p1 || p2) return out;
  const spoiled = reply ? spoilsRecapture(ply, reply, best, after) : null;
  if (spoiled) {
    add('bad-recapture', spoiled.text, spoiled.squares, 'allowed');
    return out;
  }

  if (doubt) {
    faults();
    if (!out.length)
      add('unclear', switched ? `The engine prefers ${best.san}, but it changed its mind as it looked deeper, so I won't guess at one reason.` : `Several moves were better, such as ${best.san}. I can't point to one clear reason.`);
    return out;
  }

  // Piling up on a piece that's already stuck in front of its king.
  const stuck = xrays(pre, me).find((r) => {
    const hits = (ch: Chess, to: string) => ch.attackers(r.front.square, me).includes(to as Square);
    return r.back.type === 'k' && r.front.type !== 'p' && !best.captured && !hits(pre, best.from) && hits(after, best.to) && !hits(played, ply.to);
  });
  if (stuck) {
    add('pile-pin', `${best.san} adds another attacker to their ${label(stuck.front)}, which is already pinned to the king.`, [best.to, stuck.front.square], 'missed');
    return out;
  }

  // Did the better move stop exactly what the opponent now gets to do?
  const stop = reply ? prevented(ply, best, after, reply) : null;
  const purposes = best.piece === 'p' ? pawnPurposes(ply.fenBefore, best.lan) : [];
  if (stop && best.piece !== 'p') add('prevent', `${best.san} stops ${stop.san}, their best move now. ${stop.how}`, [best.to, stop.to]);
  if (stop && best.piece === 'p') add('pawn-restrict', `${best.san} stops ${stop.san}, their best move now. ${stop.how}`, [best.to, stop.to], 'pawn');

  const eg = phase === 'endgame' || best.captured ? endgameIdea(pre, after, best) : null;
  // If they just take the piece, it didn't join anything. If they don't take back, it wasn't a trade.
  const takenBack = pick.pv[1]?.slice(2, 4) === best.to;
  const attack = phase !== 'endgame' && !takenBack ? joinsAttack(pre, after, best) : null;
  const from = pre.get(ply.from as Square)!;
  const developed = (from.type === 'n' || from.type === 'b') && HOME[from.type][me].includes(ply.from);
  // What the played move did too can't be what it missed.
  const did = new Set(from.type === 'p' ? pawnPurposes(ply.fenBefore, ply.uci).map((x) => x.id) : []);
  const home = undeveloped(pre, me);
  const queenEarly = early && from.type === 'q' && !ply.captured && !pre.inCheck() && home.length >= 2;
  const isNewPiece = (best.piece === 'n' || best.piece === 'b') && HOME[best.piece][me].includes(best.from);
  if (eg && (eg.id === 'trade-ahead' ? takenBack : phase === 'endgame')) {
    add(eg.id, eg.text, eg.squares);
  } else if (best.piece === 'p') {
    const p = purposes.filter((x) => !(stop && x.id === 'pawn-restrict') && !did.has(x.id) && (early || x.id !== 'pawn-center'));
    for (const x of p.slice(0, stop ? 1 : 2)) {
      const again = x.id === 'pawn-capture' && ply.captured && ply.to === best.to;
      add(x.id, again ? `${best.san} takes back with the pawn instead of the ${NAME[pre.get(ply.from as Square)!.type]}.` : `${best.san} ${x.text}.`, x.squares, 'pawn');
    }
  } else if (best.isKingsideCastle() || best.isQueensideCastle()) {
    add('castle', `${best.san} gets your king safe and brings a rook toward the middle.`);
  } else if (queenEarly && isNewPiece) {
    // Same job, better piece: say what both moves attack, and what only the better one does.
    const hits = (ch: Chess, sq: string) => targetsOf(ch, sq as Square).map((p) => label(p));
    const both = hits(after, best.to).find((t) => hits(played, ply.to).includes(t));
    add(
      'early-queen',
      `${best.san} ${both ? `attacks the ${both} just like ${ply.san} does, but it also` : ''} brings out a new piece${clearsCastling(pre, after, best) ? ' and clears the way to castle' : ''}. ${ply.san} brings the queen out with ${home.length} knights and bishops still at home.`.replace('  ', ' '),
      [best.to, ply.to],
    );
  } else if (early && !developed && (best.piece === 'n' || best.piece === 'b') && HOME[best.piece][me].includes(best.from)) {
    add('develop', `${best.san} brings out a new piece. ${home.length === 1 ? 'You had one knight or bishop' : `You had ${home.length} knights and bishops`} still at home.`);
  } else if (best.piece === 'r' && !pieces(pre, me).some((p) => p.type === 'p' && fileOf(p.square) === fileOf(best.to)) && fileOf(best.from) !== fileOf(best.to)) {
    const open = !pieces(pre).some((p) => p.type === 'p' && fileOf(p.square) === fileOf(best.to));
    add('rook-file', `${best.san} puts the rook on the ${open ? 'open' : 'half-open'} ${best.to[0]}-file.`);
  } else if (best.piece === 'k' && phase === 'endgame' && relRank(best.to, me) > relRank(best.from, me)) {
    add('king-active', `${best.san} walks the king up the board, where it helps in the endgame.`);
  } else if (best.piece === 'n' && isOutpost(after, best.to, me)) {
    add('outpost', `${best.san} puts your knight on a square no enemy pawn can ever attack.`);
  } else if (attack) {
    add('king-attack', `${best.san} joins the attack on their king: ${attack.count} of your pieces would aim at the squares around it.`);
  } else if (best.captured && takenBack && VALUE[best.captured] === VALUE[best.piece]) {
    add('trade', `${best.san} trades there instead of keeping the tension.`);
  }

  if (out.length < 2) faults();

  if (!out.length) {
    const guarded = pieces(after, me).find((p) => p.square !== best.to && p.type !== 'k' && pre.attackers(p.square, other(me)).length > pre.attackers(p.square, me).length && after.attackers(p.square, me).length > pre.attackers(p.square, me).length);
    if (guarded) add('defend', `${best.san} adds a defender to your ${label(guarded)}.`, [best.to, guarded.square]);
  }
  if (!out.length && (best.piece === 'n' || best.piece === 'b' || best.piece === 'r')) {
    const was = mobility(pre, best.from);
    const now = mobility(after, best.to);
    if (now >= was + 4) add('activity', `${best.san} gives your ${NAME[best.piece]} more to do: ${now} squares instead of ${was}.`);
  }
  if (!out.length) {
    const offer = offersTrade(pre, after, best, pick.pv);
    const ahead = balance(pre, me) >= 1;
    if (offer && expectedPoints(pick.score, me) >= 0.5) add(ahead ? 'trade-ahead' : 'trade', `${best.san} offers to trade ${offer.what} on ${offer.on}${ahead ? " while you're ahead, which makes the win simpler" : ''}.`, [best.to, offer.on]);
  }
  if (!out.length) add('unclear', `The engine prefers ${best.san}, but it doesn't fit a pattern I know. Play the better line to see why.`);
  return out.slice(0, 2);

  /** What the move you played did wrong, whatever the better move was. */
  function faults() {
    // What went wrong with the move you played, in the opening.
    if (early && !ply.captured && !pre.inCheck()) {
      const home = undeveloped(pre, me);
      const piece = pre.get(ply.from as Square)!.type;
      if (piece === 'q' && best.piece !== 'q' && home.length >= 3) add('early-queen', `${ply.san} brings the queen out with ${home.length} knights and bishops still at home.`, [ply.to]);
      else if (best.from !== ply.from && (piece === 'n' || piece === 'b') && !HOME[piece][me].includes(ply.from) && home.length >= 2 && !pre.isAttacked(ply.from as Square, other(me)))
        add('same-piece', `${ply.san} moves the same ${NAME[piece]} again while ${home.length} knights and bishops wait at home.`, [ply.to]);
    }

    const king = weakensKing(pre, played, ply, me);
    if (king) add(king.id, king.text, [ply.from, ply.to]);

    // Compare the pawns a few moves down both lines, so a weakness that comes anyway isn't blamed on this move.
    // It has to appear at once (your move and their reply), and still be there at the end of the line.
    const near2 = playLine(ply.fenAfter, evalAfter.lines[0]?.pv ?? [], 1);
    const mineLine = playLine(ply.fenAfter, evalAfter.lines[0]?.pv ?? [], 7);
    const bestLine = playLine(ply.fenBefore, pick.pv, 8);
    if (near2 && mineLine && bestLine) {
      const same = (a: ReturnType<typeof newWeakness>, b: ReturnType<typeof newWeakness>) => (a && b && a.kind === b.kind && a.at[0] === b.at[0] ? b : null);
      const w = same(newWeakness(near2, pre, me), newWeakness(mineLine, bestLine, me));
      if (w) add('weak-pawn', w.kind === 'isolated' ? `This leaves you with a pawn on ${w.at} that none of your other pawns can defend.` : `This leaves you with doubled pawns on the ${w.at}-file, which can't defend each other.`, w.kind === 'isolated' ? [w.at] : [ply.to]);
    }
    const shut = shutsIn(pre, played, ply.from, me);
    if (shut) add('shut-in', `${ply.san} shuts in your bishop on ${shut}.`, [ply.to, shut]);
    const r = reply ? tryMove(ply.fenAfter, reply) : null;
    if (r && givesOutpost(pre, r.after, ply, r.move)) add('gave-outpost', `${ply.san} gives up control of ${r.move.to}: their knight can land there and no pawn of yours can chase it.`, [r.move.to]);
  }
}

/** The move newly attacks a guarded piece worth the same as the attacker, and the engine's line goes on to trade them. */
function offersTrade(pre: Chess, post: Chess, best: Move, pv: string[]): { what: string; on: string } | null {
  if (best.captured) return null;
  const ch = new Chess(post.fen());
  for (let i = 1; i < Math.min(pv.length - 1, 6); i++) {
    let m: Move;
    try {
      m = ch.move({ from: pv[i]!.slice(0, 2), to: pv[i]!.slice(2, 4), promotion: pv[i]![4] });
    } catch {
      return null;
    }
    if (m.color !== best.color || !m.captured || m.captured === 'p' || VALUE[m.captured] !== VALUE[m.piece] || pv[i + 1]!.slice(2, 4) !== m.to) continue;
    const there = pre.get(m.to as Square);
    const fresh = post.attackers(m.to as Square, best.color).includes(best.to) && !pre.attackers(m.to as Square, best.color).includes(best.from);
    if (there?.color === other(best.color) && there.type === m.captured && fresh) return { what: m.captured === m.piece ? `${NAME[m.piece]}s` : `a ${NAME[m.piece]} for a ${NAME[m.captured]}`, on: m.to };
  }
  return null;
}

/** The position after up to `n` moves of a line, or null if it has none. */
function playLine(fen: string, pv: string[], n: number): Chess | null {
  const ch = new Chess(fen);
  let k = 0;
  for (const u of pv.slice(0, n)) {
    try {
      ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      k++;
    } catch {
      break;
    }
  }
  return k >= 1 ? ch : null;
}

/**
 * The opponent's best reply to the move played, if the better move would have ruled it out: made it
 * illegal, or guarded the square with something worth less than the piece going there.
 */
function prevented(ply: Ply, best: Move, after: Chess, reply: string): { san: string; to: string; how: string } | null {
  const r = tryMove(ply.fenAfter, reply);
  if (!r || r.move.captured || r.move.isKingsideCastle() || r.move.isQueensideCastle()) return null;
  const { san, to, piece } = r.move;
  if (best.to === r.move.from) return null; // taking the piece is more than prevention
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


/** Below this loss on the deeper look, the first look was wrong and the move was about fine. */
const STILL_COSTLY = 0.03;

export interface Checked {
  /**
   * quiet: nothing to explain. unchecked: costly at first look, not looked at deeper yet.
   * cleared: the deeper look disagrees that it was costly. notes: held up.
   */
  status: 'quiet' | 'unchecked' | 'cleared' | 'notes';
  notes: Note[];
}

/**
 * The coach's word on one ply. Nothing is explained from the first, quick look alone: both the
 * position before and the one after must have been searched deeper, and the notes come from that.
 * `mine` is false for the opponent's moves, so the notes talk about them instead of you.
 */
export function checkPly(game: ParsedGame, review: GameReview | undefined, evals: Evals, deep: Deep, n: number, mine = true): Checked {
  const m = review?.moves[n - 1];
  const ply = game.plies[n - 1];
  if (!m || !ply || !COACHED.includes(m.label)) return { status: 'quiet', notes: [] };
  const before = deep[n - 1];
  const after = deep[n] ?? (evals[n]?.depth === 0 ? evals[n] : undefined); // the game ended: nothing to search
  const was = before?.lines[0]?.score;
  const now = after?.lines[0]?.score;
  const tests = { best: deep[n - 1 + TEST], reply: after?.depth === 0 ? undefined : deep[n + TEST] };
  if (!before || !after || !was || !now || !tests.best || (after.depth > 0 && !tests.reply)) return { status: 'unchecked', notes: [] };
  const mate = (s: typeof was) => s.kind === 'mate' && s.winner === ply.color;
  const lostMate = mate(was) && !mate(now); // still winning, but worth seeing
  if (before.lines[0]!.pv[0] === ply.uci || (!lostMate && expectedPoints(was, ply.color) - expectedPoints(now, ply.color) < STILL_COSTLY)) return { status: 'cleared', notes: [] };
  const notes = coachMove(ply, before, after, evals[n - 1], tests);
  return { status: 'notes', notes: mine ? notes : notes.map((x) => ({ ...x, text: flipVoice(x.text) })) };
}

/**
 * What the game itself shows about a note: the pawns really did get doubled, or the reply the coach
 * warns about really was played (or missed). Null when the game says nothing about it.
 */
export function whatHappened(game: ParsedGame, deep: Deep, n: number, note: Note, mine: boolean): string | null {
  const next = game.plies[n];
  const reply = deep[n]?.lines[0]?.pv[0];
  if (note.group !== 'allowed' || !next || !reply) return null;
  if (note.id === 'bad-recapture') {
    const back = game.plies[n + 1];
    if (next.uci !== reply) return null;
    return back?.captured && back.to === next.to ? `That's what happened: ${next.san}, then ${back.san}.` : null;
  }
  if (!mine) return null; // yourChance already says what you did with it
  return next.uci === reply ? `They found it and played ${next.san}.` : `They missed it and played ${next.san} instead.`;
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
  return COACHED.includes(r.label) ? `Your chance was ${best}, but you played ${next.san}.` : `Your ${next.san} was a good answer.`;
}

export interface CoachedMove {
  ply: Ply;
  review: MoveReview;
  /** Empty until the move has been double-checked. */
  notes: Note[];
}

/** Every costly move `side` made in a game, with its notes, in game order. Cleared moves are left out. */
export function coachGame(game: ParsedGame, review: GameReview, evals: Evals, deep: Deep, side: 'w' | 'b'): CoachedMove[] {
  return game.plies.flatMap((ply) => {
    const r = review.moves[ply.ply - 1];
    if (!r || r.mover !== side) return [];
    const c = checkPly(game, review, evals, deep, ply.ply);
    return c.status === 'unchecked' || c.notes.length ? [{ ply, review: r, notes: c.notes }] : [];
  });
}
