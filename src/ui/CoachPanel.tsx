import type { CoachedMove, Note } from '../analysis/coach/coach';
import { THEMES } from '../analysis/coach/themes';
import { MoveIcon } from './classificationStyle';

/** The coach's notes on one move: what the pattern is, what happened here, and a habit to build. */
export function CoachNotes({ notes, tips = true }: { notes: Note[]; tips?: boolean }) {
  return (
    <ul className="coach-notes">
      {notes.map((n, i) => (
        <li key={n.id + i} className={`coach-note ${n.group}`}>
          <strong>{THEMES[n.id].name}</strong>
          <p>{n.text}</p>
          {tips && i === 0 && n.id !== 'unclear' && <p className="muted small">{THEMES[n.id].tip}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Your costly moves in this game, each with its main pattern. Click to jump there. */
export function CoachList({ moves, current, onSelect }: { moves: CoachedMove[]; current: number; onSelect: (ply: number) => void }) {
  if (!moves.length) return <p className="muted small">No costly moves from you in this game.</p>;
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
