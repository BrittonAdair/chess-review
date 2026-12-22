import { Component, type ReactNode } from 'react';

interface Props {
  /** Changing this (e.g. the position) clears a previous error and renders the board again. */
  resetKey: string;
  children: ReactNode;
}

/**
 * react-chessboard throws from its move animation when it can't measure a square (for example
 * while the window has no size). Without this, that one error would blank the whole app; with it,
 * the board simply redraws on the next position.
 */
export class BoardErrorBoundary extends Component<Props, { failedFor: string | null }> {
  state = { failedFor: null as string | null };

  static getDerivedStateFromError(): Partial<{ failedFor: string | null }> {
    return { failedFor: '__pending__' };
  }

  componentDidCatch() {
    this.setState({ failedFor: this.props.resetKey });
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failedFor !== null && prev.resetKey !== this.props.resetKey) this.setState({ failedFor: null });
  }

  render() {
    if (this.state.failedFor !== null) return <div className="board-fallback" aria-hidden="true" />;
    return this.props.children;
  }
}
