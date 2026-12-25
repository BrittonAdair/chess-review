import type { Classification } from '../analysis/classify';
import { CLASSIFICATIONS, type GameReview } from '../analysis/review';
import { gameRating } from '../analysis/gameRating';
import type { TimeStats } from '../analysis/timeStats';
import { formatSpent } from '../game/clock';
import type { GameMeta } from '../game/types';
import { CLASSIFICATION_INFO, MoveIcon } from './classificationStyle';

interface Props {
  meta: GameMeta;
  review: GameReview;
  /** Clock summary, when the PGN has clock data. */
  time?: TimeStats | null;
}

const fmtAcc = (a: number | undefined) => (a === undefined ? '–' : a.toFixed(1));

/** Accuracy for both sides and counts of each classification. */
export function GameSummary({ meta, review, time }: Props) {
  const mine = meta.myColor === 'white' ? 'w' : 'b';
  const cols = [
    { side: 'w' as const, name: meta.white.name, player: meta.white },
    { side: 'b' as const, name: meta.black.name, player: meta.black },
  ];
  const rows = CLASSIFICATIONS.filter((c: Classification) => review.counts.w[c] + review.counts.b[c] > 0 || isCore(c));

  const elo = cols.map(({ side, player }) =>
    review.complete ? gameRating(review.accuracy[side], player, review.moves.filter((_, i) => (i % 2 === 0) === (side === 'w')).length, meta.source) : undefined,
  );

  return (
    <details className="summary" open>
      <summary>
        <span className="summary-title">Game review</span>
        {review.openingName && <span className="muted small summary-opening">{review.openingName}</span>}
      </summary>

      <div className="acc-row">
        {cols.map(({ side, name }, i) => (
          <div key={side} className={`acc ${side === mine ? 'mine' : ''}`}>
            <span className="acc-name">
              <span className={`color-dot ${side === 'w' ? 'white' : 'black'}`} />
              {side === mine ? 'You' : name}
            </span>
            <span className="acc-value">{fmtAcc(review.accuracy[side])}</span>
            <span className="muted small">accuracy</span>
            {elo[i] !== undefined && (
              <span className="small" title="A rough guess from this one game">
                Est. Elo <strong>{elo[i]}</strong>
              </span>
            )}
          </div>
        ))}
      </div>

      <table className="counts">
        <tbody>
          {rows.map((c) => (
            <tr key={c}>
              <td className="num">{review.counts.w[c]}</td>
              <td className="counts-label">
                <MoveIcon label={c} />
                <span>{CLASSIFICATION_INFO[c].name}</span>
              </td>
              <td className="num">{review.counts.b[c]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {time && (
        <p className="time-line small">
          ⏱ You averaged {formatSpent(time.averageSpent[meta.myColor])} per move
          {time.yourMistakes > 0 &&
            ` · your errors: ${time.inTimeTrouble} of ${time.yourMistakes} in time trouble, ${time.rushed} played in under 3s`}
        </p>
      )}
      {!review.complete && <p className="muted small">Counts update as the analysis finishes.</p>}
    </details>
  );
}

/** Rows always shown even at zero, so the table keeps a familiar shape. */
function isCore(c: Classification) {
  return c === 'best' || c === 'excellent' || c === 'okay' || c === 'inaccuracy' || c === 'mistake' || c === 'miss' || c === 'blunder';
}
