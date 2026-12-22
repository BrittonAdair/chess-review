import type { Account } from '../game/library';

/** localStorage helpers that never throw (private mode, blocked storage, etc.). */

export function loadPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function savePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable; the app still works, it just won't remember */
  }
}

/** Your accounts. Both load by themselves, and only your moves count in Train and Trends. */
export const PREF_MY_USERNAME = 'chess-review.myUsername';
export const PREF_MY_LICHESS = 'chess-review.myLichess';
export const DEFAULT_MY_USERNAME = 'nitro2496';
export const DEFAULT_MY_LICHESS = 'loaf2496';
export const PREF_TRENDS_TIME = 'chess-review.trendsTime';
export const PREF_TRAIN_SCOPE = 'chess-review.trainScope';

/** An emptied box in Settings turns that site off; a box never touched uses the default. */
export function loadMyAccounts(): Account[] {
  const chesscom = (loadPref(PREF_MY_USERNAME) ?? DEFAULT_MY_USERNAME).trim();
  const lichess = (loadPref(PREF_MY_LICHESS) ?? DEFAULT_MY_LICHESS).trim();
  return [
    ...(chesscom ? [{ site: 'chesscom' as const, name: chesscom }] : []),
    ...(lichess ? [{ site: 'lichess' as const, name: lichess }] : []),
  ];
}

export const loadMyNames = (): string[] => loadMyAccounts().map((a) => a.name);

const AI_PREFS = ['anthropicKey', 'model', 'ccModel', 'connection'].map((k) => `chess-review.${k}`);

/** Clears what the removed Claude features kept in this browser, including any saved API key. */
export function forgetAiSettings(): void {
  try {
    for (const k of AI_PREFS) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
}
