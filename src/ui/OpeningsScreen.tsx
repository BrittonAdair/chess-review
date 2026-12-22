import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Arrow } from 'react-chessboard';
import config from '../../openings/courses.config.json';
import { tryMove } from '../game/explore';
import { playMoveSound, soundFor } from '../lib/sound';
import { isLearned, nextDue, review, type CourseProgress, type Grade } from '../openings/srs';
import {
  chooseLearnMove,
  courseCards,
  courseLines,
  isCard,
  pickPracticeLine,
  pickRandomLine,
  summarize,
  trainableChildren,
} from '../openings/trainer';
import { orderPunish, punishCards } from '../openings/punish';
import type { CourseFile, CourseNode } from '../openings/types';
import { loadCourseProgress, saveCourseProgress } from '../storage/analysisCache';
import { EvalBar } from './EvalBar';
import {
  ARROW_MOVE,
  BOT_DELAY_MS,
  bandLabel,
  dueFmt,
  formatMoves,
  HINT,
  LAST,
  ModeTabs,
  moveLabel,
  OpeningsHeader as Header,
  pct,
  WRONG,
  type Loaded,
  type Mode,
} from './openingsShared';
import { PunishTrainer } from './PunishTrainer';
import { ReviewBoard } from './ReviewBoard';

async function loadCourse(id: string): Promise<Loaded | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}courses/${id}.json`);
    if (!res.ok) return null;
    const file = (await res.json()) as CourseFile;
    return {
      file,
      cards: courseCards(file.root),
      lines: courseLines(file.root),
      punish: punishCards(file.root),
      progress: await loadCourseProgress(id),
    };
  } catch {
    return null;
  }
}

/** 📖 Openings: course list, then Learn, Practice or Punish It with spaced repetition. */
export function OpeningsScreen({ onBack }: { onBack: () => void }) {
  const [courses, setCourses] = useState<Record<string, Loaded | null> | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: Mode } | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all(config.courses.map(async (c) => [c.id, await loadCourse(c.id)] as const)).then((entries) => {
      if (alive) setCourses(Object.fromEntries(entries));
    });
    return () => {
      alive = false;
    };
  }, []);

  const setProgress = useCallback((id: string, progress: CourseProgress) => {
    setCourses((cs) => (cs && cs[id] ? { ...cs, [id]: { ...cs[id], progress } } : cs));
    void saveCourseProgress(id, progress);
  }, []);

  const current = open && courses?.[open.id];
  if (open && current) {
    const shared = {
      course: current,
      onMode: (mode: Mode) => setOpen({ id: open.id, mode }),
      onProgress: (p: CourseProgress) => setProgress(open.id, p),
      onBack: () => setOpen(null),
    };
    if (open.mode === 'punish') return <PunishTrainer key={open.id} {...shared} />;
    return (
      <CourseTrainer
        key={`${open.id}:${open.mode}`}
        mode={open.mode}
        {...shared}
      />
    );
  }

  return (
    <main className="openings">
      <Header onBack={onBack} backLabel="← Games" />
      {!courses && <p className="muted">Loading courses…</p>}
      {courses && (
        <ul className="course-list">
          {config.courses.map((c) => {
            const loaded = courses[c.id];
            const s = loaded ? summarize(loaded.cards, loaded.progress) : null;
            const punishWaiting = loaded ? orderPunish(loaded.punish, loaded.progress).length : 0;
            return (
              <li key={c.id} className="card course-card">
                <div className="course-title">
                  <strong>{c.name}</strong>
                  <span className="muted small">as {c.side}</span>
                </div>
                {s ? (
                  <>
                    <div className="course-progress">
                      <div className="progress" aria-hidden="true">
                        <div className="progress-fill" style={{ width: `${(100 * s.learned) / Math.max(s.total, 1)}%` }} />
                      </div>
                      <span className="progress-text muted small">
                        {s.learned} of {s.total} learned · {s.due} due
                      </span>
                    </div>
                    <div className="train-actions">
                      <button className="small-btn" onClick={() => setOpen({ id: c.id, mode: 'learn' })}>
                        Learn
                      </button>
                      <button className="secondary small-btn" onClick={() => setOpen({ id: c.id, mode: 'practice' })}>
                        Practice{s.due > 0 ? ` (${s.due} due)` : ''}
                      </button>
                      <button className="secondary small-btn" onClick={() => setOpen({ id: c.id, mode: 'punish' })}>
                        Punish It{punishWaiting > 0 ? ` (${punishWaiting})` : ''}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="muted small">
                    Not built yet. Run <code>npm run course:build -- {c.id}</code>.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

interface TrainerProps {
  course: Loaded;
  mode: 'learn' | 'practice';
  onMode: (mode: Mode) => void;
  onProgress: (progress: CourseProgress) => void;
  onBack: () => void;
}

function CourseTrainer({ course, mode, onMode, onProgress, onBack }: TrainerProps) {
  const { file, cards, lines, progress } = course;
  const root = file.root;
  const [path, setPath] = useState<CourseNode[]>([root]);
  /** Practice: the line being played (the one with the most due cards). */
  const [target, setTarget] = useState<CourseNode[] | null>(() =>
    mode === 'practice' ? (pickPracticeLine(lines, progress) ?? null) : null,
  );
  const [wrong, setWrong] = useState<{ san: string; from: string; to: string } | null>(null);
  /** The current card was missed or its answer shown (graded "again" already). */
  const [failed, setFailed] = useState(false);
  const [hint, setHint] = useState(false);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const node = path[path.length - 1]!;
  const ended = trainableChildren(node).length === 0;
  const caughtUp = mode === 'practice' && !target;
  const expected = isCard(node) ? node.children[0] : undefined;
  const learnedHere = isLearned(progress, node.id);

  // The opponent's move.
  useEffect(() => {
    if (node.toMove !== 'opp' || ended || caughtUp) return;
    const t = setTimeout(() => {
      const next = target ? target[path.length] : chooseLearnMove(node, progressRef.current);
      if (!next) return;
      if (next.san) playMoveSound(soundFor(next.san));
      setPath((p) => [...p, next]);
    }, BOT_DELAY_MS);
    return () => clearTimeout(t);
  }, [node, ended, caughtUp, target, path.length]);

  useEffect(() => {
    setWrong(null);
    setFailed(false);
    setHint(false);
  }, [node]);

  const grade = useCallback(
    (g: Grade) => onProgress(review(progressRef.current, node.id, g)),
    [node.id, onProgress],
  );

  const onMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (!expected || node.toMove !== 'me') return false;
      const move = tryMove(node.fen, from, to, promotion);
      if (!move) return false;
      if (move.san !== expected.san) {
        setWrong({ san: move.san, from: move.from, to: move.to });
        // Practice results feed the schedule; Learn only introduces new cards.
        if (mode === 'practice' && learnedHere && !failed) grade('again');
        setFailed(true);
        return false;
      }
      // A move you haven't learned yet is shown first, then counts as learned once played.
      if (!learnedHere) grade('good');
      else if (mode === 'practice' && !failed) grade(hint ? 'hard' : 'good');
      playMoveSound(soundFor(move.san));
      setPath((p) => [...p, expected]);
      return true;
    },
    [expected, node, mode, failed, hint, learnedHere, grade],
  );

  const showMove = () => {
    if (mode === 'practice' && !failed) grade('again');
    setFailed(true);
  };

  const restart = (nextTarget: CourseNode[] | null) => {
    setTarget(nextTarget);
    setPath([root]);
  };
  const nextLine = () => restart(mode === 'practice' ? (pickPracticeLine(lines, progressRef.current) ?? null) : null);

  // What to show on the board.
  const showArrow = expected && (failed || !learnedHere);
  const arrows: Arrow[] =
    showArrow && expected.uci
      ? [{ startSquare: expected.uci.slice(0, 2), endSquare: expected.uci.slice(2, 4), color: ARROW_MOVE }]
      : [];
  const highlights: Record<string, CSSProperties> = {};
  if (node.uci) {
    highlights[node.uci.slice(0, 2)] = LAST;
    highlights[node.uci.slice(2, 4)] = LAST;
  }
  if (wrong) {
    highlights[wrong.from] = WRONG;
    highlights[wrong.to] = WRONG;
  }
  if (hint && !failed && mode === 'practice' && expected?.uci) highlights[expected.uci.slice(0, 2)] = HINT;

  const summary = summarize(cards, progress);
  const opening = [...path].reverse().find((n) => n.opening)?.opening;
  const score = [...path].reverse().find((n) => n.eval)?.eval;
  const lastOpp = node.mover === 'opp' ? node : undefined;
  const band = bandLabel(file.settings.myRating);
  const allLearned = summary.learned === summary.total;

  let prompt: ReactNode;
  if (caughtUp) prompt = 'All caught up';
  else if (ended) prompt = 'End of line';
  else if (node.toMove === 'opp') prompt = 'Opponent is thinking…';
  else if (!learnedHere) prompt = <>New move: play {expected?.san}</>;
  else prompt = 'Your move';

  return (
    <main className="train openings-trainer">
      <Header onBack={onBack} backLabel="← Courses">
        <span className="muted small">{file.name}</span>
        <ModeTabs mode={mode} onMode={onMode} />
      </Header>

      <div className="review-body">
        <section className="board-col">
          <div className="board-row">
            <EvalBar score={score} orientation={file.side} />
            <ReviewBoard
              fen={node.fen}
              orientation={file.side}
              interactive={node.toMove === 'me' && !ended}
              highlights={highlights}
              arrows={arrows}
              onMove={onMove}
            />
          </div>
        </section>

        <aside className="side-panel card">
          <h2 className="train-prompt">{prompt}</h2>
          {opening && <p className="opening-name">{opening}</p>}
          {lastOpp?.san && lastOpp.freq !== undefined && (
            <p className="muted small">
              {moveLabel(lastOpp)} is played in {pct(lastOpp.freq)} of games at {band}.
            </p>
          )}

          {wrong && expected && (
            <p className="train-result wrong" aria-live="polite">
              ✗ <strong>{wrong.san}</strong> isn't the course move. Play <strong>{expected.san}</strong>.
            </p>
          )}
          {!wrong && failed && expected && <p className="train-result">The course plays <strong>{expected.san}</strong>.</p>}

          {caughtUp && (
            <div className="train-result solved">
              <p>Nothing is due right now.</p>
              <p className="muted small">{nextDueText(progress, cards)}</p>
            </div>
          )}
          {ended && !caughtUp && (
            <div className="train-result solved">
              <p>Line complete.</p>
              {mode === 'learn' && allLearned && (
                <p className="muted small">You've seen every card in this course. Practice keeps them fresh.</p>
              )}
            </div>
          )}

          <div className="train-actions">
            {node.toMove === 'me' && !ended && !failed && learnedHere && mode === 'practice' && (
              <>
                <button className="secondary small-btn" onClick={() => setHint(true)} disabled={hint}>
                  💡 Hint
                </button>
                <button className="secondary small-btn" onClick={showMove}>
                  Show move
                </button>
              </>
            )}
            {node.toMove === 'me' && !ended && mode === 'learn' && learnedHere && !failed && (
              <button className="secondary small-btn" onClick={showMove}>
                Show move
              </button>
            )}
            {(ended || caughtUp) && (
              <>
                {!caughtUp && (
                  <button className="small-btn" onClick={nextLine}>
                    Next line →
                  </button>
                )}
                {mode === 'practice' && (caughtUp || !pickPracticeLine(lines, progress)) && (
                  <button className={`small-btn ${caughtUp ? '' : 'secondary'}`} onClick={() => restart(pickRandomLine(lines))}>
                    Practice a line anyway
                  </button>
                )}
              </>
            )}
            {!ended && !caughtUp && path.length > 1 && (
              <button className="secondary small-btn" onClick={() => restart(target)}>
                ↺ Restart line
              </button>
            )}
          </div>

          <p className="course-moves">{formatMoves(path)}</p>

          <div className="course-progress">
            <div className="progress" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${(100 * summary.learned) / Math.max(summary.total, 1)}%` }} />
            </div>
            <span className="progress-text muted small">
              {summary.learned} of {summary.total} learned · {summary.due} due
            </span>
          </div>
        </aside>
      </div>
    </main>
  );
}

function nextDueText(progress: CourseProgress, cards: CourseNode[]): string {
  const next = nextDue(progress, cards.map((c) => c.id));
  if (!next) return 'Learn some moves first, then they show up here when due.';
  return `Next review: ${dueFmt.format(next)}.`;
}
