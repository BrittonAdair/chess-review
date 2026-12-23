import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Arrow } from 'react-chessboard';
import { checkPly } from '../analysis/coach/coach';
import { evaluateMove } from '../analysis/evaluateMove';
import { buildLine, type LineMove } from '../analysis/line';
import { gradeAttempt, recordAttempt, type AttemptResult, type TrainScope } from '../analysis/puzzles';
import { withSearchCache } from '../engine/searchCache';
import { getLiveEngine } from '../engine/stockfish';
import { tryMove } from '../game/explore';
import type { GameMeta } from '../game/types';
import { loadMyNames, loadPref, PREF_TRAIN_SCOPE, savePref } from '../lib/prefs';
import { playMoveSound, soundFor } from '../lib/sound';
import { CoachNotes } from './CoachPanel';
import { CLASSIFICATION_INFO, MoveIcon } from './classificationStyle';
import { ReviewBoard } from './ReviewBoard';
import { useLinePlayback } from './useLinePlayback';
import { EvalBar } from './EvalBar';
import { SideLinePanel } from './SideLinePanel';
import { useSideLine } from './useSideLine';
import { useTrainer } from './useTrainer';
import type { Classification } from '../analysis/classify';

interface Props {
  onBack: () => void;
  /** Opens the puzzle's game in the review at the given position index. */
  onOpenGame: (meta: GameMeta, index: number) => void;
}

type Attempt = { move: LineMove; san: string; from: string; to: string; fenAfter: string; result: AttemptResult | 'checking'; label?: Classification };

const HINT: CSSProperties = { backgroundColor: 'rgba(90, 160, 230, 0.55)' };
const TRIED: CSSProperties = { backgroundColor: 'rgba(255, 213, 0, 0.42)' };
const LINE: CSSProperties = { backgroundColor: 'rgba(80, 150, 230, 0.42)' };
const ARROW_BEST = 'rgba(70, 160, 50, 0.9)';

const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const SCOPES: { value: TrainScope; label: string }[] = [
  { value: 20, label: 'Last 20 games' },
  { value: 50, label: 'Last 50 games' },
  { value: 'all', label: 'All my games' },
];

function loadScope(): TrainScope {
  const v = loadPref(PREF_TRAIN_SCOPE);
  return v === 'all' ? 'all' : v === '50' ? 50 : 20;
}

/** "Train on your mistakes": the position before each of your errors; find a better move. */
export function TrainScreen({ onBack, onOpenGame }: Props) {
  const [names] = useState(loadMyNames);
  const [scope, setScope] = useState<TrainScope>(loadScope);
  const { data, saveProgress } = useTrainer(names, scope);
  const [index, setIndex] = useState(0);
  const changeScope = (s: TrainScope) => {
    setScope(s);
    savePref(PREF_TRAIN_SCOPE, String(s));
    setIndex(0);
  };
  const scopePicker = (
    <label className="train-scope muted small">
      From{' '}
      <select value={String(scope)} onChange={(e) => changeScope(e.target.value === 'all' ? 'all' : (Number(e.target.value) as TrainScope))}>
        {SCOPES.map((s) => (
          <option key={s.value} value={String(s.value)}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [hint, setHint] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { playback, play, stop } = useLinePlayback();
  /** After solving or revealing: explore on with the engine (Space, arrows). */
  const side = useSideLine();
  const { begin: beginSide, end: endSide } = side;

  const puzzle = data?.puzzles[index];
  const source = puzzle ? data?.sources.get(puzzle.gameId) : undefined;

  useEffect(() => {
    setAttempt(null);
    setHint(false);
    setRevealed(false);
    stop();
    endSide();
  }, [index, stop, endSide]);

  // Stepping through the line yourself stops the animation.
  useEffect(() => stop(), [side.cursor, side.moves, stop]);

  // A sound for each step of the solution line.
  const stepSan = playback && playback.step > 0 ? playback.line.moves[playback.step - 1]?.san : undefined;
  useEffect(() => {
    if (stepSan) playMoveSound(soundFor(stepSan));
  }, [stepSan, playback?.step]);

  const solvedCount = useMemo(
    () => (data ? data.puzzles.filter((p) => data.progress[p.id]?.solved).length : 0),
    [data],
  );

  const onMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (!puzzle || !data || attempt || playback) return false;
      const move = tryMove(puzzle.fen, from, to, promotion);
      if (!move) return false;
      playMoveSound(soundFor(move.san));
      setAttempt({ move, san: move.san, from: move.from, to: move.to, fenAfter: move.fenAfter, result: 'checking' });
      void evaluateMove(withSearchCache(getLiveEngine()), puzzle.fen, move.san).then((e) => {
        const result = gradeAttempt(e);
        if (result === 'solved') beginSide(puzzle.fen, [move]);
        setAttempt((a) => (a && a.san === move.san ? { ...a, result, label: e.legal ? e.classification : undefined } : a));
        saveProgress(recordAttempt(data.progress, puzzle.id, result));
      });
      return true;
    },
    [puzzle, data, attempt, playback, saveProgress, beginSide],
  );

  if (!data) {
    return (
      <main className="train">
        <TrainHeader onBack={onBack} />
        <p className="muted">Collecting your mistakes from analyzed games…</p>
      </main>
    );
  }
  if (!puzzle) {
    return (
      <main className="train">
        <TrainHeader onBack={onBack}>{scopePicker}</TrainHeader>
        <div className="card">
          <p>No puzzles yet.</p>
          <p className="muted small">
            Every Mistake, Miss, or Blunder you ({names.join(' or ')}) make in an analyzed game becomes a puzzle. Open a few of your games
            so they get analyzed, then come back. Your usernames can be changed in Settings.
          </p>
        </div>
      </main>
    );
  }

  const playbackMove = playback && playback.step > 0 ? playback.line.moves[playback.step - 1] : undefined;
  const fen = playback ? (playbackMove?.fenAfter ?? playback.line.startFen) : (side.fen ?? attempt?.fenAfter ?? puzzle.fen);
  const solved = attempt?.result === 'solved';
  const finished = solved || revealed;
  const bestFrom = puzzle.best.uci.slice(0, 2);

  const highlights: Record<string, CSSProperties> = playbackMove
    ? { [playbackMove.from]: LINE, [playbackMove.to]: LINE }
    : side.active
      ? side.lastMove
        ? { [side.lastMove.from]: LINE, [side.lastMove.to]: LINE }
        : {}
      : attempt
      ? { [attempt.from]: TRIED, [attempt.to]: TRIED }
      : hint
        ? { [bestFrom]: HINT }
        : {};
  const arrows: Arrow[] =
    finished && !playback && (!side.active || side.cursor === 0)
      ? [{ startSquare: bestFrom, endSquare: puzzle.best.uci.slice(2, 4), color: ARROW_BEST }]
      : [];

  const sideName = puzzle.youPlay === 'white' ? 'White' : 'Black';
  const moveNo = source?.game.plies[puzzle.ply - 1]?.moveNumber;
  const tryAgain = () => {
    setAttempt(null);
    stop();
  };
  const showSolution = () => {
    setRevealed(true);
    setAttempt(null);
    // Shows the best move; → or Space steps through the rest of the engine line.
    beginSide(puzzle.fen, buildLine(puzzle.fen, puzzle.best.pv).moves, 1);
  };
  const playLine = () => play(buildLine(puzzle.fen, puzzle.best.pv));

  return (
    <main className="train">
      <TrainHeader onBack={onBack}>
        <span className="muted small">
          Puzzle {index + 1} of {data.puzzles.length} · {solvedCount} solved · from {data.gamesUsed} of your{' '}
          {data.gamesTotal} analyzed games
        </span>
        {scopePicker}
      </TrainHeader>

      <div className="review-body">
        <section className="board-col">
          <div className="board-row">
            <EvalBar score={side.active && !playback ? side.live?.result?.lines[0]?.score : undefined} orientation={puzzle.youPlay} />
            <ReviewBoard
              fen={fen}
              orientation={puzzle.youPlay}
              interactive={side.active ? !playback : !attempt && !playback && !finished}
              highlights={highlights}
              arrows={arrows}
              onMove={side.active ? side.onMove : onMove}
              className={playback ? 'in-line' : ''}
            />
          </div>
        </section>

        <aside className="side-panel card">
          <h2 className="train-prompt">{sideName} to move. Find a better move.</h2>
          <p className="muted small">
            From your game vs {puzzle.opponent}
            {puzzle.date ? ` (${dateFmt.format(puzzle.date)})` : ''}
            {moveNo ? `, move ${moveNo}` : ''}. You played <strong>{puzzle.played.san}</strong>{' '}
            <MoveIcon label={puzzle.played.label} /> {CLASSIFICATION_INFO[puzzle.played.label].name.toLowerCase()}.
          </p>

          {attempt && (
            <p className={`train-result ${attempt.result}`} aria-live="polite">
              {attempt.result === 'checking' && <>Checking {attempt.san} with Stockfish…</>}
              {attempt.result === 'solved' && (
                <>
                  ✓ <strong>{attempt.san}</strong> is {attempt.label && CLASSIFICATION_INFO[attempt.label].name.toLowerCase()}. Solved!
                  {attempt.san !== puzzle.best.san && <> The engine's top move was {puzzle.best.san}.</>}
                </>
              )}
              {attempt.result === 'close' && (
                <>
                  Close: <strong>{attempt.san}</strong> is okay, but there's something better.
                </>
              )}
              {attempt.result === 'wrong' && attempt.label && (
                <>
                  ✗ <strong>{attempt.san}</strong> is {/^[aeiou]/i.test(attempt.label) ? 'an' : 'a'}{' '}
                  {CLASSIFICATION_INFO[attempt.label].name.toLowerCase()}.
                </>
              )}
            </p>
          )}
          {revealed && !attempt && (
            <p className="train-result revealed">
              The engine plays <strong>{puzzle.best.san}</strong>.
            </p>
          )}

          <div className="train-actions">
            {!finished && !attempt && (
              <button className="secondary small-btn" onClick={() => setHint(true)} disabled={hint}>
                💡 Hint
              </button>
            )}
            {attempt && !solved && attempt.result !== 'checking' && (
              <button className="small-btn" onClick={tryAgain}>
                ↺ Try again
              </button>
            )}
            {!finished && (
              <button className="secondary small-btn" onClick={showSolution}>
                Show solution
              </button>
            )}
            {finished && (
              <button className="secondary small-btn" onClick={playLine}>
                ▶︎ Play the line
              </button>
            )}
            <button className="small-btn" onClick={() => setIndex((i) => (i + 1) % data.puzzles.length)}>
              Next puzzle →
            </button>
          </div>

          {finished && !playback && <SideLinePanel side={side} />}

          {finished && source && (
            <>
              <CoachNotes notes={checkPly(source.game, source.review, source.evals, source.deep, puzzle.ply).notes} />
              <button className="link-button small" onClick={() => onOpenGame(source.game.meta, puzzle.ply)}>
                Open this move in the game review
              </button>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}

function TrainHeader({ onBack, children }: { onBack: () => void; children?: ReactNode }) {
  return (
    <header className="review-header">
      <button className="secondary" onClick={onBack} aria-label="Back to games">
        ← Games
      </button>
      <div className="review-title">
        <strong>🎯 Train on your mistakes</strong>
        {children}
      </div>
    </header>
  );
}
