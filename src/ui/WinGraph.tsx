import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { whiteExpectedPoints, type PositionEval } from '../analysis/score';
import type { MoveReview } from '../analysis/review';
import type { Ply } from '../game/types';
import { CLASSIFICATION_INFO } from './classificationStyle';

interface Props {
  evals: (PositionEval | undefined)[];
  plies: Ply[];
  current: number;
  onSelect: (index: number) => void;
  /** Ply numbers to mark as turning points. */
  turningPoints?: number[];
  /** Indexed by ply - 1; colors the turning-point markers. */
  reviews?: (MoveReview | undefined)[];
}

// Drawing space; the SVG stretches to its box and strokes stay 2px via non-scaling-stroke.
const W = 1000;
const H = 100;

/** White's win probability (expected points) over the whole game. */
export function WinGraph({ evals, plies, current, onSelect, turningPoints = [], reviews }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = plies.length;

  const points = useMemo(() => {
    const pts: { i: number; x: number; y: number; ep: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const e = evals[i];
      if (!e?.lines[0]) break; // analysis fills in from the start; draw the analyzed prefix
      const ep = whiteExpectedPoints(e.lines[0].score);
      pts.push({ i, x: (i / n) * W, y: (1 - ep) * H, ep });
    }
    return pts;
  }, [evals, n]);

  if (n === 0) return null;

  const line = points.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  const area = last ? `${line} L${last.x.toFixed(1)},${H} L0,${H} Z` : '';

  function indexAt(e: PointerEvent) {
    const r = boxRef.current!.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    return Math.round(frac * n);
  }

  const shown = hover;
  const shownEval = shown !== null ? evals[shown]?.lines[0] : undefined;
  const shownPly = shown !== null && shown > 0 ? plies[shown - 1] : undefined;
  const tooltipLeft = shown !== null ? (shown / n) * 100 : 0;

  return (
    <div
      className="win-graph"
      ref={boxRef}
      onPointerMove={(e) => {
        const i = indexAt(e);
        setHover(e.pointerType === 'mouse' ? i : null);
        if (e.buttons & 1) onSelect(i);
      }}
      onPointerDown={(e) => onSelect(indexAt(e))}
      onPointerLeave={() => setHover(null)}
      role="img"
      aria-label="White's winning chances over the game. Click to jump to a move."
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <rect className="wg-black" x="0" y="0" width={W} height={H} />
        {area && <path className="wg-white" d={area} />}
        <line className="wg-mid" x1="0" x2={W} y1={H / 2} y2={H / 2} vectorEffect="non-scaling-stroke" />
        {line && <path className="wg-line" d={line} vectorEffect="non-scaling-stroke" />}
        <line
          className="wg-current"
          x1={(current / n) * W}
          x2={(current / n) * W}
          y1="0"
          y2={H}
          vectorEffect="non-scaling-stroke"
        />
        {shown !== null && (
          <line
            className="wg-hover"
            x1={(shown / n) * W}
            x2={(shown / n) * W}
            y1="0"
            y2={H}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {turningPoints.map((ply) => {
        const p = points[ply];
        if (!p) return null;
        const label = reviews?.[ply - 1]?.label;
        return (
          <span
            key={ply}
            className={`wg-marker ${label ? `cls-${label}` : ''}`}
            style={{ left: `${(ply / n) * 100}%`, top: `${(1 - p.ep) * 100}%` }}
            title={`Turning point: ${plies[ply - 1]?.san ?? ''}${label ? ` (${CLASSIFICATION_INFO[label].name})` : ''}`}
          />
        );
      })}
      {shown !== null && (
        <div
          className="wg-tooltip"
          style={{ left: `${tooltipLeft}%`, transform: `translateX(${tooltipLeft > 70 ? '-100%' : tooltipLeft < 30 ? '0' : '-50%'})` }}
        >
          <strong>{shownPly ? `${shownPly.moveNumber}${shownPly.color === 'w' ? '.' : '…'} ${shownPly.san}` : 'Start'}</strong>
          <span>
            {shownEval ? `White ${Math.round(whiteExpectedPoints(shownEval.score) * 100)}%` : 'not analyzed yet'}
            {shown > 0 && reviews?.[shown - 1] && ` · ${CLASSIFICATION_INFO[reviews[shown - 1]!.label].name}`}
            {turningPoints.includes(shown) && ' · turning point'}
          </span>
        </div>
      )}
    </div>
  );
}
