import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Arrow } from 'react-chessboard';
import type { Classification } from '../analysis/classify';
import { buildLine, type Line } from '../analysis/line';
import { formatScore } from '../analysis/score';
import { checkPly, coachGame, COACHED, whatHappened, yourChance } from '../analysis/coach/coach';
import { clockNote } from '../analysis/coach/clock';
import { moveFactsShown, sacrificeFact } from '../analysis/coach/facts';
import { gameStory } from '../analysis/coach/summary';
import { habitNote } from '../analysis/coach/habits';
import { pawnPurposes } from '../analysis/coach/pawns';
import { flipVoice } from '../analysis/coach/voice';
import { applyBoardMove, exploreFen, tryMove, tryUci, type ExploreState } from '../game/explore';
import { uciToSan } from '../game/notation';
import { fenAt } from '../game/parse';
import { outcomeFor, type Color, type ParsedGame } from '../game/types';
import { formatClock, inTimeTrouble } from '../game/clock';
import { playMoveSound, setMuted, soundFor, useMuted } from '../lib/sound';
import { timeStats } from '../analysis/timeStats';
import { AnalysisStatusBar } from './AnalysisStatusBar';
import { CLASSIFICATION_INFO, MoveIcon } from './classificationStyle';
import { CoachList, CoachNotes } from './CoachPanel';
import { useHabits } from './useHabits';
import { EvalBar } from './EvalBar';
import { ExploreBanner } from './ExploreBanner';
import { GameSummary } from './GameSummary';
import { MoveList } from './MoveList';
import { ReviewBoard } from './ReviewBoard';
import { useAnalysis } from './useAnalysis';
import { useBoardNavigation } from './useBoardNavigation';
import { useDeepAnalysis } from './useDeepAnalysis';
import { useLinePlayback } from './useLinePlayback';
import { useLiveEval } from './useLiveEval';
import { useReview } from './useReview';
import { WinGraph } from './WinGraph';

interface Props {
  game: ParsedGame;
  onBack: () => void;
  onOpenSettings: () => void;
  /** Position index to start at (default: the start of the game). */
  initialIndex?: number;
}

const LAST_MOVE_STYLE: CSSProperties = { backgroundColor: 'rgba(255, 213, 0, 0.42)' };
const LINE_MOVE_STYLE: CSSProperties = { backgroundColor: 'rgba(80, 150, 230, 0.42)' };
const EXPLORE_MOVE_STYLE: CSSProperties = { backgroundColor: 'rgba(150, 110, 220, 0.42)' };

const ARROW_BEST = 'rgba(70, 160, 50, 0.9)';
const ARROW_PLAYED_BAD = 'rgba(210, 50, 40, 0.85)';
const ARROW_PLAYED = 'rgba(235, 135, 30, 0.85)';

/** Moves that already were the engine's choice (or had no alternative): no arrows or better line. */
const NO_BETTER_LINE: Classification[] = ['brilliant', 'critical', 'best', 'forced', 'theory'];

const squarePair = (m: { from: string; to: string } | undefined, style: CSSProperties) =>
  m ? { [m.from]: style, [m.to]: style } : {};

export function ReviewScreen({ game, onBack, onOpenSettings, initialIndex = 0 }: Props) {
  const { meta, plies } = game;
  const total = plies.length;
  const [index, setIndex] = useState(() => Math.min(initialIndex, game.plies.length));
  const [explore, setExplore] = useState<ExploreState | null>(null);
  const [orientation, setOrientation] = useState<Color>(meta.myColor);
  const { playback, play, stop } = useLinePlayback();
  const boardCol = useRef<HTMLElement>(null);

  // Explore mode and playback run on the live engine; background analysis pauses meanwhile.
  const playbackMove = playback && playback.step > 0 ? playback.line.moves[playback.step - 1] : undefined;
  const playbackFen = playback ? (playbackMove?.fenAfter ?? playback.line.startFen) : null;
  const explFen = explore ? exploreFen(game, explore) : null;
  const liveFen = playbackFen ?? explFen;
  const live = useLiveEval(liveFen);

  const analysis = useAnalysis(game, liveFen !== null);
  const review = useReview(game, analysis.evals);
  const deep = useDeepAnalysis(game, review, analysis.status === 'done', liveFen !== null);

  const fen = liveFen ?? fenAt(game, index);

  // ----- navigation -----

  const go = useCallback(
    (i: number) => {
      stop();
      setExplore(null);
      setIndex(Math.max(0, Math.min(total, i)));
    },
    [total, stop],
  );

  const exitExplore = () => {
    stop();
    if (explore) setIndex(explore.returnIndex);
    setExplore(null);
  };

  const setCursor = (cursor: number) => setExplore((ex) => (ex ? { ...ex, cursor } : ex));

  const nav = {
    prev: () => {
      if (playback) return stop();
      if (explore) {
        // Relative updates, so quick repeated key presses each count.
        if (explore.cursor > 0) setExplore((ex) => (ex ? { ...ex, cursor: Math.max(0, ex.cursor - 1) } : ex));
        else go(explore.baseIndex - 1);
      } else setIndex((i) => Math.max(0, i - 1));
    },
    next: () => {
      if (playback) return stop();
      if (explore) setExplore((ex) => (ex ? { ...ex, cursor: Math.min(ex.moves.length, ex.cursor + 1) } : ex));
      else setIndex((i) => Math.min(total, i + 1));
    },
    first: () => (explore && !playback ? setCursor(0) : go(0)),
    last: () => (explore && !playback ? setCursor(explore.moves.length) : go(total)),
  };

  const makeMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (playback) return false;
      const move = tryMove(fen, from, to, promotion);
      if (!move) return false;
      const next = applyBoardMove(game, { explore, index }, move);
      setExplore(next.explore);
      setIndex(next.index);
      return true;
    },
    [playback, fen, game, explore, index],
  );

  /** Space: the engine's best move in the shown position (live engine while exploring). */
  const playBestMove = () => {
    if (playback) return;
    const uci = explore
      ? (live?.result?.bestMove ?? live?.result?.lines[0]?.pv[0])
      : (deep.results[index] ?? analysis.evals[index])?.lines[0]?.pv[0];
    const move = uci ? tryUci(fen, uci) : null;
    if (move) makeMove(move.from, move.to, move.uci[4]);
  };

  useBoardNavigation({ ...nav, bestMove: playBestMove, escape: () => (playback ? stop() : exitExplore()) });

  // Leaving the review (or switching games) ends any playback.
  useEffect(() => stop, [stop]);

  // ----- the current game move and its review -----

  const lastMove = index > 0 ? plies[index - 1] : undefined;
  const moveReview = lastMove ? review?.moves[lastMove.ply - 1] : undefined;
  const gameScore = analysis.evals[index]?.lines[0]?.score;
  const shownScore = liveFen ? live?.result?.lines[0]?.score : gameScore;

  // Prefer the deep (pass 2) analysis of the position before the move when we have it.
  const beforeEval = lastMove ? (deep.results[lastMove.ply - 1] ?? analysis.evals[lastMove.ply - 1]) : undefined;
  const bestLine = beforeEval?.lines[0];
  const hasBetterMove =
    !!lastMove && !!moveReview && !!bestLine?.pv[0] && bestLine.pv[0] !== lastMove.uci && !NO_BETTER_LINE.includes(moveReview.label);
  const betterMove = hasBetterMove ? uciToSan(lastMove.fenBefore, bestLine.pv[0]!) : undefined;
  const betterLine = useMemo(
    () => (hasBetterMove && lastMove && bestLine ? buildLine(lastMove.fenBefore, bestLine.pv) : undefined),
    [hasBetterMove, lastMove, bestLine],
  );

  const continueFromPlayback = () => {
    if (!playback) return;
    setExplore({
      baseIndex: index - 1,
      returnIndex: index,
      moves: playback.line.moves.slice(0, playback.step),
      cursor: playback.step,
    });
    stop();
  };

  // ----- board decorations -----

  const inGameView = !playback && !explore;
  const exploreLast = explore && explore.cursor > 0 ? explore.moves[explore.cursor - 1] : undefined;
  const highlights = useMemo(() => {
    if (playback) return squarePair(playbackMove, LINE_MOVE_STYLE);
    if (exploreLast) return squarePair(exploreLast, EXPLORE_MOVE_STYLE);
    const shownGameMove = explore ? plies[explore.baseIndex - 1] : lastMove;
    return squarePair(shownGameMove, LAST_MOVE_STYLE);
  }, [playback, playbackMove, exploreLast, explore, plies, lastMove]);

  const arrows = useMemo<Arrow[]>(() => {
    if (!inGameView || !hasBetterMove || !lastMove || !bestLine?.pv[0] || !moveReview) return [];
    const best = bestLine.pv[0];
    const bad = moveReview.label === 'mistake' || moveReview.label === 'miss' || moveReview.label === 'blunder';
    return [
      { startSquare: lastMove.from, endSquare: lastMove.to, color: bad ? ARROW_PLAYED_BAD : ARROW_PLAYED },
      { startSquare: best.slice(0, 2), endSquare: best.slice(2, 4), color: ARROW_BEST },
    ];
  }, [inGameView, hasBetterMove, lastMove, bestLine, moveReview]);

  const badge = inGameView && moveReview && lastMove ? { square: lastMove.to, label: moveReview.label } : undefined;

  // ----- move sounds -----

  // The move that produced the position shown, and the position before it.
  const shownMove: { san: string; fenBefore: string } | undefined = playback
    ? playbackMove && {
        san: playbackMove.san,
        fenBefore: playback.step > 1 ? playback.line.moves[playback.step - 2]!.fenAfter : playback.line.startFen,
      }
    : explore
      ? exploreLast && {
          san: exploreLast.san,
          fenBefore: explore.cursor > 1 ? explore.moves[explore.cursor - 2]!.fenAfter : fenAt(game, explore.baseIndex),
        }
      : lastMove && { san: lastMove.san, fenBefore: lastMove.fenBefore };

  // Play a sound only when the board advances exactly one move (not for jumps or stepping back).
  const muted = useMuted();
  const prevFen = useRef(fen);
  useEffect(() => {
    if (shownMove && prevFen.current === shownMove.fenBefore && prevFen.current !== fen) playMoveSound(soundFor(shownMove.san));
    prevFen.current = fen;
  }, [fen, shownMove]);


  // ----- coach -----

  const mySide = meta.myColor === 'white' ? 'w' : 'b';
  const coached = useMemo(
    () => (review ? coachGame(game, review, analysis.evals, deep.results, mySide) : []),
    [game, review, analysis.evals, deep.results, mySide],
  );
  const myMove = lastMove?.color === mySide;
  const habits = useHabits(deep.status === 'done');
  const { check, chance, extra } = useMemo(() => {
    const check = checkPly(game, review, analysis.evals, deep.results, index, myMove);
    const top = check.notes[0];
    return {
      check,
      chance: myMove || !top ? undefined : yourChance(game, review, analysis.evals, deep.results, index, top.group),
      extra: top ? [whatHappened(game, deep.results, index, top, myMove), ...(myMove ? [habitNote(habits, top.id, meta.id), clockNote(game, index)] : [])] : [],
    };
  }, [game, review, analysis.evals, deep.results, index, myMove, habits, meta.id]);
  /** What a move that wasn't costly does: plain facts first, then what a pawn move is for. */
  const pawnIdeas = useMemo(() => {
    if (!lastMove || !moveReview || COACHED.includes(moveReview.label)) return [];
    const gift = moveReview.label === 'brilliant' ? sacrificeFact(lastMove, (deep.results[index] ?? analysis.evals[index])?.lines[0]?.pv) : null;
    const facts = [...(gift ? [gift] : []), ...moveFactsShown(lastMove, plies[index - 2])];
    return [...facts, ...(facts.length ? [] : pawnPurposes(lastMove.fenBefore, lastMove.uci))].slice(0, 2);
  }, [lastMove, moveReview, plies, index, deep.results, analysis.evals]);
  const story = useMemo(() => (review && analysis.status === 'done' ? gameStory(game, review, mySide) : []), [game, review, analysis.status, mySide]);

  // Clocks at the game position shown (frozen while exploring or playing a line).
  const clockIndex = explore ? explore.baseIndex : index;
  const clockFor = (color: Color) => {
    const tc = game.timeControl;
    if (!tc || !plies.some((p) => p.clock !== undefined)) return undefined;
    const side = color === 'white' ? 'w' : 'b';
    const seconds = clockLeft(plies, clockIndex, side) ?? tc.base;
    const toMove = fenAt(game, clockIndex).split(' ')[1] === side;
    return { seconds, active: toMove && !explore && !playback, trouble: inTimeTrouble(seconds, tc) };
  };
  const topColor: Color = orientation === 'white' ? 'black' : 'white';
  const bottomColor: Color = orientation;

  const coachContext = playback
    ? 'better line'
    : explore
      ? 'your side line'
      : lastMove
        ? `${lastMove.moveNumber}${lastMove.color === 'w' ? '.' : '...'} ${lastMove.san} · ${myMove ? 'your' : 'their'} move`
        : 'start of the game';

  const top = orientation === 'white' ? meta.black : meta.white;
  const bottom = orientation === 'white' ? meta.white : meta.black;
  const outcome = outcomeFor(meta.result, meta.myColor);
  const basePly = explore ? plies[explore.baseIndex - 1] : undefined;
  const atStart = explore ? explore.cursor === 0 && explore.baseIndex === 0 : index === 0;
  const atEnd = explore ? explore.cursor === explore.moves.length : index === total;

  return (
    <main className="review">
      <header className="review-header">
        <button className="secondary" onClick={onBack} aria-label="Back to games">
          ← Games
        </button>
        <div className="review-title">
          <strong>
            {meta.white.name} vs {meta.black.name}
          </strong>
          <span className="muted">
            {[meta.result !== '*' ? meta.result : null, meta.resultDetail, meta.timeControl]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        {meta.url && (
          <a className="muted small" href={meta.url} target="_blank" rel="noreferrer">
            {meta.source === 'lichess' ? 'Lichess' : 'Chess.com'} ↗
          </a>
        )}
        <button
          className="secondary small-btn"
          onClick={() => setMuted(!muted)}
          aria-label={muted ? 'Turn move sounds on' : 'Turn move sounds off'}
          title={muted ? 'Sounds off' : 'Sounds on'}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        <button className="secondary small-btn" onClick={onOpenSettings} aria-label="Settings" title="Settings">
          ⚙
        </button>
      </header>

      <div className="review-body three-col">
        <aside className="coach-panel card" aria-label="Coach">
          <div className="coach-head">
            <strong>✦ Coach</strong>
            <span className="muted small">{coachContext}</span>
          </div>
          {inGameView && check.notes.length > 0 && <CoachNotes notes={check.notes} chance={chance} extra={extra} />}
          {inGameView && check.status === 'unchecked' && (
            <p className="muted small">
              {deep.status === 'running' || deep.status === 'waiting' || analysis.status !== 'done'
                ? 'This looks costly. Double-checking with a deeper search before I explain it…'
                : "This looks costly, but the double-check hasn't finished, so I won't explain it yet. Resume it to see why."}
            </p>
          )}
          {inGameView && check.status === 'cleared' && (
            <p className="muted small">This looked costly at first, but a deeper search says it was about as good as the alternatives.</p>
          )}
          {inGameView && lastMove && pawnIdeas.length > 0 && (
            <div className="pawn-ideas">
              <strong>What {lastMove.san} does</strong>
              <ul>
                {pawnIdeas.map((p) => (
                  <li key={p.id}>It {myMove ? p.text : flipVoice(p.text)}.</li>
                ))}
              </ul>
            </div>
          )}
          {inGameView && lastMove && moveReview && check.status === 'quiet' && !pawnIdeas.length && (
            <p className="muted small">The engine doesn't see a problem with this move.</p>
          )}
          {playback && <p className="muted small">Watching the engine's line. Stop it to get back.</p>}
          {explore && !playback && <p className="muted small">You're off the game's path. Go back to the game to see the coach.</p>}
          {review && analysis.status === 'done' && plies.length > 0 && (
            <div className="coach-summary">
              {story.length > 0 && !explore && (index === 0 || index === plies.length) && (
                <>
                  <h3>The story of this game</h3>
                  <p className="small">{story.join(' ')}</p>
                </>
              )}
              <h3>Your costly moves</h3>
              {!coached.length && <p className="muted small">The engine didn't find a costly move from you in this game.</p>}
              <CoachList
                moves={coached}
                current={explore ? -1 : index}
                onSelect={(ply) => {
                  go(ply);
                  // On a phone the board may be scrolled out of view above the list.
                  if (boardCol.current && boardCol.current.getBoundingClientRect().top < 0) boardCol.current.scrollIntoView({ behavior: 'smooth' });
                }}
              />
            </div>
          )}
        </aside>

        <section className="board-col" ref={boardCol}>
          <PlayerBar name={top.name} rating={top.rating} clock={clockFor(topColor)} />
          <div className="board-row">
            <EvalBar score={shownScore} orientation={orientation} />
            <ReviewBoard
              fen={fen}
              orientation={orientation}
              interactive={!playback}
              highlights={highlights}
              badge={badge}
              arrows={arrows}
              onMove={makeMove}
              className={playback ? 'in-line' : explore ? 'in-explore' : ''}
            />
          </div>
          <PlayerBar name={bottom.name} rating={bottom.rating} clock={clockFor(bottomColor)} />

          <nav className="nav-buttons" aria-label="Move navigation">
            <button onClick={nav.first} disabled={atStart} aria-label="First move">
              ⏮︎
            </button>
            <button onClick={nav.prev} disabled={atStart} aria-label="Previous move">
              ◀︎
            </button>
            <button onClick={nav.next} disabled={atEnd} aria-label="Next move">
              ▶︎
            </button>
            <button onClick={nav.last} disabled={atEnd} aria-label="Last move">
              ⏭︎
            </button>
            <button
              className="secondary"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              aria-label="Flip board"
              title="Flip board"
            >
              ⇅
            </button>
          </nav>
          {/* Phones have no Space or Esc: the same actions as buttons, right under the board. */}
          <div className="touch-actions touch-only">
            {playback || explore ? (
              <button className="secondary small-btn" onClick={() => (playback ? stop() : exitExplore())}>
                ↩ Back to game
              </button>
            ) : (
              betterLine && (
                <button className="secondary small-btn" onClick={() => play(betterLine)}>
                  ▶︎ Better line
                </button>
              )
            )}
            {!playback && (
              <button className="secondary small-btn" onClick={playBestMove}>
                ★ Engine's move
              </button>
            )}
          </div>
          <p className="board-hint muted small key-only">
            Move pieces to explore · Space: engine's move · Esc: back to game · Right-click: mark (Shift: circle)
          </p>
        </section>

        <aside className="side-panel card">
          <AnalysisStatusBar analysis={analysis} deep={deep} canRedo={liveFen === null} />
          {review && plies.length > 0 && (
            <GameSummary
              meta={meta}
              review={review}
              time={timeStats(game, review)}
            />
          )}
          <WinGraph
            evals={analysis.evals}
            plies={plies}
            current={explore ? explore.baseIndex : index}
            onSelect={go}
            turningPoints={review?.complete ? review.turningPoints : undefined}
            reviews={review?.moves}
          />

          {explore ? (
            <ExploreBanner
              explore={explore}
              from={basePly ? `from ${basePly.moveNumber}${basePly.color === 'w' ? '.' : '...'} ${basePly.san}` : 'from the start'}
              fen={fen}
              live={live}
              onCursor={setCursor}
              onExit={exitExplore}
            />
          ) : (
            <>
              <div className="side-status">
                <span className="side-status-move">
                  {index === 0 ? 'Start' : `${lastMove!.moveNumber}${lastMove!.color === 'w' ? '.' : '…'} ${lastMove!.san}`}
                  {moveReview && (
                    <span className={`cls-text cls-${moveReview.label}`}>
                      <MoveIcon label={moveReview.label} /> {CLASSIFICATION_INFO[moveReview.label].name}
                    </span>
                  )}
                  {gameScore && <span className="eval-chip">{formatScore(gameScore)}</span>}
                </span>
                <span className="muted small">
                  {index}/{total}
                  {meta.source !== 'fen' &&
                    outcome !== 'unknown' &&
                    ` · you ${outcome === 'win' ? 'won' : outcome === 'loss' ? 'lost' : 'drew'}`}
                </span>
              </div>
              {betterMove && betterLine && (
                <div className="better-move">
                  <span className="small">
                    Engine preferred <strong>{betterMove}</strong>
                    {deep.results[lastMove!.ply - 1] && <span className="muted"> · deep check</span>}
                  </span>
                  {playback ? (
                    <span className="better-move-actions">
                      <button className="small-btn" onClick={continueFromPlayback}>
                        ↳ Continue from here
                      </button>
                      <button className="secondary small-btn" onClick={stop}>
                        ■ Stop
                      </button>
                    </span>
                  ) : (
                    <button className="small-btn" onClick={() => play(betterLine)}>
                      ▶︎ Show the better line
                    </button>
                  )}
                </div>
              )}
              {playback && <LineBanner line={playback.line} step={playback.step} />}
            </>
          )}
          <MoveList
            plies={plies}
            current={explore ? -1 : index}
            onSelect={go}
            reviews={review?.moves}
            timeControl={game.timeControl}
          />
        </aside>
      </div>
    </main>
  );
}

function LineBanner({ line, step }: { line: Line; step: number }) {
  return (
    <p className="line-banner small" aria-live="polite">
      {line.moves.map((m, i) => {
        const label = m.color === 'w' ? `${m.moveNumber}. ${m.san}` : i === 0 ? `${m.moveNumber}... ${m.san}` : m.san;
        return (
          <span key={i} className={i === step - 1 ? 'current' : i < step ? 'played' : 'upcoming'}>
            {label}{' '}
          </span>
        );
      })}
    </p>
  );
}

/** Clock left for `side` after its last move up to position `index` (undefined before its first move). */
function clockLeft(plies: ParsedGame['plies'], index: number, side: 'w' | 'b'): number | undefined {
  for (let i = Math.min(index, plies.length) - 1; i >= 0; i--) {
    const p = plies[i]!;
    if (p.color === side && p.clock !== undefined) return p.clock;
  }
  return undefined;
}

interface PlayerClock {
  seconds: number;
  /** This side is to move at the position shown. */
  active: boolean;
  trouble: boolean;
}

function PlayerBar({ name, rating, clock }: { name: string; rating?: number; clock?: PlayerClock }) {
  return (
    <div className="player-bar">
      <span className="player-name">
        {name}
        {rating !== undefined && <span className="muted"> ({rating})</span>}
      </span>
      {clock && (
        <span
          className={`player-clock ${clock.active ? 'active' : ''} ${clock.trouble ? 'trouble' : ''}`}
          title="Clock at this point in the game"
        >
          {formatClock(clock.seconds)}
        </span>
      )}
    </div>
  );
}
