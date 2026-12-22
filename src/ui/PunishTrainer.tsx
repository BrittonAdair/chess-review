import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Arrow } from 'react-chessboard';
import { evaluateMove } from '../analysis/evaluateMove';
import type { LineMove } from '../analysis/line';
import { gradeAttempt } from '../analysis/puzzles';
import { withSearchCache } from '../engine/searchCache';
import { getLiveEngine } from '../engine/stockfish';
import { tryMove } from '../game/explore';
import { playMoveSound, soundFor } from '../lib/sound';
import { orderPunish, type PunishCard } from '../openings/punish';
import { isLearned, nextDue, review, type CourseProgress, type Grade } from '../openings/srs';
import { EvalBar } from './EvalBar';
import {
  ARROW_MOVE,
  BOT_DELAY_MS,
  bandLabel,
  dueFmt,
  formatMoves,
  LAST,
  ModeTabs,
  moveLabel,
  OpeningsHeader,
  pct,
  WRONG,
  type Loaded,
  type Mode,
} from './openingsShared';
import { ReviewBoard } from './ReviewBoard';
import { SideLinePanel } from './SideLinePanel';
import { useSideLine } from './useSideLine';

interface Props {
  course: Loaded;
  onMode: (mode: Mode) => void;
  onProgress: (progress: CourseProgress) => void;
  onBack: () => void;
}

type Phase = 'watch' | 'play' | 'checking' | 'done';

/** How long the position before the mistake shows before the bot plays it. */
const WATCH_MS = 900;

/**
 * Punish It: the bot plays a common mistake from the course and I play the refutation out.
 * The course move always counts; another move counts if Stockfish rates it Excellent or Best.
 */
export function PunishTrainer({ course, onMode, onProgress, onBack }: Props) {
  const { file, punish, progress } = course;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [queue, setQueue] = useState<PunishCard[]>(() => orderPunish(punish, progress));
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('watch');
  /** Next refutation move to be played (mine at even steps, the bot's at odd steps). */
  const [step, setStep] = useState(0);
  const [missed, setMissed] = useState<'none' | 'first' | 'later'>('none');
  const [wrong, setWrong] = useState<{ san: string; from: string; to: string } | null>(null);
  /** A different strong move I found instead of the course line. */
  const [alt, setAlt] = useState<LineMove | null>(null);
  const [revealed, setRevealed] = useState(false);
  /** After the line: explore on with the engine (Space, arrows). */
  const side = useSideLine();
  const { begin: beginSide, end: endSide } = side;

  const card = queue[index];
  const line = card?.refutation ?? [];

  useEffect(() => {
    setPhase('watch');
    setStep(0);
    setMissed('none');
    setWrong(null);
    setAlt(null);
    setRevealed(false);
    endSide();
    if (!card) return;
    const t = setTimeout(() => {
      if (card.mistake.san) playMoveSound(soundFor(card.mistake.san));
      setPhase('play');
    }, WATCH_MS);
    return () => clearTimeout(t);
  }, [card, endSide]);

  /** Grades the card, then opens the finished line for exploring. */
  const finish = useCallback(
    (how: 'none' | 'first' | 'later', played: LineMove[]) => {
      if (!card) return;
      const grade: Grade = how === 'first' ? 'again' : how === 'later' ? 'hard' : 'good';
      onProgress(review(progressRef.current, card.id, grade));
      setPhase('done');
      beginSide(card.mistake.fen, played);
    },
    [card, onProgress, beginSide],
  );

  // The bot's replies along the refutation line, and the end of the line.
  useEffect(() => {
    if (phase !== 'play') return;
    if (step >= line.length) {
      finish(missed, line);
      return;
    }
    if (step % 2 === 0) return;
    const t = setTimeout(() => {
      playMoveSound(soundFor(line[step]!.san));
      setStep((s) => s + 1);
    }, BOT_DELAY_MS);
    return () => clearTimeout(t);
  }, [phase, step, line, missed, finish]);

  // A hint or a miss only reveals the move it was for.
  useEffect(() => setRevealed(false), [step]);

  const fenAt = (s: number) => (s === 0 ? card!.mistake.fen : line[s - 1]!.fenAfter);

  const miss = useCallback(() => {
    setMissed((m) => (m !== 'none' ? m : step === 0 ? 'first' : 'later'));
  }, [step]);

  const onMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (!card || phase !== 'play' || step % 2 !== 0 || step >= line.length) return false;
      const fen = step === 0 ? card.mistake.fen : line[step - 1]!.fenAfter;
      const move = tryMove(fen, from, to, promotion);
      if (!move) return false;
      const expected = line[step]!;
      if (move.san === expected.san) {
        playMoveSound(soundFor(move.san));
        setWrong(null);
        setStep((s) => s + 1);
        return true;
      }
      // Not the course move: ask Stockfish whether it's just as strong.
      setWrong(null);
      setPhase('checking');
      void evaluateMove(withSearchCache(getLiveEngine()), fen, move.san)
        .then((e) => {
          if (gradeAttempt(e) === 'solved') {
            playMoveSound(soundFor(move.san));
            setAlt(move);
            finish(missed, [...line.slice(0, step), move]);
          } else {
            setWrong({ san: move.san, from: move.from, to: move.to });
            miss();
            setPhase('play');
          }
        })
        .catch(() => {
          setWrong({ san: move.san, from: move.from, to: move.to });
          miss();
          setPhase('play');
        });
      return false;
    },
    [card, phase, step, line, missed, finish, miss],
  );

  const restartQueue = (all: boolean) => {
    const next = orderPunish(punish, progressRef.current);
    setQueue(next.length > 0 || !all ? next : [...punish].sort((a, b) => (b.before.reach ?? 0) - (a.before.reach ?? 0)));
    setIndex(0);
  };

  if (!card) {
    const next = nextDue(progress, punish.map((c) => c.id));
    return (
      <main className="train openings-trainer">
        <OpeningsHeader onBack={onBack} backLabel="← Courses">
          <span className="muted small">{file.name}</span>
          <ModeTabs mode="punish" onMode={onMode} />
        </OpeningsHeader>
        <div className="card openings-empty">
          <p>
            <strong>{punish.length === 0 ? 'This course has no mistakes to punish.' : 'All caught up.'}</strong>
          </p>
          {next && <p className="muted small">Next review: {dueFmt.format(next)}.</p>}
          {punish.length > 0 && (
            <button className="small-btn" onClick={() => restartQueue(true)}>
              Go through them anyway
            </button>
          )}
        </div>
      </main>
    );
  }

  const { mistake, before } = card;
  const info = mistake.mistake!;
  const myTurn = phase === 'play' && step % 2 === 0 && step < line.length;
  const expected = myTurn ? line[step] : undefined;

  const fen = side.fen
    ? side.fen
    : phase === 'watch'
      ? before.fen
      : alt
        ? alt.fenAfter
        : fenAt(Math.min(step, line.length));

  const lastMove = side.active
    ? side.lastMove
    : phase === 'watch'
      ? undefined
      : alt
        ? alt
        : step === 0
          ? { from: mistake.uci!.slice(0, 2), to: mistake.uci!.slice(2, 4) }
          : line[step - 1];
  const highlights: Record<string, CSSProperties> = {};
  if (lastMove) {
    highlights[lastMove.from] = LAST;
    highlights[lastMove.to] = LAST;
  }
  if (wrong && !side.active) {
    highlights[wrong.from] = WRONG;
    highlights[wrong.to] = WRONG;
  }
  const arrows: Arrow[] =
    expected && (wrong || revealed)
      ? [{ startSquare: expected.from, endSquare: expected.to, color: ARROW_MOVE }]
      : [];

  const band = bandLabel(file.settings.myRating);
  const moverScore = info.moverScore;
  const isNew = !isLearned(progress, card.id);
  const opening = mistake.opening ?? [...card.path].reverse().find((n) => n.opening)?.opening;
  const score = side.active
    ? side.live?.result?.lines[0]?.score
    : phase === 'watch'
      ? before.eval
      : (mistake.eval ?? info.refutation.score);
  const played = [...card.path, mistake, ...line.slice(0, phase === 'done' ? 0 : step).map((m, i) => ({ ply: mistake.ply + 1 + i, san: m.san }))];

  let prompt: ReactNode;
  if (phase === 'watch') prompt = 'Watch the opponent…';
  else if (phase === 'checking') prompt = 'Checking your move with Stockfish…';
  else if (phase === 'done') prompt = missed === 'first' ? 'Line finished' : 'Punished!';
  else if (myTurn) prompt = step === 0 ? <>Punish {moveLabel(mistake)}</> : 'Keep going';
  else prompt = 'Opponent replies…';

  return (
    <main className="train openings-trainer">
      <OpeningsHeader onBack={onBack} backLabel="← Courses">
        <span className="muted small">{file.name}</span>
        <ModeTabs mode="punish" onMode={onMode} />
      </OpeningsHeader>

      <div className="review-body">
        <section className="board-col">
          <div className="board-row">
            <EvalBar score={score} orientation={file.side} />
            <ReviewBoard
              fen={fen}
              orientation={file.side}
              interactive={myTurn || side.active}
              highlights={highlights}
              arrows={arrows}
              onMove={side.active ? side.onMove : onMove}
            />
          </div>
        </section>

        <aside className="side-panel card">
          <h2 className="train-prompt">{prompt}</h2>
          {opening && <p className="opening-name">{opening}</p>}
          {phase !== 'watch' && (
            <p className="muted small">
              {moveLabel(mistake)} is played in {pct(mistake.freq ?? 0)} of games at {band}, and the players who
              play it score {pct(moverScore)}. It gives away about {info.swing.toFixed(1)} pawns.
              {isNew && <> New mistake.</>}
            </p>
          )}

          {wrong && expected && (
            <p className="train-result wrong" aria-live="polite">
              ✗ <strong>{wrong.san}</strong> lets them off the hook. Play <strong>{expected.san}</strong>.
            </p>
          )}
          {phase === 'done' && (
            <div className={`train-result ${missed === 'first' ? '' : 'solved'}`} aria-live="polite">
              {alt ? (
                <p>
                  ✓ <strong>{alt.san}</strong> is just as strong. The course line goes {line[step]?.san}.
                </p>
              ) : missed === 'first' ? (
                <p>You'll see this one again soon.</p>
              ) : (
                <p>✓ You punished it{missed === 'later' ? ', with one slip along the way' : ''}.</p>
              )}
              <p className="punish-themes">
                {card.themes.map((t) => (
                  <span key={t} className="theme-chip">
                    {t}
                  </span>
                ))}
              </p>
            </div>
          )}

          <div className="train-actions">
            {myTurn && !wrong && !revealed && (
              <button
                className="secondary small-btn"
                onClick={() => {
                  miss();
                  setRevealed(true);
                }}
              >
                Show move
              </button>
            )}
            {phase === 'done' && (
              <button className="small-btn" onClick={() => setIndex((i) => i + 1)}>
                {index + 1 < queue.length ? 'Next mistake →' : 'Finish'}
              </button>
            )}
          </div>

          <p className="course-moves">{formatMoves(played)}</p>
          {phase === 'done' && <SideLinePanel side={side} />}
          <p className="muted small">
            Mistake {index + 1} of {queue.length} this session · {punish.filter((c) => isLearned(progress, c.id)).length} of{' '}
            {punish.length} seen
          </p>
        </aside>
      </div>
    </main>
  );
}
