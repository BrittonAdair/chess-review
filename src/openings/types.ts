import type { Score } from '../analysis/score';

/** One course in openings/courses.config.json. */
export interface CourseConfig {
  id: string;
  name: string;
  /** The side I play. */
  side: 'white' | 'black';
  /** Optional starting position (default: the normal start). */
  startFen?: string;
  /** Moves (SAN, either side) that define the course and are always played first, e.g. ["d4"]. */
  startMoves?: string[];
  /**
   * My preferred setup moves, in order (SAN). At my turn, the first one not yet played that is
   * legal is chosen if Stockfish rates it within `maxLoss` of its top move; this keeps a course
   * in its own opening (e.g. the KID rather than the Grünfeld).
   */
  setupMoves?: string[];
  /** Soft-highlighted key squares for the ideas overlay (step 4). */
  keySquares?: string[];
}

/** Tree-building settings (spec defaults; shared by all courses unless a course overrides them). */
export interface BuildSettings {
  /** Lichess rating groups for opponent moves. */
  myRating: number[];
  /** Lichess rating groups for choosing my moves (plus the masters database). */
  strongBand: number[];
  speeds: string[];
  /** Opponent moves: include each move with at least this share... */
  minOpponentShare: number;
  /** ...until the included moves cover this share of games. */
  opponentCoverage: number;
  /** Stop expanding a branch below this many games at myRating. */
  minGames: number;
  /** ...or at this many plies from the starting position... */
  maxPlies: number;
  /**
   * ...or when the line is reached in fewer than this share of games after the start moves
   * (the product of the opponent's move frequencies along the line). Not in the original spec:
   * added so the tree stays within 50-300 cards; tune it if a course is too big or too small.
   */
  minReach: number;
  /** My candidates: moves with at least this share at strongBand (or in masters). */
  minCandidateShare: number;
  /** Engine depth for every evaluation. */
  depth: number;
  /** Candidates within this many pawns of each other count as a near-tie (more popular wins). */
  tieMargin: number;
  /** Never pick a move more than this many pawns worse than the engine's top move. */
  maxLoss: number;
  /** Opponent moves with at least this share are checked for mistakes... */
  mistakeMinShare: number;
  /** ...and flagged when at least this many pawns worse for them than their best move. */
  mistakeSwing: number;
  /** A flagged move whose players score below this gets priority. */
  mistakePriorityScore: number;
  /** Refutation length in plies (my reply plus the engine line). */
  refutationPlies: [number, number];
}

export interface WDL {
  white: number;
  draws: number;
  black: number;
}

/** How my move at a position was chosen (kept for checking the build). */
export interface MyChoice {
  reason: 'setup' | 'best-candidate' | 'popular-near-tie' | 'engine' | 'refutation';
  /** Engine top move and its eval (pawns, my point of view). */
  engineTop: { san: string; pawns: number };
  candidates: { san: string; share: number; pawns: number }[];
}

export interface MistakeInfo {
  /** Pawns the move gives away versus the opponent's best move. */
  swing: number;
  /** Score (0-1) of the players who made this move, at myRating. */
  moverScore: number;
  priority: boolean;
  /** My best reply plus the engine line. */
  refutation: { san: string[]; uci: string[]; score: Score };
}

export interface CourseNode {
  /** The moves from the start, UCI, joined by spaces ("" for the root). */
  id: string;
  ply: number;
  /** Position after `san` (the start position for the root). */
  fen: string;
  san?: string;
  uci?: string;
  /** Who played `san`. */
  mover?: 'me' | 'opp';
  /** Who moves in this position. */
  toMove: 'me' | 'opp';
  /** Games and results for `san` at the rating used for that move (myRating for opponent moves). */
  games?: number;
  /** Share of games at the parent that continued with `san`. */
  freq?: number;
  /** Share of games after the start moves that reach this position (opponent frequencies multiplied). */
  reach?: number;
  wdl?: WDL;
  /** Engine eval of this position (White's point of view), when computed. */
  eval?: Score;
  opening?: string;
  isMainLine?: boolean;
  isMistake?: boolean;
  mistake?: MistakeInfo;
  /** At my turn: why my move was chosen. */
  choice?: MyChoice;
  children: CourseNode[];
}

export interface CourseFile {
  version: 1;
  id: string;
  name: string;
  side: 'white' | 'black';
  builtAt: string;
  settings: BuildSettings;
  stats: CourseStats;
  root: CourseNode;
}

export interface CourseStats {
  nodes: number;
  /** Positions where it is my move and the course has an answer (spaced-repetition cards). */
  myMoveCards: number;
  mistakes: number;
  maxPly: number;
  engineEvals: number;
}
