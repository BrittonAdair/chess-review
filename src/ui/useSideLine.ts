import { useCallback, useState } from 'react';
import type { LineMove } from '../analysis/line';
import { tryMove, tryUci } from '../game/explore';
import { playMoveSound, soundFor } from '../lib/sound';
import { useBoardNavigation } from './useBoardNavigation';
import { useLiveEval, type LiveEval } from './useLiveEval';

interface State {
  startFen: string;
  moves: LineMove[];
  /** How many moves are shown (0 = the start position). */
  cursor: number;
  /** Where Esc goes back to. */
  home: { moves: LineMove[]; cursor: number };
}

export interface SideLine {
  active: boolean;
  fen: string | null;
  moves: LineMove[];
  cursor: number;
  live: LiveEval | null;
  lastMove?: LineMove;
  /** Starts exploring from `startFen` with `moves` already played (shown up to `cursor`). */
  begin: (startFen: string, moves: LineMove[], cursor?: number) => void;
  end: () => void;
  setCursor: (cursor: number) => void;
  onMove: (from: string, to: string, promotion?: string) => boolean;
  /** Space, or the button on phones. */
  bestMove: () => void;
  /** Esc, or the button on phones: back to where the line started. */
  reset: () => void;
}

/**
 * After a puzzle or punish line: a free analysis board with the live engine. Space plays the
 * engine's best move, arrows step through the line, Esc goes back to where it started.
 */
export function useSideLine(): SideLine {
  const [state, setState] = useState<State | null>(null);
  const fen = state ? (state.cursor === 0 ? state.startFen : state.moves[state.cursor - 1]!.fenAfter) : null;
  const live = useLiveEval(fen);

  const begin = useCallback((startFen: string, moves: LineMove[], cursor = moves.length) => {
    setState({ startFen, moves, cursor, home: { moves, cursor } });
  }, []);
  const end = useCallback(() => setState(null), []);
  const setCursor = useCallback(
    (cursor: number) => setState((s) => (s ? { ...s, cursor: Math.max(0, Math.min(cursor, s.moves.length)) } : s)),
    [],
  );

  const play = useCallback((move: LineMove) => {
    playMoveSound(soundFor(move.san));
    setState((s) => {
      if (!s) return s;
      // Same as the next move in the line: just step forward.
      if (s.moves[s.cursor]?.uci === move.uci) return { ...s, cursor: s.cursor + 1 };
      return { ...s, moves: [...s.moves.slice(0, s.cursor), move], cursor: s.cursor + 1 };
    });
  }, []);

  const onMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      const move = fen ? tryMove(fen, from, to, promotion) : null;
      if (!move) return false;
      play(move);
      return true;
    },
    [fen, play],
  );

  const bestMove = () => {
    if (!fen || !state) return;
    const next = state.moves[state.cursor];
    const uci = live?.result?.bestMove ?? live?.result?.lines[0]?.pv[0];
    // Engine still thinking: keep following the line already there.
    const move = uci ? tryUci(fen, uci) : next;
    if (move) play(move);
  };

  const reset = () => setState((s) => (s ? { ...s, moves: s.home.moves, cursor: s.home.cursor } : s));

  const step = (by: number) => () => state && setCursor(state.cursor + by);
  useBoardNavigation(
    state
      ? {
          prev: step(-1),
          next: step(1),
          first: () => setCursor(0),
          last: () => setCursor(state.moves.length),
          bestMove,
          escape: reset,
        }
      : { prev: () => {}, next: () => {}, first: () => {}, last: () => {} },
  );

  return {
    active: state !== null,
    fen,
    moves: state?.moves ?? [],
    cursor: state?.cursor ?? 0,
    live,
    lastMove: state && state.cursor > 0 ? state.moves[state.cursor - 1] : undefined,
    begin,
    end,
    setCursor,
    onMove,
    bestMove,
    reset,
  };
}
