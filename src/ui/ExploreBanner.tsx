import { formatScore } from '../analysis/score';
import { uciToSan } from '../game/notation';
import type { ExploreState } from '../game/explore';
import type { LiveEval } from './useLiveEval';

interface Props {
  explore: ExploreState;
  /** Label of the game position the line branches from, e.g. "after 12. Nf3". */
  from: string;
  fen: string;
  live: LiveEval | null;
  onCursor: (cursor: number) => void;
  onExit: () => void;
}

/** Side-panel view while exploring: the side line, the live engine eval, and how to get back. */
export function ExploreBanner({ explore, from, fen, live, onCursor, onExit }: Props) {
  const top = live?.result?.lines[0];
  const bestSan = top?.pv[0] ? uciToSan(fen, top.pv[0]) : undefined;

  return (
    <div className="explore-banner" aria-live="polite">
      <div className="explore-head">
        <strong>Exploring</strong>
        <span className="muted small">{from}</span>
        <button className="secondary small-btn" onClick={onExit} title="Back to the game (Esc)">
          ↩ Back to game
        </button>
      </div>

      <p className="explore-line small">
        {explore.moves.length === 0 ? (
          <span className="muted">Move a piece to start a side line.</span>
        ) : (
          explore.moves.map((m, i) => {
            const label = m.color === 'w' ? `${m.moveNumber}. ${m.san}` : i === 0 ? `${m.moveNumber}... ${m.san}` : m.san;
            return (
              <button
                key={i}
                className={`line-move ${i === explore.cursor - 1 ? 'current' : ''}`}
                onClick={() => onCursor(i + 1)}
              >
                {label}
              </button>
            );
          })
        )}
      </p>

      <p className="explore-engine small">
        {top ? (
          <>
            <span className="eval-chip">{formatScore(top.score)}</span>{' '}
            {bestSan && (
              <>
                Engine's best: <strong>{bestSan}</strong>
              </>
            )}
            <span className="muted"> · depth {live?.result?.depth}{live?.done ? '' : '…'}</span>
          </>
        ) : live?.error ? (
          <span className="error">{live.error}</span>
        ) : (
          <span className="muted">Engine thinking…</span>
        )}
      </p>
      <p className="muted small explore-hint key-only">Space plays the engine's best move · Esc returns to the game</p>
    </div>
  );
}
