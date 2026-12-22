import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chessboard, type Arrow, type SquareRenderer } from 'react-chessboard';
import type { Classification } from '../analysis/classify';
import { isPromotion, legalTargets, sideToMoveColor } from '../game/explore';
import type { Color } from '../game/types';
import { BoardErrorBoundary } from './BoardErrorBoundary';
import { MoveIcon } from './classificationStyle';

type Mark = 'red' | 'circle';

const MARK_RED: CSSProperties = { backgroundColor: 'rgba(220, 60, 50, 0.62)' };
const SELECTED: CSSProperties = { backgroundColor: 'rgba(90, 160, 60, 0.5)' };

interface Props {
  fen: string;
  orientation: Color;
  /** When false (e.g. during playback), pieces can't be moved. */
  interactive: boolean;
  /** Per-square background styles (last-move highlights). */
  highlights: Record<string, CSSProperties>;
  badge?: { square: string; label: Classification };
  arrows: Arrow[];
  /** Plays from→to (with a promotion piece if needed). Returns false if illegal. */
  onMove: (from: string, to: string, promotion?: string) => boolean;
  className?: string;
}

/**
 * The review board: drag or click pieces (click a piece, then a highlighted square), right-click a
 * square for a red mark, Shift+right-click for a circle, right-drag for arrows. Marks and the
 * selection clear whenever the position changes.
 */
export function ReviewBoard({
  fen,
  orientation,
  interactive,
  highlights,
  badge,
  arrows,
  onMove,
  className = '',
}: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  /** Where the right button went down; a mark toggles only if it comes back up on the same square. */
  const rightDown = useRef<{ square: string; shift: boolean } | null>(null);
  const stm = sideToMoveColor(fen);

  useEffect(() => {
    setSelected(null);
    setMarks({});
    setPromotion(null);
  }, [fen]);

  const targets = useMemo(() => (selected ? legalTargets(fen, selected) : []), [fen, selected]);

  const attempt = useCallback(
    (from: string, to: string): boolean => {
      setSelected(null);
      if (isPromotion(fen, from, to)) {
        setPromotion({ from, to });
        return false;
      }
      return onMove(from, to);
    },
    [fen, onMove],
  );

  const squareRenderer = useCallback<SquareRenderer>(
    ({ square, children }) => {
      const mark = marks[square];
      const target = targets.find((t) => t.to === square);
      const style = mark === 'red' ? MARK_RED : square === selected ? SELECTED : highlights[square];
      return (
        <div className="board-square" style={style}>
          {children}
          {target && <span className={target.capture ? 'target-ring' : 'target-dot'} />}
          {mark === 'circle' && <span className="mark-circle" />}
          {badge?.square === square && <MoveIcon label={badge.label} size="md" className="square-badge" />}
        </div>
      );
    },
    [marks, targets, selected, highlights, badge],
  );

  const pieceColor = (pieceType: string) => pieceType[0] as 'w' | 'b';

  return (
    <div className={`board-wrap ${className}`}>
      <BoardErrorBoundary resetKey={fen}>
        <Chessboard
          options={{
            id: 'review-board',
            position: fen,
            boardOrientation: orientation,
            allowDragging: interactive,
            allowDrawingArrows: true,
            arrows,
            squareRenderer,
            animationDurationInMs: 150,
            canDragPiece: ({ piece }) => interactive && pieceColor(piece.pieceType) === stm,
            onPieceDrag: ({ square }) => setSelected(square),
            onPieceDrop: ({ sourceSquare, targetSquare }) => {
              if (!targetSquare || targetSquare === sourceSquare) return false;
              return attempt(sourceSquare, targetSquare);
            },
            onSquareClick: ({ piece, square }) => {
              setMarks({});
              if (!interactive) return;
              if (selected && targets.some((t) => t.to === square)) {
                attempt(selected, square);
              } else if (piece && pieceColor(piece.pieceType) === stm && square !== selected) {
                setSelected(square);
              } else {
                setSelected(null);
              }
            },
            // Right-click marks are handled here rather than via onSquareRightClick: on macOS the
            // contextmenu event fires on mouse-down, before we can know whether an arrow is being drawn.
            onSquareMouseDown: ({ square }, e) => {
              if (e.button === 2) rightDown.current = { square, shift: e.shiftKey };
            },
            onSquareMouseUp: ({ square }, e) => {
              if (e.button !== 2) return;
              const down = rightDown.current;
              rightDown.current = null;
              if (!down || down.square !== square) return; // released elsewhere: that was an arrow
              const kind: Mark = down.shift || e.shiftKey ? 'circle' : 'red';
              setMarks((m) => {
                const next = { ...m };
                if (next[square] === kind) delete next[square];
                else next[square] = kind;
                return next;
              });
            },
          }}
        />
      </BoardErrorBoundary>
      {promotion && (
        <div className="promotion-picker" role="dialog" aria-label="Choose a promotion piece">
          {(['q', 'r', 'b', 'n'] as const).map((p) => (
            <button
              key={p}
              onClick={() => {
                onMove(promotion.from, promotion.to, p);
                setPromotion(null);
              }}
              aria-label={{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}
            >
              {PROMO_GLYPH[stm][p]}
            </button>
          ))}
          <button className="secondary" onClick={() => setPromotion(null)} aria-label="Cancel promotion">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

const PROMO_GLYPH = {
  w: { q: '♕', r: '♖', b: '♗', n: '♘' },
  b: { q: '♛', r: '♜', b: '♝', n: '♞' },
} as const;
