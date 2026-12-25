import type { useAnalysis } from './useAnalysis';
import type { useDeepAnalysis } from './useDeepAnalysis';

interface Props {
  analysis: ReturnType<typeof useAnalysis>;
  deep?: ReturnType<typeof useDeepAnalysis>;
  /** Off while the live engine is busy with a side line. */
  canRedo: boolean;
}

/** Progress for pass 1 (every position) and pass 2 (deep check of key moves), with cancel / resume. */
export function AnalysisStatusBar({ analysis, deep, canRedo }: Props) {
  const { status, done, total, depth, fromCache, error, start, redo, cancel } = analysis;

  if (status === 'checking-cache') return <div className="analysis-status muted small">Checking saved analysis…</div>;

  if (status === 'error') {
    return (
      <div className="analysis-status">
        <span className="error small">{error}</span>
        <button className="secondary small-btn" onClick={() => void start()}>
          Retry
        </button>
      </div>
    );
  }

  if (status === 'paused') {
    return <div className="analysis-status muted small">Analysis paused while exploring ({done}/{total})</div>;
  }

  if (status !== 'done') {
    return (
      <Progress
        done={done}
        total={total}
        text={status === 'running' ? `Analyzing ${done}/${total}` : `Stopped at ${done}/${total}`}
        running={status === 'running'}
        onCancel={cancel}
        onResume={() => void start()}
      />
    );
  }

  const pass1 = `Analyzed at depth ${depth}${fromCache ? ' · saved' : ''}`;
  const again = canRedo && (
    <button className="secondary small-btn" onClick={() => void redo()}>
      Re-analyze
    </button>
  );
  if (!deep || deep.total === 0)
    return (
      <div className="analysis-status muted small">
        <span className="status-text">{pass1}</span>
        {again}
      </div>
    );

  if (deep.status === 'done') {
    return (
      <div className="analysis-status muted small">
        <span className="status-text">{pass1} · costly moves double-checked</span>
        {again}
      </div>
    );
  }
  if (deep.status === 'paused') {
    return (
      <div className="analysis-status muted small">
        {pass1} · double-check paused while exploring ({deep.done}/{deep.total})
      </div>
    );
  }
  if (deep.status === 'error') {
    return (
      <div className="analysis-status">
        <span className="error small">Double-check failed: {deep.error}</span>
        <button className="secondary small-btn" onClick={() => void deep.start()}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <Progress
      done={deep.done}
      total={deep.total}
      text={deep.status === 'cancelled' ? `Double-check stopped ${deep.done}/${deep.total}` : `Double-checking costly moves ${deep.done}/${deep.total}`}
      running={deep.status !== 'cancelled'}
      onCancel={deep.cancel}
      onResume={() => void deep.start()}
    />
  );
}

interface ProgressProps {
  done: number;
  total: number;
  text: string;
  running: boolean;
  onCancel: () => void;
  onResume: () => void;
}

function Progress({ done, total, text, running, onCancel, onResume }: ProgressProps) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="analysis-status">
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="small muted progress-text">{text}</span>
      {running ? (
        <button className="secondary small-btn" onClick={onCancel}>
          Cancel
        </button>
      ) : (
        <button className="secondary small-btn" onClick={onResume}>
          Resume
        </button>
      )}
    </div>
  );
}
