import type { GameMeta } from '../../game/types';
import type { AnalyzedGame } from '../analyzedGames';
import { coachGame, type Group, type NoteId } from './coach';

/** Name and advice for every pattern the coach knows. */
export const THEMES: Record<NoteId, { name: string; tip: string }> = {
  'missed-mate': { name: 'Missed checkmate', tip: 'When their king is short of squares, look at every check first.' },
  'missed-free-piece': { name: 'Missed a free piece', tip: 'Each turn, scan for enemy pieces nobody is defending.' },
  'missed-fork': { name: 'Missed a fork', tip: 'Look for a square where one piece hits two targets, above all with knights.' },
  'missed-pin': { name: 'Missed a pin', tip: 'Look for a piece standing in front of its king or queen on an open line.' },
  'missed-skewer': { name: 'Missed a skewer', tip: 'Attack the big piece when something sits right behind it.' },
  'missed-discovered': { name: 'Missed a discovered attack', tip: 'Check what opens up when a piece steps off a line.' },
  'missed-trapped': { name: 'Missed trapping a piece', tip: 'When a piece is deep in your side, count its escape squares.' },
  'missed-defender': { name: 'Missed removing a defender', tip: 'Ask which piece is holding everything together, then take it.' },
  'missed-exchange': { name: 'Missed a winning capture', tip: 'Look at every capture you have, and count what comes back.' },
  'missed-combo': { name: 'Missed a longer tactic', tip: 'Look one move past the first check, capture, or threat.' },
  hung: { name: 'Left a piece hanging', tip: 'Before you let go, ask: what can they take now?' },
  'allowed-mate': { name: 'Allowed checkmate', tip: 'Before each move, look at the checks they will have.' },
  'allowed-free-piece': { name: 'Left a piece hanging', tip: 'Before you let go, ask: what can they take now?' },
  'allowed-fork': { name: 'Allowed a fork', tip: 'Watch for knight and pawn hops that hit two of your pieces.' },
  'allowed-pin': { name: 'Allowed a pin', tip: 'Avoid lining a piece up with your king or queen.' },
  'allowed-skewer': { name: 'Allowed a skewer', tip: 'Avoid putting your king or queen on a line with a piece behind it.' },
  'allowed-discovered': { name: 'Allowed a discovered attack', tip: 'Check which of their long-range pieces is waiting behind another.' },
  'allowed-trapped': { name: 'Got a piece trapped', tip: 'Before going deep, make sure the piece has a way back.' },
  'allowed-defender': { name: 'Lost a key defender', tip: 'Do not let one piece carry two jobs.' },
  'allowed-exchange': { name: 'Let material be won', tip: 'Check whether something cheaper can take what you just placed or left behind.' },
  'allowed-combo': { name: 'Allowed a longer tactic', tip: 'Ask what their most forcing move is after yours.' },
  'pawn-capture': { name: 'Pawn capture skipped', tip: 'Check pawn captures first; they are often the cheapest.' },
  'pawn-promote': { name: 'Passed pawn not pushed', tip: 'Passed pawns want to run.' },
  'pawn-kick': { name: 'Missed kicking a piece', tip: 'A pawn that attacks a piece gains you a move.' },
  'pawn-break': { name: 'Missed a pawn break', tip: 'When you are stuck, look for a pawn that can challenge theirs.' },
  'pawn-storm': { name: 'Missed a pawn attack on the king', tip: 'With kings on opposite sides, race your pawns at theirs.' },
  'pawn-center': { name: 'Missed claiming the center', tip: 'Early on, put pawns on the central squares when you can.' },
  'pawn-restrict': { name: 'Missed a preventive pawn move', tip: 'Ask where their piece wants to go, and whether a pawn can cover it.' },
  'pawn-luft': { name: 'No escape square for the king', tip: 'In a quiet moment, give your castled king a way out.' },
  'pawn-support': { name: 'Missed a pawn support move', tip: 'Pawns are the best defenders.' },
  'pawn-open': { name: 'Missed opening a line', tip: 'Move the pawn that is blocking your own bishop, rook, or queen.' },
  'pawn-space': { name: 'Missed grabbing space', tip: 'When nothing is happening, gain room with a safe pawn push.' },
  prevent: { name: 'Missed stopping their plan', tip: 'Before your own idea, ask what they want to do next.' },
  castle: { name: 'Delayed castling', tip: 'Castle before you start anything.' },
  develop: { name: 'Delayed development', tip: 'Bring out a new piece before moving one twice.' },
  'same-piece': { name: 'Moved the same piece twice', tip: 'In the opening, each move should bring out something new.' },
  'early-queen': { name: 'Queen out too early', tip: 'Early queens get chased, and each chase costs a move.' },
  'rook-file': { name: 'Rook missed an open file', tip: 'Rooks belong on files without your own pawns.' },
  'king-active': { name: 'Passive king in the endgame', tip: 'With the queens off, the king is a fighting piece.' },
  activity: { name: 'Left a piece passive', tip: 'Find your worst-placed piece and improve it.' },
  defend: { name: 'Missed adding a defender', tip: 'Protect what is under pressure before moving on.' },
  trade: { name: 'Avoided a good trade', tip: 'Trade when it helps your structure or removes their best piece.' },
  opposition: { name: 'Missed the opposition', tip: 'With only kings and pawns left, try to face their king with one square between.' },
  'rook-behind': { name: 'Rook not behind the passed pawn', tip: 'Rooks work best behind passed pawns, yours or theirs.' },
  'make-passer': { name: 'Missed making a passed pawn', tip: 'In endgames, look for the pawn move that leaves nothing in its way.' },
  'stop-passer': { name: 'Let a passed pawn run', tip: 'Block a passed pawn before it gets far.' },
  'trade-ahead': { name: 'Avoided a trade while ahead', tip: "When you're ahead, trade pieces and keep pawns." },
  'king-attack': { name: 'Missed joining the attack', tip: 'An attack usually needs three pieces. Bring one more before you strike.' },
  'king-pawns': { name: 'Loosened your king', tip: 'Leave the pawns in front of your king alone while their pieces aim at it.' },
  'king-guard': { name: 'Took a guard off your king', tip: 'Count attackers and defenders around your king before moving a piece away.' },
  'weak-pawn': { name: 'Left yourself a weak pawn', tip: 'Before a pawn trade, picture which pawns are left without neighbors.' },
  outpost: { name: 'Missed a strong knight square', tip: 'Look for squares your pawn holds and their pawns can never attack.' },
  'gave-outpost': { name: 'Gave up a key square', tip: 'Pawns never move back, so check which squares each push gives away.' },
  'shut-in': { name: 'Shut in your bishop', tip: 'Before a pawn move, check which of your bishops it blocks.' },
  'pile-pin': { name: 'Missed pressure on a pin', tip: 'A pinned piece can hardly move, so add attackers until it falls.' },
  'bad-recapture': { name: 'Allowed doubled pawns', tip: 'Before you block or move a defender, check what can still take back. A pinned piece only looks like a guard.' },
  stalemate: { name: 'Stalemate', tip: 'When you are winning big, make sure they still have a legal move.' },
  unclear: { name: 'No clear pattern', tip: 'Play through the better line to see the idea.' },
};

export interface Theme {
  id: NoteId;
  group: Group;
  /** Moves where this was the main problem. */
  count: number;
  games: number;
  /** Winning chances those moves gave away in total (1 = one full game). */
  lost: number;
  /** Costliest examples first. */
  examples: { meta: GameMeta; ply: number; san: string; loss: number; text: string }[];
}

/** Your costly moves the coach hasn't double-checked, so they aren't counted. */
export function uncheckedCount(games: { data: AnalyzedGame; side: 'w' | 'b' }[]): number {
  return games.reduce((s, { data: d, side }) => s + coachGame(d.game, d.review, d.evals, d.deep, side).filter((c) => !c.notes.length).length, 0);
}

/** What costs you most, across games: each costly move counts once, under its main note. */
export function themesOf(games: { data: AnalyzedGame; side: 'w' | 'b' }[]): Theme[] {
  const by = new Map<NoteId, Theme & { ids: Set<string> }>();
  for (const { data, side } of games) {
    const { game, review, evals, deep } = data;
    for (const c of coachGame(game, review, evals, deep, side)) {
      const n = c.notes[0];
      if (!n) continue; // not double-checked yet
      const id: NoteId = n.id === 'allowed-free-piece' ? 'hung' : n.id;
      const t = by.get(id) ?? { id, group: n.group, count: 0, games: 0, lost: 0, examples: [], ids: new Set<string>() };
      t.count++;
      t.ids.add(game.meta.id);
      t.games = t.ids.size;
      t.lost += c.review.pointLoss;
      t.examples.push({ meta: game.meta, ply: c.ply.ply, san: c.ply.san, loss: c.review.pointLoss, text: n.text });
      by.set(id, t);
    }
  }
  return [...by.values()]
    .map(({ ids: _ids, ...t }) => ({ ...t, examples: t.examples.sort((a, b) => b.loss - a.loss).slice(0, 5) }))
    .sort((a, b) => b.lost - a.lost);
}
