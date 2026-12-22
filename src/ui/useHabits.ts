import { useEffect, useState } from 'react';
import { loadHabits, type Habits } from '../analysis/coach/habits';
import { loadMyNames } from '../lib/prefs';

/** Your repeated patterns, once they've been counted. Waits until `ready` so it never slows the analysis. */
export function useHabits(ready: boolean): Habits | null {
  const [habits, setHabits] = useState<Habits | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void loadHabits(loadMyNames(), () => alive).then((h) => alive && setHabits(h));
    return () => {
      alive = false;
    };
  }, [ready]);
  return habits;
}
