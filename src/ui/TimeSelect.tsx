import { useMemo } from 'react';
import { timeOptions, type TimeFilter } from '../game/timeFilter';
import type { GameMeta } from '../game/types';

interface Props {
  /** The games to offer time controls for. */
  games: GameMeta[];
  value: TimeFilter;
  onChange: (value: TimeFilter) => void;
}

/** Picks a speed (all blitz) or a single time control (5 min) out of the ones you play. */
export function TimeSelect({ games, value, onChange }: Props) {
  const options = useMemo(() => timeOptions(games), [games]);
  // Keep the chosen one listed even if no game has it right now, so the menu never shows a wrong choice.
  const known = value === null || options.some((o) => o.speed === value || o.controls.some((c) => c.value === value));
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Time control">
      <option value="">Any time</option>
      {!known && <option value={value!}>{value!.split('|').pop()} (0)</option>}
      {options.map((o) => (
        <optgroup key={o.speed} label={o.name}>
          <option value={o.speed}>
            All {o.name.toLowerCase()} ({o.count})
          </option>
          {o.controls.length > 1 &&
            o.controls.map((c) => (
              <option key={c.value} value={c.value}>
                {c.name} ({c.count})
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
