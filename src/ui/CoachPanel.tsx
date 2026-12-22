import type { CoachedMove, Note } from '../analysis/coach/coach';
import { THEMES } from '../analysis/coach/themes';
import { theirName } from '../analysis/coach/voice';
import { MoveIcon } from './classificationStyle';

/**
 * The coach's notes on one move: what the pattern is, what happened here, and a habit to build.
 * For the opponent's move, pass `chance` (what it meant for you); it replaces the habit.
 */
export function CoachNotes({ notes, chance }: { notes: Note[]; chance?: string | null }) {
  const theirs = chance !== undefined;
  return (
    <ul className="coach-notes">
      {notes.map((n, i) => (
        <li key={n.id + i} className={`coach-note ${n.group}`}>
          <strong>{theirs ? theirName(THEMES[n.id].name) : THEMES[n.id].name}</strong>
          <p>{n.text}</p>
          {theirs && i === 0 && chance && <p className="muted small">{chance}</p>}
          {!theirs && i === 0 && n.id !== 'unclear' && <p className="muted small">{THEMES[n.id].tip}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Your costly moves in this game, each with its main pattern. Click to jump there. */
export function CoachList({ moves, current, onSelect }: { moves: CoachedMove[]; current: number; onSelect: (ply: number) => void }) {
  return (
    <ul className="coach-list">
      {moves.map((m) => (
        <li key={m.ply.ply}>
          <button className="coach-row" aria-current={m.ply.ply === current ? 'true' : undefined} onClick={() => onSelect(m.ply.ply)}>
            <MoveIcon label={m.review.label} />
            <span className="coach-move">
              {m.ply.moveNumber}
              {m.ply.color === 'w' ? '.' : '…'} {m.ply.san}
            </span>
            <span className="muted small">{THEMES[m.notes[0]!.id].name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
