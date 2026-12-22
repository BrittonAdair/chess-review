import { formatScore, whiteExpectedPoints, type Score } from '../analysis/score';
import type { Color } from '../game/types';

interface Props {
  score?: Score;
  orientation: Color;
}

/** Vertical bar beside the board; White's share grows from White's side of the board. */
export function EvalBar({ score, orientation }: Props) {
  const white = score ? whiteExpectedPoints(score) : 0.5;
  const whitePct = Math.round(white * 1000) / 10;
  const label = score ? formatScore(score) : '';
  const whiteAhead = white >= 0.5;
  // Label sits at the leading side's end of the bar.
  const labelAtBottom = whiteAhead === (orientation === 'white');

  return (
    <div
      className={`eval-bar ${orientation === 'black' ? 'flipped' : ''}`}
      role="img"
      aria-label={score ? `Evaluation ${label}` : 'Evaluation pending'}
    >
      <div className="eval-bar-white" style={{ height: `${whitePct}%` }} />
      {label && (
        <span className={`eval-bar-label ${labelAtBottom ? 'bottom' : 'top'} ${whiteAhead ? 'on-white' : 'on-black'}`}>
          {label}
        </span>
      )}
    </div>
  );
}
