import type { CSSProperties, ReactNode } from 'react';
import type { PunishCard } from '../openings/punish';
import type { CourseProgress } from '../openings/srs';
import type { CourseFile, CourseNode } from '../openings/types';

export type Mode = 'learn' | 'practice' | 'punish';

export interface Loaded {
  file: CourseFile;
  cards: CourseNode[];
  lines: CourseNode[][];
  punish: PunishCard[];
  progress: CourseProgress;
}

export const LAST: CSSProperties = { backgroundColor: 'rgba(255, 213, 0, 0.38)' };
export const WRONG: CSSProperties = { backgroundColor: 'rgba(220, 60, 50, 0.5)' };
export const HINT: CSSProperties = { backgroundColor: 'rgba(90, 160, 230, 0.55)' };
export const ARROW_MOVE = 'rgba(70, 160, 50, 0.9)';
export const BOT_DELAY_MS = 550;

export const dueFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

const MODE_LABEL: Record<Mode, string> = { learn: 'Learn', practice: 'Practice', punish: 'Punish It' };

export function OpeningsHeader({
  onBack,
  backLabel,
  children,
}: {
  onBack: () => void;
  backLabel: string;
  children?: ReactNode;
}) {
  return (
    <header className="review-header">
      <button className="secondary" onClick={onBack}>
        {backLabel}
      </button>
      <div className="review-title">
        <strong>📖 Openings</strong>
        {children}
      </div>
    </header>
  );
}

export function ModeTabs({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  return (
    <span className="mode-switch" role="tablist">
      {(['learn', 'practice', 'punish'] as const).map((m) => (
        <button
          key={m}
          role="tab"
          aria-selected={m === mode}
          className={`small-btn ${m === mode ? '' : 'secondary'}`}
          onClick={() => m !== mode && onMode(m)}
        >
          {MODE_LABEL[m]}
        </button>
      ))}
    </span>
  );
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** "1000 to 1399" for rating groups [1000, 1200]. */
export function bandLabel(groups: number[]): string {
  if (groups.length === 0) return 'your level';
  return `${Math.min(...groups)} to ${Math.max(...groups) + 199}`;
}

/** "2.c4" or "2...g6" */
export function moveLabel(m: { ply: number; san?: string }): string {
  const no = Math.ceil(m.ply / 2);
  return m.ply % 2 === 1 ? `${no}.${m.san}` : `${no}...${m.san}`;
}

/** "1.d4 Nf6 2.c4 g6" */
export function formatMoves(moves: { ply: number; san?: string }[]): string {
  const parts: string[] = [];
  for (const m of moves) {
    if (!m.san) continue;
    if (m.ply % 2 === 1) parts.push(`${Math.ceil(m.ply / 2)}.${m.san}`);
    else parts.push(parts.length === 0 ? `${m.ply / 2}...${m.san}` : m.san);
  }
  return parts.join(' ');
}
