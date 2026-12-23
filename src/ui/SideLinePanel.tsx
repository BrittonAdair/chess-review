import { formatScore } from '../analysis/score';
import { uciToSan } from '../game/notation';
import type { SideLine } from './useSideLine';

/** The side line's moves, the live engine's verdict, and the keys to use. */
export function SideLinePanel({ side }: { side: SideLine }) {
  if (!side.active || !side.fen) return null;
  const top = side.live?.result?.lines[0];
  const bestSan = top?.pv[0] ? uciToSan(side.fen, top.pv[0]) : undefined;
  return (
    <div className="explore-banner side-line" aria-live="polite">
      <p className="explore-line small">
        <button className={`line-move ${side.cursor === 0 ? 'current' : ''}`} onClick={() => side.setCursor(0)}>
          Start
        </button>
        {side.moves.map((m, i) => {
          const label = m.color === 'w' ? `${m.moveNumber}. ${m.san}` : i === 0 ? `${m.moveNumber}... ${m.san}` : m.san;
          return (
            <button
              key={i}
              className={`line-move ${i === side.cursor - 1 ? 'current' : ''}`}
              onClick={() => side.setCursor(i + 1)}
            >
              {label}
            </button>
          );
        })}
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
            <span className="muted"> · depth {side.live?.result?.depth}{side.live?.done ? '' : '…'}</span>
          </>
        ) : side.live?.error ? (
          <span className="error">{side.live.error}</span>
        ) : (
          <span className="muted">Engine thinking…</span>
        )}
      </p>
      <div className="touch-actions touch-only">
        <button className="secondary small-btn" onClick={() => side.setCursor(side.cursor - 1)} disabled={side.cursor === 0} aria-label="Previous move">
          ◀︎
        </button>
        <button className="secondary small-btn" onClick={() => side.setCursor(side.cursor + 1)} disabled={side.cursor >= side.moves.length} aria-label="Next move">
          ▶︎
        </button>
        <button className="secondary small-btn" onClick={side.bestMove}>
          ★ Engine's move
        </button>
        <button className="secondary small-btn" onClick={side.reset}>
          ↩ Reset
        </button>
      </div>
      <p className="muted small explore-hint key-only">
        Space plays the engine's best move · ← → step through · Esc goes back · you can also move pieces
      </p>
    </div>
  );
}
