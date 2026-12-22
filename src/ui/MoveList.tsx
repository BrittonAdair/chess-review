import { useEffect, useRef } from 'react';
import type { MoveReview } from '../analysis/review';
import { formatSpent, inTimeTrouble, type TimeControl } from '../game/clock';
import type { Ply } from '../game/types';
import { MoveIcon } from './classificationStyle';

interface Props {
  plies: Ply[];
  /** Current position index (0 = start, n = after ply n). */
  current: number;
  onSelect: (index: number) => void;
  /** Indexed by ply - 1. */
  reviews?: (MoveReview | undefined)[];
  /** When set (and the PGN has clocks), each move shows the time spent on it. */
  timeControl?: TimeControl;
}

interface Row {
  moveNumber: number;
  white?: Ply;
  black?: Ply;
}

function toRows(plies: Ply[]): Row[] {
  const rows: Row[] = [];
  for (const p of plies) {
    const last = rows[rows.length - 1];
    if (p.color === 'w' || !last || last.moveNumber !== p.moveNumber || last.black) {
      rows.push({ moveNumber: p.moveNumber });
    }
    const row = rows[rows.length - 1]!;
    if (p.color === 'w') row.white = p;
    else row.black = p;
  }
  return rows;
}

export function MoveList({ plies, current, onSelect, reviews, timeControl }: Props) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    // Scroll the list itself, never the page: on a phone scrollIntoView would drag you off the board.
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !el) return;
    const l = list.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop -= l.top - r.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }, [current]);

  if (plies.length === 0) return <p className="muted move-empty">No moves (position only).</p>;

  const cell = (p: Ply | undefined) =>
    p ? (
      <button
        className="move"
        aria-current={p.ply === current ? 'true' : undefined}
        onClick={() => onSelect(p.ply)}
      >
        <span>{p.san}</span>
        {reviews?.[p.ply - 1] && <MoveIcon label={reviews[p.ply - 1]!.label} />}
        {timeControl && p.timeSpent !== undefined && (
          <span
            className={`move-time ${p.clock !== undefined && inTimeTrouble(p.clock, timeControl) ? 'trouble' : ''} ${
              p.timeSpent >= Math.max(15, timeControl.base * 0.08) ? 'long' : ''
            }`}
            title={p.clock !== undefined ? `${formatSpent(p.timeSpent)} spent` : undefined}
          >
            {formatSpent(p.timeSpent)}
          </span>
        )}
      </button>
    ) : (
      <span className="move placeholder">{'…'}</span>
    );

  return (
    <ol className="move-list" ref={listRef}>
      {toRows(plies).map((r) => (
        <li key={`${r.moveNumber}-${r.white?.ply ?? r.black?.ply}`}>
          <span className="move-no">{r.moveNumber}.</span>
          {cell(r.white)}
          {cell(r.black)}
        </li>
      ))}
    </ol>
  );
}
