import { Chess } from 'chess.js';
import { buildLine } from '../analysis/line';
import type { OpeningBook } from '../analysis/openings';
import { terminalEval } from '../analysis/pass1';
import type { Score } from '../analysis/score';
import type { BuildSettings, CourseConfig, CourseFile, CourseNode, CourseStats, MyChoice, WDL } from './types';

/** Move statistics for a position, as the Lichess opening explorer returns them. */
export interface ExplorerMove extends WDL {
  uci: string;
  san: string;
}
export interface ExplorerResult extends WDL {
  moves: ExplorerMove[];
}

/** Where move statistics come from (the Lichess explorer in the build script, a fake in tests). */
export interface Explorer {
  lichess(fen: string, ratings: number[], speeds: string[]): Promise<ExplorerResult>;
  masters(fen: string): Promise<ExplorerResult>;
}

/** Engine verdict on a position: score (White's point of view) and the best line (UCI). */
export interface PositionEval {
  score: Score;
  pv: string[];
}
export interface Evaluator {
  evaluate(fen: string): Promise<PositionEval>;
}

export interface BuildContext {
  course: CourseConfig;
  settings: BuildSettings;
  explorer: Explorer;
  engine: Evaluator;
  book: OpeningBook;
  log?: (message: string) => void;
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const total = (r: WDL) => r.white + r.draws + r.black;

/** A score in pawns from one side's point of view; a forced mate counts as about 100 pawns. */
export function pawnsFor(score: Score, side: 'w' | 'b'): number {
  const sign = side === 'w' ? 1 : -1;
  if (score.kind === 'mate') return (score.winner === side ? 1 : -1) * (100 - score.moves / 10);
  return (sign * score.cp) / 100;
}

/** Points per game (0-1) for the side that played a move. */
export function moverScore(r: WDL, mover: 'w' | 'b'): number {
  const n = total(r);
  if (!n) return 0.5;
  return ((mover === 'w' ? r.white : r.black) + r.draws / 2) / n;
}

/**
 * Opponent moves to include: in order of popularity, each with at least `minShare` of games,
 * until the included moves cover `coverage` of games.
 */
export function selectOpponentMoves<T extends WDL>(moves: T[], positionGames: number, minShare: number, coverage: number): T[] {
  const sorted = [...moves].sort((a, b) => total(b) - total(a));
  const out: T[] = [];
  let covered = 0;
  for (const m of sorted) {
    const share = positionGames ? total(m) / positionGames : 0;
    if (share < minShare || covered >= coverage) break;
    out.push(m);
    covered += share;
  }
  return out;
}

interface Candidate {
  san: string;
  uci: string;
  share: number;
  pawns: number;
  setup: boolean;
}

/**
 * My move: the best-evaluated candidate (near-ties go to the more popular), never one more than
 * `maxLoss` below the engine's top move. A course setup move wins if it passes that check.
 */
export function chooseMyMove(
  candidates: Candidate[],
  engineTop: { san: string; uci: string; pawns: number },
  s: Pick<BuildSettings, 'tieMargin' | 'maxLoss'>,
): { move: { san: string; uci: string }; reason: MyChoice['reason'] } {
  const ok = candidates.filter((c) => c.pawns >= engineTop.pawns - s.maxLoss - 1e-9);
  const setup = ok.find((c) => c.setup);
  if (setup) return { move: setup, reason: 'setup' };
  // A setup move that only joined the list for the setup check (share 0) isn't a popularity candidate.
  const pool = ok.filter((c) => !c.setup || c.share > 0);
  if (!pool.length) return { move: engineTop, reason: 'engine' };
  const best = Math.max(...pool.map((c) => c.pawns));
  const near = pool.filter((c) => c.pawns >= best - s.tieMargin - 1e-9);
  const pick = near.sort((a, b) => b.share - a.share || b.pawns - a.pawns)[0]!;
  const reason = pick.pawns === best ? 'best-candidate' : 'popular-near-tie';
  return { move: pick, reason };
}

/** Builds a course tree from explorer statistics and engine evals (see the openings trainer spec). */
export async function buildCourse(ctx: BuildContext): Promise<CourseFile> {
  const { course, settings: s, explorer, engine, book } = ctx;
  const mySide: 'w' | 'b' = course.side === 'white' ? 'w' : 'b';
  let evals = 0;

  const evaluate = async (fen: string): Promise<PositionEval> => {
    const terminal = terminalEval(fen);
    if (terminal) return { score: terminal.lines[0]!.score, pv: [] };
    evals++;
    return engine.evaluate(fen);
  };

  const sideToMove = (fen: string): 'w' | 'b' => (fen.split(' ')[1] === 'b' ? 'b' : 'w');
  const whoMoves = (fen: string): 'me' | 'opp' => (sideToMove(fen) === mySide ? 'me' : 'opp');
  const play = (fen: string, move: string) => {
    const c = new Chess(fen);
    const m = c.move(move);
    return { san: m.san, uci: m.lan, fen: m.after };
  };
  const named = (fen: string) => book.name(fen) || undefined;

  const node = (fen: string, ply: number, id: string, extra: Partial<CourseNode> = {}): CourseNode => ({
    id,
    ply,
    fen,
    toMove: whoMoves(fen),
    ...(named(fen) ? { opening: named(fen) } : {}),
    ...extra,
    children: [],
  });

  // The course's fixed opening moves come first.
  const root = node(course.startFen ?? START_FEN, 0, '');
  let tip = root;
  for (const san of course.startMoves ?? []) {
    const m = play(tip.fen, san);
    const child = node(m.fen, tip.ply + 1, `${tip.id} ${m.uci}`.trim(), {
      san: m.san,
      uci: m.uci,
      mover: tip.toMove,
      isMainLine: true,
    });
    tip.children.push(child);
    tip = child;
  }

  const setupLeft = (playedByMe: Set<string>) => (course.setupMoves ?? []).filter((m) => !playedByMe.has(m));

  const expand = async (n: CourseNode, playedByMe: Set<string>): Promise<void> => {
    if (n.ply >= s.maxPlies) return;
    if (n.toMove === 'opp') await expandOpponent(n, playedByMe);
    else await expandMine(n, playedByMe);
  };
  const reachOf = (n: CourseNode) => n.reach ?? 1;

  const expandOpponent = async (n: CourseNode, playedByMe: Set<string>) => {
    const stats = await explorer.lichess(n.fen, s.myRating, s.speeds);
    const games = total(stats);
    if (games < s.minGames) return;
    const included = selectOpponentMoves(stats.moves, games, s.minOpponentShare, s.opponentCoverage);
    const checked = stats.moves.filter((m) => total(m) / games >= s.mistakeMinShare);
    const opp = sideToMove(n.fen);

    const best = await evaluate(n.fen);
    n.eval = best.score;
    const bestForOpp = pawnsFor(best.score, opp);

    const mainChild = included[0]?.uci;
    for (const m of checked) {
      const isIncluded = included.some((x) => x.uci === m.uci);
      // Play explorer moves by SAN: Lichess writes castling as king-takes-rook (e8h8), chess.js as e8g8.
      const after = play(n.fen, m.san);
      const childEval = await evaluate(after.fen);
      const swing = bestForOpp - pawnsFor(childEval.score, opp);
      const isMistake = swing >= s.mistakeSwing - 1e-9;
      if (!isIncluded && !isMistake) continue;
      const child = node(after.fen, n.ply + 1, `${n.id} ${after.uci}`.trim(), {
        san: after.san,
        uci: after.uci,
        mover: 'opp',
        games: total(m),
        freq: total(m) / games,
        reach: round4(reachOf(n) * (total(m) / games)),
        wdl: { white: m.white, draws: m.draws, black: m.black },
        eval: childEval.score,
        ...(n.isMainLine && m.uci === mainChild ? { isMainLine: true } : {}),
      });
      if (isMistake) {
        const [lo, hi] = s.refutationPlies;
        const line = buildLine(after.fen, childEval.pv, hi);
        const score = moverScore(m, opp);
        child.isMistake = true;
        child.mistake = {
          swing: Math.round(swing * 100) / 100,
          moverScore: Math.round(score * 1000) / 1000,
          priority: score < s.mistakePriorityScore,
          refutation: {
            san: line.moves.map((x) => x.san),
            uci: line.moves.map((x) => x.uci),
            score: childEval.score,
          },
        };
        if (line.moves.length < lo) ctx.log?.(`  short refutation after ${after.san} (${line.moves.length} plies)`);
      }
      n.children.push(child);
      // Rare mistakes (under the inclusion threshold) are kept as punish branches without expanding further;
      // lines reached in fewer than minReach of games stop here too.
      if (isIncluded && total(m) >= s.minGames && reachOf(n) * (total(m) / games) >= s.minReach) {
        await expand(child, playedByMe);
      }
    }
  };

  const expandMine = async (n: CourseNode, playedByMe: Set<string>) => {
    const position = await evaluate(n.fen);
    n.eval = position.score;
    const topUci = position.pv[0];
    if (!topUci) return; // game over
    const top = play(n.fen, topUci);
    const engineTop = { san: top.san, uci: top.uci, pawns: pawnsFor(position.score, mySide) };

    let move: { san: string; uci: string };
    let reason: MyChoice['reason'];
    const candidates: Candidate[] = [];

    if (n.isMistake) {
      // Punish it: after an opponent mistake my move is the engine's refutation.
      move = top;
      reason = 'refutation';
    } else {
      const [strong, masters] = await Promise.all([explorer.lichess(n.fen, s.strongBand, s.speeds), explorer.masters(n.fen)]);
      const strongGames = total(strong);
      const mastersGames = total(masters);
      // Keyed by standard UCI (from chess.js), so castling matches the engine's notation.
      const shares = new Map<string, { san: string; share: number }>();
      const add = (m: ExplorerMove, share: number) => {
        const { uci, san } = play(n.fen, m.san);
        shares.set(uci, { san, share: Math.max(shares.get(uci)?.share ?? 0, share) });
      };
      for (const m of strong.moves) add(m, strongGames ? total(m) / strongGames : 0);
      for (const m of masters.moves) add(m, mastersGames ? total(m) / mastersGames : 0);
      const wanted = setupLeft(playedByMe);
      const legal = new Chess(n.fen).moves();
      const setupHere = wanted.find((w) => legal.includes(w));
      const list = [...shares.entries()].filter(([, v]) => v.share >= s.minCandidateShare);
      if (setupHere && !list.some(([, v]) => v.san === setupHere)) {
        const m = play(n.fen, setupHere);
        list.push([m.uci, { san: m.san, share: shares.get(m.uci)?.share ?? 0 }]);
      }
      for (const [uci, v] of list) {
        const after = play(n.fen, uci);
        const e = uci === topUci ? position : await evaluate(after.fen);
        const pawns = uci === topUci ? engineTop.pawns : pawnsFor(e.score, mySide);
        candidates.push({ san: v.san, uci, share: v.share, pawns, setup: v.san === setupHere });
      }
      const chosen = chooseMyMove(candidates, engineTop, s);
      move = chosen.move;
      reason = chosen.reason;
    }

    const after = play(n.fen, move.uci);
    n.choice = {
      reason,
      engineTop: { san: engineTop.san, pawns: round2(engineTop.pawns) },
      candidates: candidates.map((c) => ({ san: c.san, share: round3(c.share), pawns: round2(c.pawns) })),
    };
    const child = node(after.fen, n.ply + 1, `${n.id} ${after.uci}`.trim(), {
      san: after.san,
      uci: after.uci,
      mover: 'me',
      reach: reachOf(n),
      ...(n.isMainLine ? { isMainLine: true } : {}),
    });
    n.children.push(child);
    ctx.log?.(`${' '.repeat(Math.min(n.ply, 20))}${moveLabel(n.ply, after.san)}  (${reason})`);
    const next = new Set(playedByMe);
    next.add(after.san);
    await expand(child, next);
  };

  tip.isMainLine = true;
  await expand(tip, new Set());

  const stats = collectStats(root);
  stats.engineEvals = evals;
  return {
    version: 1,
    id: course.id,
    name: course.name,
    side: course.side,
    builtAt: new Date().toISOString(),
    settings: s,
    stats,
    root,
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
const moveLabel = (ply: number, san: string) => `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'} ${san}`;

export function collectStats(root: CourseNode): CourseStats {
  let nodes = 0;
  let myMoveCards = 0;
  let mistakes = 0;
  let maxPly = 0;
  const walk = (n: CourseNode) => {
    nodes++;
    maxPly = Math.max(maxPly, n.ply);
    if (n.toMove === 'me' && n.children.length > 0) myMoveCards++;
    if (n.isMistake) mistakes++;
    n.children.forEach(walk);
  };
  walk(root);
  return { nodes, myMoveCards, mistakes, maxPly, engineEvals: 0 };
}

/** The spec's acceptance checks for a built course. Returns a list of problems (empty = pass). */
export function checkCourse(c: CourseFile): string[] {
  const problems: string[] = [];
  if (c.stats.myMoveCards < 50 || c.stats.myMoveCards > 300) {
    problems.push(`my-move cards: ${c.stats.myMoveCards} (expected 50 to 300)`);
  }
  const walk = (n: CourseNode) => {
    if (n.isMistake) {
      if (!n.mistake?.refutation.uci.length) problems.push(`mistake ${n.id} has no refutation`);
      if ((n.mistake?.swing ?? 0) < c.settings.mistakeSwing) problems.push(`mistake ${n.id} swing ${n.mistake?.swing}`);
    }
    if (n.choice && n.choice.reason !== 'engine' && n.choice.reason !== 'refutation') {
      const chosen = n.children[0]?.san;
      const cand = n.choice.candidates.find((x) => x.san === chosen);
      if (cand && cand.pawns < n.choice.engineTop.pawns - c.settings.maxLoss - 1e-9) {
        problems.push(`my move ${chosen} at ${n.id} is ${round2(n.choice.engineTop.pawns - cand.pawns)} worse than ${n.choice.engineTop.san}`);
      }
    }
    n.children.forEach(walk);
  };
  walk(c.root);
  return problems;
}
